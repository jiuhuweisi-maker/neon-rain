import {grid} from './beat-grid.js'
import { audioBus, defaultMix, scheduleHitTrack } from './audio.js'
import { drum } from './drums.js'

export const KEYS = ['D', 'F', 'J', 'K']
export let BPM = 197.4
export let beat = 60 / BPM
export const total = 68

// Milliseconds, early and late limits are deliberately asymmetric.
export const WINDOWS_BY_DIFF = {
  simple: { earlyPerfect:55, perfect:55, earlyGreat:105, great:105, earlyGood:140,
    good:140, earlyBad:190, holdReleaseGraceMs:135 },
  hard: { earlyPerfect:45, perfect:45, earlyGreat:85, great:85, earlyGood:115,
    good:115, earlyBad:165, holdReleaseGraceMs:110 }
}
// 手机触屏舒适判定窗（抵消玻璃触控采样抖动，保留键盘基准窗不变）
export const WINDOWS_TOUCH_BY_DIFF = {
  simple: { earlyPerfect:75, perfect:75, earlyGreat:130, great:130, earlyGood:175,
    good:175, earlyBad:210, holdReleaseGraceMs:165 },
  hard: { earlyPerfect:62, perfect:62, earlyGreat:110, great:110, earlyGood:150,
    good:150, earlyBad:185, holdReleaseGraceMs:140 }
}
// 真实手机触屏管线固有输入-显示滞后补偿（仅修正手打输入判定时刻，不移动音符渲染位置）
export const TOUCH_INPUT_LAG_MS = 55
export function gradeInput(ms, win, flick=false) {
  const error = Math.abs(ms) / (flick ? 1.15 : 1)
  const early = ms < 0
  if (error <= (early ? win.earlyPerfect : win.perfect)) return 'PERFECT'
  if (error <= (early ? win.earlyGreat : win.great)) return 'GREAT'
  if (error <= (early ? win.earlyGood : win.good)) return 'GOOD'
  return early && error <= win.earlyBad ? 'BAD' : null
}
export const WINDOWS = WINDOWS_BY_DIFF.simple

const OFFSET_KEY = 'neon_rain_offset_ms'
const SETTINGS_KEY = 'neon_rain_settings_v1'
const BEST_KEY = 'neon_rain_best_v2'

export function clampOffset(ms) {
  const v = Number(ms)
  return Number.isFinite(v) ? Math.max(-250, Math.min(250, Math.round(v))) : 0
}
export function clampNoteSpeed(sp) {
  const v = Number(sp)
  return Number.isFinite(v) ? Math.max(1.0, Math.min(12.0, Math.round(v * 10) / 10)) : 9.0
}

// 纯视觉提前时间（ms）：绝不改变歌曲快慢、BPM、音符判定时间戳与判定窗
export function approachTimeMs(speed) {
  const s = clampNoteSpeed(speed)
  return Math.round(Math.max(360, 2050 - 150 * (s - 1)))
}

export function getOffsetMs() {
  try {
    const q = new URLSearchParams(location.search).get('offset')
    if (q !== null && q.trim() !== '') return clampOffset(q)
    const stored = localStorage.getItem(OFFSET_KEY)
    if (stored !== null && stored.trim() !== '') return clampOffset(stored)
  } catch {}
  return 0
}
export function setOffsetMs(ms) {
  const v = clampOffset(ms)
  try { localStorage.setItem(OFFSET_KEY, String(v)) } catch {}
  return v
}

export const defaults = { simple: 9, hard: 10, offsetMs: 0, reduceShake: false, reduceFlash: false, curve: 'natural', distance: 100, targetFps: 120, ...defaultMix }
export const assetUrl = p => (import.meta.env.BASE_URL || './') + String(p || '').replace(/^\/+/, '')
function normalize(p) {
  const difficulty = p.difficulty === 'hard' ? 'hard' : 'simple'
  const range = (key, min) => Number.isFinite(p[key])
    ? Math.max(min, Math.min(100, Math.round(p[key]))) : defaults[key]
  const speeds = {}
  for (const d of ['simple','hard']) {
    const legacy = d === difficulty && p.scrollSpeed > 2.5 && p.scrollSpeed !== 9 ? p.scrollSpeed : defaults[d]
    speeds[d] = clampNoteSpeed(p.speeds?.[d] ?? legacy)
  }
  return { mixVersion: 6, curvePrefVersion: 2, difficulty, lengthMode: 'short',
    speeds, scrollSpeed: speeds[difficulty], offsetMs: clampOffset(p.offsetMs),
    reduceShake: p.reduceShake===true, reduceFlash: p.reduceFlash===true,
    curve: p.curve === 'linear' ? 'linear' : 'natural',
    targetFps: p.targetFps === 60 ? 60 : 120,
    distance: range('distance',55), bgm: range('bgm',0), sfx: range('sfx',0) }
}
export function getSettings() {
  let p = {}
  try { p = JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {} } catch {}
  // Older saves always included the old mix, even when only speed changed.
  if (!p.mixVersion && p.bgm === 50 && p.sfx === 100) Object.assign(p, defaultMix)
  if (p.mixVersion===2 && p.bgm===86 && p.sfx===28) Object.assign(p,defaultMix)
  if ((p.mixVersion || 0) < 5 && p.bgm === 60 && p.sfx === 74) Object.assign(p, defaultMix)
  if ((p.mixVersion || 0) < 6 && p.bgm === 76 && p.sfx === 54) Object.assign(p, defaultMix)
  // 旧存档默认写入过 linear，无 curvePrefVersion 时平滑升级至新的默认 3D 透视自然下落
  if ((p.curvePrefVersion || 0) < 2 && p.curve === 'linear') p.curve = 'natural'
  const result = normalize({...p, offsetMs:getOffsetMs()})
  const speed = new URLSearchParams(location.search).get('speed')
  if (speed?.trim()) result.scrollSpeed = clampNoteSpeed(speed)
  return result
}
export function setSettings(patch, cur = getSettings()) {
  const speeds = {...cur.speeds}
  if (patch.scrollSpeed !== undefined) speeds[patch.difficulty ?? cur.difficulty] = patch.scrollSpeed
  const next = normalize({...cur,...patch,speeds})
  if (patch.offsetMs !== undefined) setOffsetMs(next.offsetMs)
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(next)) } catch {}
  return next
}

function bestStorage(id) {
  if (id?.startsWith('song_')) return 'neon_rain_catalog_v1'
  return id ? 'neon_rain_custom_v1' : BEST_KEY
}

function bestKey(id, diff, lengthMode, chartSig = '') {
  const prefix = id?.startsWith('song_') ? id+'_' : id ? 'custom_'+id+'_' : ''
  const base = prefix+diff+'_'+lengthMode
  return chartSig ? base+'@'+chartSig : base
}

export function chartSignature(noteCount, seconds) {
  if (!(noteCount > 0) || !(seconds > 0)) return ''
  return `${Math.round(noteCount)}_${Math.round(seconds)}`
}

function readBestMap(id) {
  try {
    const raw = localStorage.getItem(bestStorage(id))
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

export function getBestRecord(diff, lengthMode, id, chartSig = '') {
  const map = readBestMap(id)
  if (chartSig) {
    const cur = map[bestKey(id, diff, lengthMode, chartSig)]
    if (cur) return { ...cur, isLegacy: false }
  }
  const legacy = map[bestKey(id, diff, lengthMode)]
  if (legacy) return chartSig ? { ...legacy, isLegacy: true } : legacy
  return null
}

const BADGE_RANK = { '': 0, 'FULL COMBO': 1, 'ALL PERFECT': 2 }

export function saveBestRecord(diff, lengthMode, record, id, chartSig = '') {
  const key = bestKey(id, diff, lengthMode, chartSig)
  const map = readBestMap(id)
  const prev = map[key]
  const betterBadge = prev && record.score === prev.score &&
    ((BADGE_RANK[record.badge || ''] || 0) > (BADGE_RANK[prev.badge || ''] || 0) ||
     (record.maxCombo || 0) > (prev.maxCombo || 0))
  const isNewBest = !prev || record.score > prev.score || betterBadge
  if (isNewBest) {
    map[key] = {
      score: record.score,
      rank: record.rank,
      accuracy: record.accuracy,
      maxCombo: record.maxCombo,
      badge: record.badge || ''
    }
    try { localStorage.setItem(bestStorage(id), JSON.stringify(map)) } catch {}
  }
  const legacy = chartSig ? map[bestKey(id, diff, lengthMode)] || null : null
  return { isNewBest, best: map[key], legacy }
}

// 缓存 AIZO 谱面 JSON 与解码后的 AudioBuffer
let chartsCache = null
let chartsPromise = null
let aizoBufferCache = null
let aizoBufferPromise = null

export function validateNotes(notes, beatSec) {
  if (!Array.isArray(notes) || !notes.length) throw Error('Empty chart')
  let busy = [], previous = -Infinity, peak = 0
  for (const n of notes) {
    const duration = n.duration ?? 0
    if (!Number.isFinite(n.at) || n.at < previous || !Number.isFinite(duration) ||
        duration < 0 || !Number.isInteger(n.lane) || !KEYS[n.lane]) throw Error('Invalid chart note')
    previous = n.at
    busy = busy.filter(end => end > n.at)
    busy.push(n.at + Math.max(duration, .030 / beatSec))
    peak = Math.max(peak, busy.length)
    if (peak > 2) throw Error('More than two simultaneous notes at beat ' + n.at)
  }
  return peak
}

export async function loadPack(directory = 'audio/charts/') {
  const normDir = String(directory || 'audio/charts/').replace(/^\/+/, '')
  const read = async file => {
    const r = await fetch(assetUrl(normDir + file))
    if (!r.ok) throw Error('Chart unavailable: ' + file)
    return r.json()
  }
  const meta = await read('manifest.json')
  if (meta.version !== 1 || !(meta.bpm > 0) || !Number.isFinite(meta.firstBeatSec) ||
      !Number.isFinite(meta.beatSec) || Math.abs(meta.beatSec * meta.bpm - 60) > .0001 ||
      meta.maxSimultaneousNotes > 2) throw Error('Invalid chart manifest')
  const [simple, hard] = await Promise.all(['easy', 'hard'].map(async name => {
    const spec = meta.charts[name]
    const pack = await read(spec.file)
    const peak = validateNotes(pack.short, meta.beatSec)
    if (peak > spec.maxSimultaneousNotes || pack.short.length !== spec.counts.short)
      throw Error('Chart does not match manifest: ' + name)
    // A short chart can refine its timing without moving the other difficulty.
    const timing = spec.shortPhaseMs ? {...meta, phaseMs:spec.shortPhaseMs} : meta
    const short=grid(timing).project(pack.short)
    validateNotes(short,meta.beatSec)
    return { short }
  }))
  if (normDir !== 'audio/charts/') return { meta, charts: { simple, hard } }
  BPM = meta.bpm
  beat = meta.beatSec
  chartsCache = { meta, charts: { simple, hard } }
  return chartsCache
}

export function loadCharts() {
  return chartsPromise ??= loadPack()
}

// 计算跨轨折线 Slide 在指定拍位的连续轨位 (0..3)
export function slideLaneAt(note, atBeat) {
  if (!note?.nodes || note.nodes.length < 2) return note?.lane ?? 0
  const nodes = note.nodes
  if (atBeat <= nodes[0].at) return nodes[0].lane
  const last = nodes[nodes.length - 1]
  if (atBeat >= last.at) return last.lane
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i], b = nodes[i + 1]
    if (atBeat >= a.at && atBeat <= b.at) {
      const span = Math.max(0.0001, b.at - a.at)
      const t = (atBeat - a.at) / span
      return a.lane + (b.lane - a.lane) * t
    }
  }
  return last.lane
}

export function getChart(diff = 'simple', lengthMode = 'short', pack = chartsCache) {
  const list = pack?.charts?.[diff]?.[lengthMode]
  if (!list) return chart()
  return list.map(n => ({
    at: n.at,
    lane: n.lane,
    key: n.key || KEYS[n.lane],
    type: n.type || 'tap',
    duration: n.duration || 0,
    nodes: n.nodes ? n.nodes.map(nd => ({ at: nd.at, lane: nd.lane })) : null,
    tutorial: !!n.tutorial,
    section: n.section || '',
    chordId: n.chordId || 0,
    chordCount: n.chordCount || 1,
    speed: 1.0,
    done: false,
    success: false,
    struck: -99,
    holding: false,
    holdBroken: false,
    holdReleaseAt: -1,
    lastTickBeat: -99,
    headGrade: '',
    flicked: false
  }))
}

export function preloadAizoBuffer() {
  if (aizoBufferCache) return Promise.resolve(aizoBufferCache)
  if (!aizoBufferPromise) {
    aizoBufferPromise = (async () => {
      const res = await fetch(assetUrl('audio/aizo.mp3'))
      if (!res.ok) throw new Error('Failed to fetch aizo.mp3')
      const arr = await res.arrayBuffer()
      const { context: c } = audioBus()
      if (!c) throw new Error('No AudioContext')
      aizoBufferCache = await c.decodeAudioData(arr)
      return aizoBufferCache
    })()
  }
  return aizoBufferPromise
}

// 兼容旧脚本默认导出
export function chart() {
  const tutorial = [
    { at: 3.5, lane: 0 }, { at: 6.0, lane: 1 }, { at: 8.5, lane: 2 }, { at: 11.0, lane: 3 }
  ].map(n => ({
    at: n.at, key: KEYS[n.lane], lane: n.lane, type: 'tap', duration: 0,
    tutorial: true, chordId: 0, chordCount: 1, speed: 0.72,
    done: false, success: false, struck: -99, holding: false, holdBroken: false, holdReleaseAt: -1, lastTickBeat: -99, headGrade: ''
  }))
  const body = [
    [13.5, 0], [15.0, 2], [16.5, 1], [18.0, 3],
    [19.5, 0], [21.0, 1], [22.5, 2], [24.0, 3]
  ].map(([at, lane]) => ({
    at, key: KEYS[lane], lane, type: 'tap', duration: 0,
    tutorial: false, chordId: 0, chordCount: 1, speed: 1.0,
    done: false, success: false, struck: -99, holding: false, holdBroken: false, holdReleaseAt: -1, lastTickBeat: -99, headGrade: ''
  }))
  return [...tutorial, ...body]
}

// AIZO 同源音频时钟：支持精准暂停冻结、零漂移断点续播，以及手机「锁拍节拍音」0ms 硬件排程与实时门控
export function aizoClock(buffer, meta, lengthMode = 'short', offsetMs = getOffsetMs(), watchNotes = null, preparation = 0, lockedPlayNotes = null) {
  const { context: c, music } = audioBus()
  const out = c.createGain()
  out.gain.value = 1
  out.connect(music)
  c.resume().catch(() => {})

  const bpmVal = meta?.bpm || BPM
  const beatSec = meta?.beatSec || 60 / bpmVal
  const firstBeatSec = meta?.firstBeatSec || 0
  const maxDur = lengthMode === 'short' ? Math.min(buffer.duration, meta?.shortEndSec || 95.0) : buffer.duration
  

  let stopScheduledKeys = null
  let sfxGateOpen = true
  function stopKeys() {
    if (!stopScheduledKeys) return
    stopScheduledKeys()
    stopScheduledKeys = null
  }
  function setSfxGate(open) {
    sfxGateOpen = !!open
    if (!watchNotes && stopScheduledKeys?.setGate) stopScheduledKeys.setGate(sfxGateOpen)
  }
  let src = null
  let srcGain = null
  let paused = false
  let stopped = false
  let playOffset = -preparation // Negative time shows the approach before audio starts.
  let startedCtxTime = c.currentTime
  let lastAudioSec = playOffset
  let usedTimestamp = false

  function fadeOutCurrentSrc() {
    if (!src) return
    const oldSrc = src, oldGain = srcGain
    src = null; srcGain = null
    const now = c.currentTime
    try {
      if (oldGain) {
        oldGain.gain.cancelScheduledValues(now)
        oldGain.gain.setValueAtTime(oldGain.gain.value, now)
        oldGain.gain.linearRampToValueAtTime(0, now + 0.018)
      }
      oldSrc.stop(now + 0.022)
    } catch {
      try { oldSrc.stop() } catch {}
    }
    setTimeout(() => {
      try { oldSrc.disconnect() } catch {}
      try { oldGain?.disconnect() } catch {}
    }, 45)
  }

  function startNode(fromSec) {
    if (stopped || fromSec >= maxDur) return
    const node = c.createBufferSource()
    const nodeGain = c.createGain()
    node.buffer = buffer
    node.connect(nodeGain).connect(out)
    const nowCtx = c.currentTime
    const lead = .04 + Math.max(0, -fromSec)
    const offsetSec = Math.max(0, fromSec)
    const playLen = maxDur - offsetSec
    startedCtxTime = nowCtx + lead - offsetSec
    node.start(nowCtx + lead, offsetSec, playLen)
    if (watchNotes) {
      stopScheduledKeys = scheduleHitTrack(meta, watchNotes, nowCtx + lead, offsetSec, playLen, true)
    } else if (lockedPlayNotes) {
      stopScheduledKeys = scheduleHitTrack(meta, lockedPlayNotes, nowCtx + lead, offsetSec, playLen, sfxGateOpen)
    }
    // AIZO short version: crisp 0.7s fade-out right after the final tail notes (94.3-95.0s)
    // so the 93.5-94.6s climactic vocal & ending hold barrage keep full punch.
    nodeGain.gain.cancelScheduledValues(nowCtx)
    nodeGain.gain.setValueAtTime(1, nowCtx)
    if (String(meta?.audioUrl || '').replace(/^\/+/, '') === 'audio/aizo.mp3' && lengthMode === 'short' && playLen > 0.75) {
      const fadeDur = 0.7
      const fadeStart = nowCtx + lead + playLen - fadeDur
      nodeGain.gain.setValueAtTime(1, fadeStart)
      nodeGain.gain.linearRampToValueAtTime(0.001, fadeStart + fadeDur)
    }
    src = node
    srcGain = nodeGain
  }

  startNode(playOffset)

  // Convert hardware event timestamps to the audible timeline exactly once.
  // Subtract queue time after updating the monotonic playback cursor.
  // touchLagMs compensates mobile display+touch pipeline lag on real touch hits
  // without shifting the visual note approach clock.
  function eventSeconds(stamp, touchLagMs = 0) {
    const sampleMs = performance.now()
    const elapsed = readElapsedSec(sampleMs)
    const queueSec = stamp > 0 ? Math.max(0, sampleMs - stamp) / 1000 : 0
    const lagSec = touchLagMs > 0 ? touchLagMs / 1000 : 0
    return elapsed - queueSec - lagSec
  }

  const isCoarsePointer = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches

  function readElapsedSec(sampleMs = performance.now()) {
    if (paused || stopped) return playOffset
    if (c.state !== 'running') return lastAudioSec
    const cur = c.currentTime
    const reportedOut = c.outputLatency || 0
    const fallbackOut = reportedOut > 0 ? reportedOut : (isCoarsePointer ? 0.032 : 0)
    let estCtx = cur - Math.min(.35, fallbackOut + (c.baseLatency || 0))
    usedTimestamp = false
    if (typeof c.getOutputTimestamp === 'function') {
      const ts = c.getOutputTimestamp()
      if (ts && ts.contextTime > 0 && ts.performanceTime > 0 && Math.abs(sampleMs-ts.performanceTime)<350) {
        const cand = Math.min(cur, ts.contextTime + Math.max(0, (sampleMs - ts.performanceTime) / 1000))
        if (cur - cand >= 0 && cur - cand < .35) {
          estCtx = cand
          usedTimestamp = true
        }
      }
    }
    const songSec = estCtx - startedCtxTime
    if (songSec >= lastAudioSec) lastAudioSec = songSec
    return lastAudioSec
  }

  return {
    durationSec: maxDur,
    totalBeats: (maxDur - firstBeatSec) / beatSec,
    elapsedSec: () => readElapsedSec(),
    eventSeconds,
    eventBeat: (stamp, touchLagMs = 0) => (eventSeconds(stamp, touchLagMs) - firstBeatSec - offsetMs / 1000) / beatSec,
    setOffset(ms) { offsetMs = clampOffset(ms) },
    setSfxGate,
    now: () => (readElapsedSec() - firstBeatSec - offsetMs / 1000) / beatSec,
    isEnded: () => readElapsedSec() >= maxDur,
    pause() {
      if (paused || stopped) return
      playOffset = readElapsedSec()
      stopKeys()
      paused = true
      fadeOutCurrentSrc()
    },
    resume() {
      if (!paused || stopped) return
      paused = false
      c.resume().catch(() => {})
      lastAudioSec = playOffset
      startNode(playOffset)
    },
    stop() {
      if (stopped) return
      stopped = true
      stopKeys()
      paused = true
      fadeOutCurrentSrc()
      setTimeout(() => { try { out.disconnect() } catch {} }, 55)
    },
    sync: () => ({
      offsetMs: clampOffset(offsetMs),
      touchInputLagMs: TOUCH_INPUT_LAG_MS,
      sfxLocked: Boolean(lockedPlayNotes),
      sfxGateOpen,
      outputLatencyMs: Math.round((c.outputLatency || 0) * 1000),
      baseLatencyMs: Math.round((c.baseLatency || 0) * 1000),
      usedTimestamp,
      state: c.state,
      paused
    })
  }
}

// 兼容旧 clock()（仅用于无 AIZO buffer 的极端兜底）
export function clock() {
  const { context: c, music } = audioBus()
  const out = c.createGain()
  out.connect(music)
  c.resume()
  const origin = c.currentTime + 0.15
  let offsetMs = getOffsetMs()
  let step = 0, paused = false, lastAudioSec = c.currentTime
  function queue() {
    if (paused) return
    while (step < total * 2 && origin + step * beat / 2 < c.currentTime + 0.22) {
      const t = origin + step * beat / 2
      if (t >= c.currentTime) drum(c, out, t, step)
      step++
    }
  }
  queue()
  const handle = setInterval(queue, 35)
  return {
    durationSec: total * beat,
    totalBeats: total,
    elapsedSec: () => Math.max(0, c.currentTime - origin),
    setOffset(ms) { offsetMs = clampOffset(ms) },
    now: () => (c.currentTime - origin - offsetMs / 1000) / beat,
    isEnded: () => (c.currentTime - origin) / beat >= total,
    duck() {},
    pause() { paused = true; c.suspend() },
    resume() { paused = false; c.resume(); queue() },
    stop() { clearInterval(handle); out.disconnect() },
    sync: () => ({ offsetMs, state: c.state })
  }
}
