import { grid } from '../beat-grid.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { approachTimeMs, validateNotes } from '../score.js'
import { PerspectiveCamera, Vector3 } from 'three'
import { noteZ, spawnDepth } from '../approach.js'
const read = name => JSON.parse(readFileSync('public/audio/charts/' + name + '.json', 'utf8'))
const rules = JSON.parse(readFileSync('tools/chart_rules.json', 'utf8'))
const hc = rules.hardConstraints
const charts = {meta: read('manifest'), charts: {simple:read('easy'), hard:read('hard')}}
const { bpm, beatSec, firstBeatSec } = charts.meta
console.log(`=== 谱面硬性断言核验 (rules v${rules.version}, ref=${rules.referenceChart.bvid}) ===`)
console.log(`修正后真实 BPM: ${bpm} (beatSec=${beatSec}s, firstBeatSec=${firstBeatSec}s)`)
assert.ok(bpm >= 170 && bpm <= 220, `BPM 应在真实主拍区间 [170, 220]，实测 ${bpm}`)

// 打印 BanG Dream! 式流速 -> approachTime (ms) 对照表
assert.equal(bpm, 197.4)
assert.equal(beatSec, 60 / bpm)
assert.equal(charts.meta.maxSimultaneousNotes, hc.maxSimultaneousNotes)
assert.throws(() => validateNotes([{at:0,lane:0,duration:2},{at:1,lane:1},{at:1,lane:2}], beatSec))
for (const portrait of [false,true]) {
  const cam = new PerspectiveCamera(portrait ? 62 : 58, portrait ? 390/844 : 1280/760, .1, 200)
  cam.position.set(0, portrait ? 4.85 : 4.55, portrait ? 5.2*844/390 : 6.65)
  cam.lookAt(0, portrait ? .18 : .25, portrait ? -6.2 : -5.15)

  cam.updateMatrixWorld()
  for (const distance of [55,72,100]) for (const speed of [1,6,9,10,12]) for (const x of [-1.56,-.52,.52,1.56]) {
    const approach = approachTimeMs(speed)/1000
    const view = cam.matrixWorldInverse.elements
    const spawn = spawnDepth(view,distance,-1.56)
    assert.ok(Math.abs(noteZ(approach/2,approach,view,x,.105,spawn,-1.56,'natural')-(spawn-1.56)/2)<1e-10)
    const point = t => new Vector3(x,.105,noteZ((1-t)*approach, approach, cam.matrixWorldInverse.elements, x,.105,spawn,-1.56)).project(cam)
    for (let i=0;i<=22;i++) {
      const t=i/20, target=point(0).lerp(point(1),t)
      assert.ok(point(t).distanceTo(target)<1e-10)
    }
  }
}
console.log('PROJECTION_OK: 2760 projected samples including overrun')
const table = [1.0, 3.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0, 10.5, 11.0, 12.0]
console.log(table.map(s => `Speed ${s.toFixed(1)} => ${approachTimeMs(s)}ms`).join(' | '))

let globalMaxSimul = 0
for (const diff of ['simple', 'hard']) {
  for (const len of ['short', 'full']) {
    const list = charts.charts[diff][len]
    if(diff==='simple') assert.ok(list.every(n=>n.source==='manual' || (Number.isInteger(n.gridAt) && n.chordCount===1)))
    else {
      if(!list.some(n=>n.source==='manual')) for (const type of ['flick','hold']) assert.ok(list.some(n=>n.type===type))
      const minGap = hc.minNonChordGapMs / 1000
      for (let i=1;i<list.length;i++) {
        const gap=(list[i].at-list[i-1].at)*beatSec
        assert.ok(!gap || gap>=minGap-1e-8)
      }
    }
    const tolSec = 0.030
    let maxSimul = 0
    let sameLaneOverlaps = 0
    let invalidDurations = 0
    let introNotes = 0

    // 检查每个音符的合法性与 intro 为空
    const byLane = [[], [], [], []]
    for (const n of list) {
      const tSec = firstBeatSec + n.at * beatSec
      if (tSec < hc.introSilenceSec) introNotes++
      if (n.type === 'hold' || n.type === 'slide') {
        if (!(n.duration > 0)) invalidDurations++
        if (n.type === 'slide' && (!n.nodes || n.nodes.length < 2)) invalidDurations++
      } else if (n.duration < 0) {
        invalidDurations++
      }
      if (n.nodes) {
        for (const nd of n.nodes) byLane[nd.lane].push({ start: n.at, end: n.at + n.duration, type: n.type })
      } else {
        byLane[n.lane].push({ start: n.at, end: n.at + (n.duration || 0), type: n.type })
      }
    }

    // 检查零同轨重叠
    for (let l = 0; l < 4; l++) {
      const arr = byLane[l].sort((a, b) => a.start - b.start)
      for (let i = 1; i < arr.length; i++) {
        const prev = arr[i - 1], cur = arr[i]
        // 忽略同一条滑条自己重复访问同轨的节点
        if (prev.start === cur.start && prev.end === cur.end && prev.type === 'slide' && cur.type === 'slide') continue
        if (cur.start < prev.end + 0.01) sameLaneOverlaps++
      }
    }

    // 检查 ±30ms 并发窗口内（新音符 + 当刻活跃 hold/slide）总数 <= 2
    for (let i = 0; i < list.length; i++) {
      const t0 = firstBeatSec + list[i].at * beatSec
      const activeHolds = list.filter(o =>
        (o.type === 'hold' || o.type === 'slide') &&
        (firstBeatSec + o.at * beatSec) < t0 - tolSec &&
        (firstBeatSec + (o.at + o.duration) * beatSec) > t0 + 0.001
      ).length
      const newInWin = list.filter(o => Math.abs((firstBeatSec + o.at * beatSec) - t0) <= tolSec).length
      maxSimul = Math.max(maxSimul, activeHolds + newInWin)
    }

    globalMaxSimul = Math.max(globalMaxSimul, maxSimul)
    const spec = charts.meta.charts[diff === 'simple' ? 'easy' : 'hard']
    assert.equal(validateNotes(list,beatSec),maxSimul)
    assert.equal(list.length,spec.counts[len])
    const cl = spec.cleaned[len]
    const spanSec = len === 'short' ? charts.meta.shortEndSec : charts.meta.durationSec
    const avgNps = Number((list.length / spanSec).toFixed(2))
    const byAt = new Map()
    for (const n of list) {
      const k = n.at.toFixed(4)
      byAt.set(k, (byAt.get(k) || 0) + 1)
    }
    const chordMoments = [...byAt.values()].filter(c => c >= 2).length
    const chordMomentPct = Number(((100 * chordMoments) / Math.max(1, byAt.size)).toFixed(1))
    const holdCount = list.filter(n => n.type === 'hold' || n.type === 'slide').length
    const holdPct = Number(((100 * holdCount) / Math.max(1, list.length)).toFixed(1))
    const flickCount = list.filter(n => n.type === 'flick').length
    const flickPct = Number(((100 * flickCount) / Math.max(1, list.length)).toFixed(1))
    const fillCount = list.filter(n => n.source === 'fill').length
    let holdsWithCounter = 0, counterTaps = 0
    for (const h of list) {
      if (h.type !== 'hold' && h.type !== 'slide') continue
      const hEnd = h.at + (h.duration || 0)
      const inside = list.filter(o => o.at > h.at + 0.1 && o.at < hEnd - 0.1 && Math.floor(o.lane / 2) !== Math.floor(h.lane / 2))
      if (inside.length) { holdsWithCounter++; counterTaps += inside.length }
    }
    console.log(
      `\n[${diff}/${len}] total=${list.length} | avgNps=${avgNps} | chordMoments=${chordMoments}(${chordMomentPct}%) | ` +
      `holds=${holdCount}(${holdPct}%, counter=${holdsWithCounter}/${holdCount}, taps=${counterTaps}) | ` +
      `flicks=${flickCount}(${flickPct}%) | fills=${fillCount} | maxSimultaneousNotes=${maxSimul} | ` +
      `sameLaneOverlaps=${sameLaneOverlaps} | invalidDurations=${invalidDurations} | introNotes=${introNotes} | cleaned=${JSON.stringify(cl)}`
    )
    assert.ok(maxSimul <= hc.maxSimultaneousNotes, `${diff}/${len} 出现超过双押的并发: ${maxSimul}`)
    assert.equal(sameLaneOverlaps, 0, `${diff}/${len} 出现同轨重叠: ${sameLaneOverlaps}`)
    assert.equal(invalidDurations, 0, `${diff}/${len} 出现非法/负时长音符: ${invalidDurations}`)
    if (diff==='hard' && len==='short') {
      const timing=grid({...charts.meta,phaseMs:spec.shortPhaseMs})
      const played=timing.project(list)
      assert.equal(validateNotes(played,beatSec),2)
      const intro=played.filter(n=>firstBeatSec+n.at*beatSec<hc.introSilenceSec)
      assert.equal(intro.length,21)
      assert.ok(Math.abs(firstBeatSec+intro[0].at*beatSec-1.2)<.002)
      assert.equal(intro.map(n=>n.lane).join(''),'012021012101210123203')
      const hands=[-Infinity,-Infinity], lanes=Array(4).fill(-Infinity)
      let last=-Infinity
      for(const n of played){
        const ms=n.at*beatSec*1000, h=n.lane>>1
        assert.ok(ms===last || ms-last>=hc.minNonChordGapMs)
        // All short-chart hand changes must clear the cooldown, including stairs.
        const stamp=Math.round(ms+firstBeatSec*1000)
        assert.ok(ms-hands[h]>=hc.minSameHandStepMs,String(stamp))
        assert.ok(ms-lanes[n.lane]>=hc.minSameLaneReleaseGapMs)
        lanes[n.lane]=ms+n.duration*beatSec*1000
        hands[h]=Math.max(hands[h],lanes[n.lane])
        last=ms
      }
      assert.ok(firstBeatSec+last/1000<=charts.meta.shortEndSec-hc.outroMarginSec)
    } else assert.equal(introNotes,0)
    if (diff === 'hard' && len === 'short') {
      const qc = rules.quantization || { simpleDivisorsPerBeat: [1], hardDivisorsPerBeat: [1, 2, 3, 4], maxDriftBeats: 0.001 }
      const divs = qc.hardDivisorsPerBeat || [1, 2, 3, 4]
      const tol = .0011/beatSec // integer millisecond head + tail rounding
      const onGrid = x => divs.some(d => Math.abs(x * d - Math.round(x * d)) <= tol * d)
      let offGridNotes = 0
      for (const n of list) {
        // Three authored 32nd positions in the imported 633-key arrangement.
        const authored=n.source==='manual' && [3.625,4.625,48.375].includes(n.at)
        if ((!authored && !onGrid(n.at)) || (n.duration > 0 && !onGrid(n.duration))) offGridNotes++
        if (n.nodes && n.nodes.some(nd => !onGrid(nd.at))) offGridNotes++
      }

      // 同手高频纵连 & 同手双押 & 连续同轨拦截
      let sameHandJacks = 0
      let sameHandChords = 0
      let sameHandHoldConflicts = 0
      let maxSameLaneStreak = 0
      let curStreak = 0, lastLane = -1
      const lastByHand = [-1e9, -1e9]
      const handCounts = [0, 0]
      let trill16Steps = 0, prevTrill = null
      for (let i = 0; i < list.length; i++) {
        const n = list[i]
        const hand = Math.floor(n.lane / 2)
        handCounts[hand]++
        const isChord = (i > 0 && Math.abs(list[i - 1].at - n.at) < 1e-4) || (i + 1 < list.length && Math.abs(list[i + 1].at - n.at) < 1e-4)
        if (isChord) {
          if (i > 0 && Math.abs(list[i - 1].at - n.at) < 1e-4 && Math.floor(list[i - 1].lane / 2) === hand) sameHandChords++
          curStreak = 1
          lastLane = n.lane
        } else {
          if (n.lane === lastLane) curStreak++
          else curStreak = 1
          lastLane = n.lane
          maxSameLaneStreak = Math.max(maxSameLaneStreak, curStreak)
        }
        const dtHandMs = (n.at - lastByHand[hand]) * beatSec * 1000
        if (dtHandMs > 0.1 && dtHandMs < (hc.minSameHandStepMs ?? 120) - 0.5) sameHandJacks++
        if (!isChord || (i > 0 && Math.abs(list[i - 1].at - n.at) < 1e-4)) lastByHand[hand] = n.at
        for (const h of list) {
          if (h === n || !(h.duration > 0)) continue
          if (n.at > h.at + 1e-4 && n.at < h.at + h.duration - 1e-4 && Math.floor(h.lane / 2) === hand) sameHandHoldConflicts++
        }
        if (prevTrill && Math.abs((n.at - prevTrill.at) - 0.25) < 0.01 && Math.floor(prevTrill.lane / 2) !== hand) {
          trill16Steps++
        }
        prevTrill = n
      }
      const leftPct = Number(((100 * handCounts[0]) / Math.max(1, list.length)).toFixed(1))
      const rightPct = Number(((100 * handCounts[1]) / Math.max(1, list.length)).toFixed(1))
      console.log(
        `  [4K ERGONOMICS] offGrid=${offGridNotes} | sameHandJacks=${sameHandJacks} | sameHandChords=${sameHandChords} | ` +
        `sameHandHoldConflicts=${sameHandHoldConflicts} | maxSameLaneStreak=${maxSameLaneStreak} | trill16Steps=${trill16Steps} | L/R=${leftPct}%/${rightPct}%`
      )
      assert.equal(offGridNotes, 0, `hard/short 出现非拍点漂移: ${offGridNotes}`)
      assert.equal(sameHandJacks, 0, `hard/short 出现同手高频纵连: ${sameHandJacks}`)
      assert.equal(sameHandChords, 0, `hard/short 出现自动同手双押: ${sameHandChords}`)
      assert.equal(sameHandHoldConflicts, 0, `hard/short 出现同手按住长条冲突: ${sameHandHoldConflicts}`)
      assert.ok(maxSameLaneStreak <= (hc.maxConsecutiveSameLane ?? 2), `hard/short 出现连续 ${maxSameLaneStreak} 颗同轨卡手`)
      assert.ok(leftPct >= 40 && leftPct <= 60, `hard/short 左右手负载失衡: ${leftPct}%/${rightPct}%`)
      assert.ok(trill16Steps <= 9)
      assert.equal(list.length,633)
      assert.equal(holdCount,54)
      assert.equal(flickCount,50)
      assert.equal(chordMoments,70)
      assert.equal(list.filter((n,i)=>n.chordCount===2 && list[i+1]?.at===n.at && list[i+1].lane-n.lane===2).length,0)
      assert.ok(counterTaps > 0, `hard/short 缺少长条期间另一只手陪打单点`)
      assert.ok(flickCount > 0, `hard/short 缺少 Flick`)
    }
    if (diff === 'simple' && len === 'short') {
      const tol = rules.quantization?.maxDriftBeats ?? 0.001
      const offSimple = list.filter(n => Math.abs(n.at - Math.round(n.at)) > tol).length
      assert.equal(offSimple, 0, `simple/short 出现非 4 分拍点漂移: ${offSimple}`)
    }
  }
}

console.log(`\nCHART_ASSERT_OK: maxSimultaneousNotes=${globalMaxSimul} (<= 2), zero same-lane overlaps, zero negative durations!`)
