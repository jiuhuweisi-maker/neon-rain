import {grid} from './beat-grid.js'
import { densityTarget, densityReport } from './density.js'
import rules from './tools/chart_rules.json' with { type: 'json' }
const { hardConstraints: limits, difficulties } = rules

// 5 ms frames. Two one-pole crossovers separate bass, mids and treble.
// Positive changes in band RMS emphasize attacks over sustained energy.
export function envelope(pcm, rate) {
  const flux = [], energy = [], previous = [0, 0, 0]
  const alpha = hz => 1 - Math.exp(-2 * Math.PI * hz / rate)
  const low = alpha(180), high = alpha(2400)
  let bass = 0, body = 0
  for (let i = 0, frame = 0; i < pcm.length; frame++) {
    const end = Math.min(pcm.length, Math.round((frame + 1) * rate / 200))
    const power = [0, 0, 0]
    const sec = Math.floor(frame / 200)
    energy[sec] ??= 0
    for (; i < end; i++) {
      const x = pcm[i]
      bass += low * (x - bass)
      body += high * (x - body)
      power[0] += bass ** 2
      power[1] += (body - bass) ** 2
      power[2] += (x - body) ** 2
      energy[sec] += x * x
    }
    flux.push(power.reduce((sum, p, band) => {
      const level = Math.sqrt(p)
      const rise = Math.max(0, level - previous[band])
      previous[band] = level
      return sum + rise
    }, 0))
  }
  const peak = Math.max(...energy)
  if (!(peak > 1e-6)) throw Error('未检测到有效声音')
  return { flux, energy1Hz: energy.map(v => Math.sqrt(v / peak)) }
}

export function tempo(flux) {
  const attacks = []
  let mean = 0
  flux.forEach((v, i) => {
    if (v > 1.6 * mean && v > (flux[i-1] || 0) && v >= (flux[i+1] || 0)) attacks.push(i)
    mean += .04 * (v - mean)
  })
  if (attacks.length < 5) throw Error('节奏不够清晰，请换一段音频')
  const corr = lag => {
    let sum = 0
    for (const i of attacks) if (i >= lag) sum += flux[i] * flux[i-lag]
    return sum
  }
  let period = 0, best = 0
  for (let lag = 55; lag <= 171; lag++) {
    const score = (corr(lag) + .8*(corr(lag-1)+corr(lag+1))) * (1 - lag*.001)
    if (score > best) { best = score; period = lag }
  }
  if (!period) throw Error('未检测到稳定节拍')
  // Refine the period with longer lags to limit accumulated rounding drift.
  let span = period * 8, strength = corr(span)
  for (let d = -4; d <= 4; d++) {
    const value = corr(period * 8 + d)
    if (value > strength) { strength = value; span = period * 8 + d }
  }
  period = span / 8
  const phases = Array(Math.round(period)).fill(0)
  for (const i of attacks) phases[Math.round(i % period) % phases.length] += flux[i]
  const phase = phases.indexOf(Math.max(...phases))
  return { firstBeatSec: phase / 200, beatSec: period / 200, bpm: 12000 / period }
}

// Shared input for decoded PCM and measured, beat-aligned stem features.
// drum and pitch are optional. Never infer a kick or a pitch from RMS alone.
export function arrange(meta, flux, diff, features = new Map()) {
  const hard = diff === 'hard', rule = difficulties[diff]
  const { firstBeatSec, beatSec, durationSec, energy1Hz } = meta
  const {seconds}=grid(meta)
  const stop = (durationSec - limits.outroMarginSec - firstBeatSec - (meta.phaseMs?.at(-1)[1]||0)/1000) / beatSec
  const {adaptive:cfg,scatter,chords:shape,trill16,stairs} = rules.patterns4k
  const strongDrums = [...features.values()].filter(f=>f.drum>=cfg.strongDrum).length
  const target = hard ? densityTarget(durationSec,60/beatSec,strongDrums) : null
  const pairs = [...shape.preferredSymmetric,...shape.preferredDiagonal]
  const notes = [], free = [0,0,0,0], handFree = [0,0]
  let last = -Infinity, lastHold = last, lastFlick = last, lastChord = last, lastRepeat = last
  let moments = 0, chords = 0, holds = 0, counters = 0, flicks = 0
  let heldUntil = 0, heldSide = 0, counted = false, previousPitch, direction = 0
  const average = flux.reduce((s,v) => s+v,0) / flux.length || 1
  const minGap = limits.minNonChordGapMs/1000/beatSec
  const release = limits.minSameLaneReleaseGapMs/1000/beatSec
  const handGap = limits.minSameHandStepMs/1000/beatSec
  const fills = new Map()
  if (hard && beatSec*trill16.stepBeats*1000>=rule.drumFill.minStepMs) {
    meta.sections.forEach((section,i)=>{
      if (!/^(chorus|drop)/.test(section.id) || /^(chorus|drop)/.test(meta.sections[i-1]?.id)) return
      let end = Math.round((section.startSec-firstBeatSec)/beatSec)
      for(const i of [end-1,end+1]) if(Math.abs(seconds(i)-section.startSec)<Math.abs(seconds(end)-section.startSec))end=i
      const start = end-trill16.preChorusLeadBeats
      if (start*beatSec+firstBeatSec<limits.introSilenceSec) return
      for(let at=start; at<end; at+=trill16.stepBeats) {
        const lead = at<end-trill16.preChorusTrillBeats
        const index = Math.round((at-start)/trill16.stepBeats)
        const pattern = lead ? rule.drumFill.handPattern : scatter.sequences[i%scatter.sequences.length]
        const step = lead ? index/2 : index
        fills.set(at,{lane:pattern[step%pattern.length],skip:!Number.isInteger(step),end:at===end-trill16.stepBeats})
      }
    })
  }
  const onset = at => {
    const frame = Math.round(seconds(at)*200)
    return Math.max(0,...flux.slice(Math.max(0,frame-5), frame+6))/average
  }
  const grids = rules.quantization[diff+'DivisorsPerBeat']
  const offsets = [...new Set(grids.flatMap(d=>Array.from({length:d},(_,i)=>i/d)))].sort((a,b)=>a-b)
  let previousLanes=[]
  const load = [0,0]
  for (let beat=0; beat<=stop; beat++) {
    const dense = offsets.filter(x=>onset(beat+x)>=cfg.onsetRatio).length>=cfg.denseOnsetsPerBeat
    for (const offset of offsets) {
      const at = beat+offset
      const t = seconds(at)
      const budgetTime = hard && target.preferred===target.min ? t+beatSec : t
      const fill = fills.get(at)
      if (at>stop || t<limits.introSilenceSec || at<(meta.gridStartBeat||0) || at-last<minGap || fill?.skip ||
          (fills.has(beat) && !fill) || energy1Hz[Math.floor(t)]<cfg.quietEnergy) continue
      const attack = onset(at)
      const {drum=0,pitch,sustain=false} = features.get(at) || {}
      const strong = drum>=cfg.strongDrum
      if (!fill && !strong && offset && attack<(offset===.5?cfg.onsetRatio:cfg.subdivisionOnsetRatio)) continue
      // Thin inner subdivisions first when a fast stream outruns its
      // budget. Never replace missing onsets or break a phrase-ending fill.
      if (hard && !fill && offset%.5 && notes.length>=target.preferred*budgetTime/durationSec) continue
      const busy = at<heldUntil
      if (busy && (!hard || at-lastHold<rule.hold.counterTapMinGapBeats || offset%.5)) continue
      const prev = notes.at(-1)
      const repeat = hard && strong && prev?.strong && prev.type==='tap' && !prev.chordId &&
        !busy && !fill && at-last<=cfg.repeatMaxGapBeats && at-lastRepeat>=cfg.repeatCooldownBeats
      const sequence = scatter.sequences[(Math.floor(beat/8)+Number(dense))%scatter.sequences.length]
      let lane = sequence[moments%sequence.length]
      let pattern = dense?'stream':'pulse'
      if (hard && Number.isFinite(pitch) && Number.isFinite(previousPitch) &&
          Math.abs(pitch-previousPitch)>=stairs.minPitchDeltaSemitones && at-last>=stairs.minStepBeats) {
        const delta = Math.sign(pitch-previousPitch)
        const path = delta>0?stairs.ascending:stairs.descending
        lane = path[(path.indexOf(prev.lane)+1)%path.length]
        pattern = direction && direction!==delta?'turn':'stairs'
        direction = delta
      }
      previousPitch = pitch
      if (repeat) { lane=prev.lane; pattern='double' }
      if (fill) { lane=fill.lane; pattern='fill' }
      if (busy) { lane=(1-heldSide)*2+(lane%2); pattern='counter' }
      const available = l=>free[l]<=at && handFree[l>>1]<=at && (repeat || !previousLanes.includes(l))
      if (!fill && !repeat && !busy && Math.abs(load[0]-load[1])>=2 && load[lane>>1]>load[1-(lane>>1)]) lane^=2
      if (!available(lane) && !repeat) lane^=1
      // A sixteenth can arrive just inside the same-hand cooldown.
      if (hard && !available(lane) && !busy && !fill && !repeat) {
        lane ^= 2
        if (!available(lane)) lane ^= 1
      }
      if (!available(lane)) continue
      if (!repeat && prev?.lane===lane && !prev.chordId) {
        if (!available(lane^1)) continue
        lane^=1
      }
      const note = {at,lane,type:'tap',duration:0,pattern,strong}
      if (busy && !counted) { counters++; counted=true }
      const pair = pairs.map((_,i)=>pairs[(i+chords)%pairs.length]).find(p=>p.every(available))
      // Leave headroom for a stream's single taps. Limit chords when
      // sustained sixteenths alone approach the upper NPS target.
      const rate = hard ? target.preferred/durationSec : 0
      const chordBudget = !dense || notes.length+2 <= budgetTime*rate
      if (hard && chordBudget && !fill && !repeat && !busy && (strong || attack>=cfg.onsetRatio) && pair &&
          at-lastChord>=rule.chordCooldownBeats && chords*4<=moments) {
        lastChord=at
        lane=pair[1]
        Object.assign(note,{lane,chordId:++chords,chordCount:2,pattern:'chord'})
        notes.push({...note,lane:pair[0]})
        free[pair[0]]=at+release
        handFree[0]=at+handGap
        load[0]++
      } else if (!fill && !busy && !strong && !fills.has(at+1) && at+1<=stop && moments>=4 &&
                 at-lastHold>=rule.hold.cooldownBeats && (sustain || holds*(hard?10:16)<=moments) &&
                 free[lane^1]<=at && !offset && !dense) {
        holds++
        const slide = hard && holds%3===2
        note.type=slide?'slide':'hold'
        note.duration=1
        heldUntil=at+1
        heldSide=lane>>1
        lastHold=at
        counted=false
        if (slide) {
          note.nodes=[{at,lane},{at:heldUntil,lane:lane^1}]
          free[lane^1]=heldUntil+release
        }
      } else if (hard && !strong && ((fill?.end && trill16.endWithFlick) ||
                 (!fill && attack>=cfg.onsetRatio && at-lastFlick>=rule.flick.cooldownBeats && flicks*8<=moments))) {
        note.type='flick'
        lastFlick=at
        flicks++
      }
      if (repeat) lastRepeat=at
      load[lane>>1]++
      handFree[lane>>1]=at+handGap
      previousLanes=note.chordId?pair:[note.lane]
      notes.push(note)
      free[lane]=at+note.duration+release
      last=at
      moments++
    }
  }
  if (notes.length < 4) throw Error('前奏后可用节拍太少')
  // These are soft goals. Sparse source material should stay sparse.
  const ratios = {
    avgNpsRange: notes.length/durationSec,
    chordMomentRatioPctRange: 100*chords/moments,
    holdOnsetRatioPctRange: 100*holds/notes.length,
    holdsWithCounterTapPctMin: 100*counters/Math.max(1,holds),
    flickOnsetRatioPctRange: 100*flicks/notes.length
  }
  const report = {}
  for (const [key,target] of Object.entries(rule.targetRatios || {})) {
    const [min,max] = Array.isArray(target) ? target : [target,Infinity]
    const value = ratios[key]
    report[key] = {value, inRange:value>=min && value<=max}
  }
  if (hard) report.density = densityReport(target,notes.length)
  audit(notes, meta, diff)
  return {short:notes, report, load, patterns:notes.reduce((counts,n)=>{
    counts[n.pattern]=(counts[n.pattern]||0)+1
    return counts
  },{})}
}

// Check the final output independently of placement, reserving both
// lanes of a one-step slide through its tail.
function audit(notes, meta, diff) {
  const {seconds}=grid(meta)
  const {beatSec, firstBeatSec, durationSec} = meta
  const free = [-Infinity,-Infinity,-Infinity,-Infinity]
  const hands = [-Infinity,-Infinity]
  const grids = rules.quantization[diff+'DivisorsPerBeat']
  let bank=[],prior=[],prior2=[]
  let active = [], previous = -Infinity, prev, streak=0
  for (const n of notes) {
    const t = seconds(n.at)
    const end = seconds(n.at+n.duration)
    const gap = (t-previous)*1000
    if(gap){prior2=prior;prior=bank;bank=[]}
    if(prior.includes(n.lane) && (prior2.includes(n.lane)||n.chordId||prev.chordId||!prev.strong||!n.strong)) throw Error('跨双押纵连冲突')
    bank.push(n.lane)
    const hand = n.lane>>1
    for (const x of [n.at,n.duration,...(n.nodes||[]).map(p=>p.at)]) {
      if (!grids.some(d=>Math.abs(x-Math.round(x*d)/d)<=rules.quantization.maxDriftBeats)) throw Error('拍格校验失败')
    }
    if (t<hands[hand]-1e-6) throw Error('同手冲突')
    hands[hand] = Math.max(end,t+limits.minSameHandStepMs/1000)
    streak = prev?.lane===n.lane && !n.chordId && !prev.chordId ? streak+1 : 1
    if (streak>limits.maxConsecutiveSameLane || (streak>1 && !(n.strong && prev.strong))) throw Error('纵连冲突')
    prev=n
    active = active.filter(tail => tail>t)
    active.push(Math.max(t+.03,end))
    if (active.length > (diff==='simple'?1:limits.maxSimultaneousNotes) ||
        t < limits.introSilenceSec || end > durationSec-limits.outroMarginSec+1e-6 ||
        (gap && gap < limits.minNonChordGapMs) ||
        (n.duration && n.duration*beatSec*1000 < limits.minHoldMs))
      throw Error('谱面节奏校验失败')
    if (n.type==='slide' && (n.nodes.length!==2 || n.nodes[0].at!==n.at ||
        n.nodes[0].lane!==n.lane || n.nodes[1].at!==n.at+n.duration ||
        Math.abs(n.nodes[1].lane-n.lane)!==1)) throw Error('滑条校验失败')
    for (const lane of n.nodes ? n.nodes.map(p=>p.lane) : [n.lane]) {
      if (!Number.isInteger(lane) || lane<0 || lane>3 || t<free[lane]) throw Error('轨道冲突')
      free[lane] = end+limits.minSameLaneReleaseGapMs/1000
    }
    previous = t
  }
}

export function analyze(pcm, rate) {
  const {flux, energy1Hz} = envelope(pcm,rate)
  const durationSec = pcm.length/rate
  const meta = {version:1, durationSec, shortEndSec:durationSec, energy1Hz, ...tempo(flux),
    sections:[], maxSimultaneousNotes:limits.maxSimultaneousNotes}
  meta.totalBeatsShort = (durationSec-meta.firstBeatSec)/meta.beatSec
  for (let startSec=0; startSec<durationSec; startSec+=4) {
    const block = energy1Hz.slice(startSec,startSec+4)
    const hot = startSec >= 8 && block.reduce((a,b)=>a+b,0)/block.length >= rules.patterns4k.adaptive.hotEnergy
    meta.sections.push({startSec,endSec:Math.min(durationSec,startSec+4),id:hot?'chorus':'verse'})
  }
  return {meta, charts:{simple:arrange(meta,flux,'simple'),hard:arrange(meta,flux,'hard')}}
}
