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
  // 超短瞬态、统一音高打击音（0ms 达峰、28-46ms 收尾，告别长尾拖拍与 GREAT/GOOD 断崖变调）
  for (const [grade, factor, gain] of [['PERFECT', 1.0, 1.06], ['GREAT', 0.97, 0.88], ['GOOD', 0.90, 0.68]]) {
    bake(grade, .038, [
      ['body', 1680 * factor, 920 * factor, .014, .18 * gain, .00014],
      ['air', 8400 * factor, 3100 * factor, .013, .46 * gain, .00012],
      ['ring', 3240 * factor, 2920 * factor, .028, .17 * gain, .00025, .0004],
      ['ring', 5960 * factor, 5240 * factor, .020, .095 * gain, .0003, .0008]
    ])
  }
  // Flick：移除原 7ms/19ms 延迟层，0ms 立即起音上扬刃风与清脆银铃
  bake('flick', .048, [
    ['air', 3200, 11800, .034, .48, .00018],
    ['ring', 2480, 7400, .040, .23, .00022],
    ['ring', 4420, 9100, .032, .15, .00035, .001],
    ['ring', 6100, 9800, .026, .09, .0004, .002]
  ])
  // Chord：双押单音去重后仅播 1 声，直接饱满紧实，零拖尾重影
  bake('chord', .044, [
    ['body', 940, 460, .024, .28, .00018],
    ['air', 7400, 2500, .018, .48, .00014],
    ['ring', 2180, 1680, .034, .19, .00025],
    ['ring', 3920, 3450, .032, .14, .00035, .0008],
    ['ring', 5820, 5400, .024, .09, .0004, .0012]
  ])
  bake('pulse', .028, [['ring', 1520, 1620, .024, .018, .001]])
  bake('release', .034, [['ring', 2080, 2720, .028, .05, .0008], ['air', 4200, 2400, .020, .075, .0005]])
  bake('miss', .048, [['air', 1860, 720, .040, .14, .0008], ['body', 760, 460, .030, .045, .001]])
  bake('key', .030, [['air', 4600, 2800, .020, .12, .0002], ['body', 960, 620, .018, .062, .0002]])
  // Preconnect fixed gain paths. Only the one-shot source is created on input.
  const paths = new Map([[1, bus]])
  for (const level of [.92, .82, .68, .55, .76, .52]) {
    const gain = ctx.createGain()
    gain.gain.value = level
    gain.connect(bus)
    paths.set(level, gain)
  }
  const playedChords = new Set()
  let lastHitCtxSec = -Infinity
  function resetDedupe() {
    playedChords.clear()
    lastHitCtxSec = -Infinity
  }
  function play(id, lane = 1, level = 1) {
    const voice = ctx.createBufferSource()
    voice.buffer = buffers.get(id)
    voice.playbackRate.value = 1
    voice.connect(paths.get(level) || bus)
    voice.onended = () => voice.disconnect()
    voice.start()
  }
  // Lookahead hardware-clock scheduler: schedules already-baked one-shots
  // directly onto AudioContext time in 0.48s slices. Deduplicates chords by
  // chordId (1 crisp voice per pair) and exposes setGate(open) for combo-gated
  // beat-locked play mode on mobile / Bluetooth audio.
  function scheduleTrack(meta, notes, startCtxTime, fromSec = 0, duration = Infinity, initialGate = true) {
    const beatSec = meta.beatSec || 60 / meta.bpm
    const endSec = fromSec + duration
    const trackGain = ctx.createGain()
    const gateGain = ctx.createGain()
    trackGain.gain.value = 1
    gateGain.gain.value = initialGate ? 1 : 0
    trackGain.connect(gateGain).connect(bus)

    // 按 chordId 严格去重，双押只排程 1 个完整饱满单声（含 flick 时优先 flick）
    const queue = []
    const chordIndex = new Map()
    for (const note of notes) {
      const t = meta.firstBeatSec + note.at * beatSec
      if (t + 0.002 < fromSec || t > endSec) continue
      const pair = note.chordCount >= 2 && note.chordId
      if (pair) {
        const existingIdx = chordIndex.get(note.chordId)
        if (existingIdx !== undefined) {
          if (note.type === 'flick') queue[existingIdx].id = 'flick'
          continue
        }
        chordIndex.set(note.chordId, queue.length)
        queue.push({ t, id: note.type === 'flick' ? 'flick' : 'chord', level: 1 })
      } else {
        queue.push({ t, id: note.type === 'flick' ? 'flick' : 'PERFECT', level: 1 })
      }
    }
    let cursor = 0
    let stopped = false
    let gateOpen = !!initialGate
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
        if (item.level === 1) {
          voice.connect(trackGain)
          voice.onended = () => { activeVoices.delete(voice); try { voice.disconnect() } catch {} }
        } else {
          const g = ctx.createGain()
          g.gain.value = item.level
          voice.connect(g).connect(trackGain)
          voice.onended = () => { activeVoices.delete(voice); try { voice.disconnect(); g.disconnect() } catch {} }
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

    const stopFn = () => {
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
        try { trackGain.disconnect(); gateGain.disconnect() } catch {}
      }, 45)
    }
    stopFn.setGate = open => {
      const next = !!open
      if (stopped || next === gateOpen) return
      gateOpen = next
      const now = ctx.currentTime
      try {
        gateGain.gain.cancelScheduledValues(now)
        gateGain.gain.setValueAtTime(gateGain.gain.value, now)
        gateGain.gain.linearRampToValueAtTime(gateOpen ? 1 : 0, now + 0.016)
      } catch {
        gateGain.gain.value = gateOpen ? 1 : 0
      }
    }
    return stopFn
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
  return {play, preview, scheduleTrack, resetDedupe, hit(n, grade) {
    const pair = n.chordCount >= 2
    // 双押按 chordId 严格去重：同拍两指按下只发 1 声饱满清晰单音，杜绝“咔-咔”重影
    if (pair && n.chordId) {
      if (playedChords.has(n.chordId)) return
      playedChords.add(n.chordId)
    }
    const nowCtx = ctx.currentTime || 0
    if (!pair && n.type !== 'flick' && nowCtx > 0 && nowCtx - lastHitCtxSec < 0.022) return
    if (nowCtx > 0) lastHitCtxSec = nowCtx
    if (n.type === 'flick') {
      play('flick', n.lane, grade === 'PERFECT' ? 1 : grade === 'GREAT' ? .92 : .76)
      return
    }
    if (pair) {
      play('chord', n.lane, grade === 'PERFECT' ? 1 : grade === 'GREAT' ? .92 : .82)
      return
    }
    play(grade, n.lane, 1)
  }}
}
