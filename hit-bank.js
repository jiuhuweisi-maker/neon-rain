// Short one-shots synthesized once at the device sample rate. No oscillator
// graph construction on a hit, no look-ahead compression on the song.
export function createHitBank(ctx, destination) {
  const bus = ctx.createWaveShaper()
  bus.curve = Float32Array.from({length:4097}, (_,i) => .46 * Math.tanh((i / 2048 - 1) / .46))
  bus.connect(destination)
  const buffers = new Map()
  let seed = 28717
  function bake(name, duration, layers) {
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * duration), ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (const [type, from, to, length, amp, attack=.001, delay=0] of layers) {
      let phase=0, low=0, high=0
      const count=Math.floor(length*ctx.sampleRate), offset=Math.round(delay*ctx.sampleRate)
      for (let i=0;i<count;i++) {
        const t=i/count, hz=from*(to/from)**t
        const step=Math.PI*2*hz/ctx.sampleRate
        phase+=step
        let value=Math.sin(phase)
        if (type==='air') {
          seed=(Math.imul(seed,1664525)+1013904223)>>>0
          const white=seed/2147483648-1
          low+=(white-low)*(1-Math.exp(-step*1.65))
          high+=(white-high)*(1-Math.exp(-step*.55))
          value=low-high
        }
        const env=Math.min(1,i/(attack*ctx.sampleRate))*Math.exp(-3.6*t)*(1-t*t)
        data[offset+i]+=value*env*amp
      }
    }
    buffers.set(name,buffer)
  }
  for (const [grade,factor,gain] of [['PERFECT',1,1],['GREAT',.71,.82],['GOOD',.33,.64]]) {
    // Wood attack, pick scrape and two inharmonic blade partials.
    bake(grade,.056,[
      ['body',1520,760,.019,.135*gain,.00022],
      ['air',7900*factor,2400*factor,.017,.39*gain,.00018],
      ['ring',3060*factor,2720*factor,.044,.142*gain,.00045,.001],
      ['ring',5740*factor,4930*factor,.032,.082*gain,.00055,.002]
    ])
  }
  bake('flick',.08,[
    ['air',2650,11000,.057,.43,.00045],
    ['ring',2100,7050,.066,.19,.0005],
    ['ring',3950,8750,.054,.12,.001,.007],
    ['ring',5310,9400,.047,.084,.002,.019]
  ])
  // Each hand starts immediately. The second contact reinforces the first.
  bake('chord',.079,[
    ['body',710,325,.049,.22,.0004],
    ['air',6550,1900,.028,.41,.00025],
    ['ring',1860,1310,.064,.147,.00045],
    ['ring',3630,3150,.07,.115,.001,.003],
    ['ring',5330,5020,.049,.08,.001,.006]
  ])
  bake('pulse',.04,[['ring',1460,1580,.038,.021,.003]])
  bake('release',.065,[['ring',1860,2600,.06,.055,.002],['air',3900,2100,.04,.09,.001]])
  bake('miss',.066,[['air',2040,750,.06,.15,.001],['body',820,510,.04,.043,.002]])
  bake('key',.045,[['air',4300,2700,.035,.115],['body',870,540,.032,.058]])
  // Preconnect fixed gain paths. Only the one-shot source is created on input.
  const paths = new Map([[1,bus]])
  for (const level of [.55,.76,.52]) {
    const gain=ctx.createGain()
    gain.gain.value=level
    gain.connect(bus)
    paths.set(level,gain)
  }
  function play(id, lane=1, level=1) {
    const voice=ctx.createBufferSource()
    voice.buffer=buffers.get(id)
    voice.playbackRate.value=1
    voice.connect(paths.get(level))
    voice.onended = () => voice.disconnect()
    voice.start()
  }
  // Lookahead hardware-clock scheduler: schedules already-baked 50ms one-shots
  // directly onto AudioContext time in 0.45s slices. Zero 20MB whole-song
  // AudioBuffer allocation, zero main-thread stalls, and click-free fade stop.
  function scheduleTrack(meta, notes, startCtxTime, fromSec = 0, duration = Infinity) {
    const beatSec = meta.beatSec || 60 / meta.bpm
    const endSec = fromSec + duration
    const trackGain = ctx.createGain()
    trackGain.gain.value = 1
    trackGain.connect(bus)

    // Pre-extract audible hit times within [fromSec, endSec]
    const queue = []
    for (const note of notes) {
      const t = meta.firstBeatSec + note.at * beatSec
      if (t + 0.002 < fromSec || t > endSec) continue
      const pair = note.chordCount === 2
      queue.push({
        t,
        id: note.type === 'flick' ? 'flick' : pair ? 'chord' : 'PERFECT',
        level: pair ? .55 : 1
      })
    }
    let cursor = 0
    let stopped = false
    const activeVoices = new Set()

    function pump() {
      if (stopped) return
      const horizon = ctx.currentTime + 0.48
      while (cursor < queue.length) {
        const item = queue[cursor]
        const when = startCtxTime + (item.t - fromSec)
        if (when > horizon) break
        cursor++
        if (when < ctx.currentTime - 0.03) continue
        const voice = ctx.createBufferSource()
        voice.buffer = buffers.get(item.id)
        const vGain = item.level === 1 ? trackGain : null
        if (vGain) {
          voice.connect(trackGain)
        } else {
          const g = ctx.createGain()
          g.gain.value = item.level
          voice.connect(g).connect(trackGain)
          voice.onended = () => { activeVoices.delete(voice); try { voice.disconnect(); g.disconnect() } catch {} }
        }
        if (vGain) {
          voice.onended = () => { activeVoices.delete(voice); try { voice.disconnect() } catch {} }
        }
        activeVoices.add(voice)
        try { voice.start(Math.max(ctx.currentTime, when)) } catch {}
      }
      if (cursor >= queue.length) {
        clearInterval(timer)
      }
    }

    const timer = setInterval(pump, 60)
    pump()

    return () => {
      if (stopped) return
      stopped = true
      clearInterval(timer)
      const now = ctx.currentTime
      try {
        trackGain.gain.cancelScheduledValues(now)
        trackGain.gain.setValueAtTime(trackGain.gain.value, now)
        trackGain.gain.linearRampToValueAtTime(0, now + 0.018)
      } catch {}
      for (const v of activeVoices) {
        try { v.stop(now + 0.022) } catch {}
      }
      setTimeout(() => {
        for (const v of activeVoices) { try { v.disconnect() } catch {} }
        activeVoices.clear()
        try { trackGain.disconnect() } catch {}
      }, 45)
    }
  }

  function preview(buffer, meta, notes, music, ended, preparation) {
    const duration = Math.min(buffer.duration, meta.shortEndSec)
    const bgm = ctx.createBufferSource()
    bgm.buffer = buffer
    const gain = ctx.createGain()
    bgm.connect(gain).connect(music)
    const start = ctx.currentTime + .04 + preparation
    const stopKeys = scheduleTrack(meta, notes, start, 0, duration)
    gain.gain.setValueAtTime(1, start + duration - Math.min(.05, duration))
    gain.gain.linearRampToValueAtTime(0, start + duration)
    let closed = false
    bgm.onended = () => {
      if (closed) return
      closed = true
      stopKeys()
      try { bgm.disconnect(); gain.disconnect() } catch {}
      ended()
    }
    bgm.start(start, 0, duration)
    return () => {
      if (closed) return
      closed = true
      bgm.onended = null
      stopKeys()
      const now = ctx.currentTime
      try {
        gain.gain.cancelScheduledValues(now)
        gain.gain.setValueAtTime(gain.gain.value, now)
        gain.gain.linearRampToValueAtTime(0, now + 0.018)
        bgm.stop(Math.max(start, now + 0.022))
      } catch {
        try { bgm.stop() } catch {}
      }
      setTimeout(() => { try { bgm.disconnect(); gain.disconnect() } catch {} }, 45)
    }
  }
  return {play, preview, scheduleTrack, hit(n,grade) {
    const pair=n.chordCount===2
    if (n.type==='flick') {
      play('flick',n.lane,pair?.55:grade==='PERFECT'?1:grade==='GREAT'?.76:.52)
      return
    }
    play(pair?'chord':grade,n.lane,pair ? .55 : 1)
  }}
}
