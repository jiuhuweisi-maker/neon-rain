import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { grid } from '../beat-grid.js'
import { auditChart } from '../scripts/verify_all_charts.mjs'

const KEYS = ['D', 'F', 'J', 'K']
const SAMPLE_RATE = 22050
const FPS = 200 // 5 ms per frame

// ==================== 11 首曲风差异化档案 ====================
const PROFILES = {
  'that-girl': {
    style: '快歌底力+律动推进向',
    targetNps: 7.5, simpleNps: 2.55,
    subdivs: [0, 0.25, 0.5, 0.75],
    holdShare: 0.11, flickShare: 0.125, chordShare: 0.145,
    syncopation: 0.45, stairBias: 0.35, holdMinBeats: 1.0, holdMaxBeats: 2.0,
    chordCooldown: 1.0, holdCooldown: 2.5, flickCooldown: 1.5,
    chorusBoost: 1.28, verseCalm: 0.85, allow16th: true
  },
  'yuai': {
    style: '抒情慢板·跳拍与配置向',
    targetNps: 5.1, simpleNps: 2.15,
    subdivs: [0, 0.25, 0.5, 0.75],
    holdShare: 0.155, flickShare: 0.125, chordShare: 0.11,
    syncopation: 0.88, stairBias: 0.30, holdMinBeats: 1.0, holdMaxBeats: 2.5,
    chordCooldown: 1.75, holdCooldown: 2.25, flickCooldown: 1.75,
    chorusBoost: 1.22, verseCalm: 0.78, allow16th: false
  },
  'xinsi': {
    style: '抒情渐进·烟火长条配置向',
    targetNps: 5.5, simpleNps: 2.20,
    subdivs: [0, 0.25, 0.5, 0.75],
    holdShare: 0.145, flickShare: 0.13, chordShare: 0.12,
    syncopation: 0.78, stairBias: 0.32, holdMinBeats: 1.0, holdMaxBeats: 2.5,
    chordCooldown: 1.5, holdCooldown: 2.25, flickCooldown: 1.5,
    chorusBoost: 1.32, verseCalm: 0.76, allow16th: false
  },
  'ruguokeyi': {
    style: '深情慢板·人声长条跳拍向',
    targetNps: 5.2, simpleNps: 2.05,
    subdivs: [0, 0.25, 0.5, 0.75],
    holdShare: 0.155, flickShare: 0.125, chordShare: 0.115,
    syncopation: 0.85, stairBias: 0.28, holdMinBeats: 1.0, holdMaxBeats: 2.0,
    chordCooldown: 1.5, holdCooldown: 2.25, flickCooldown: 1.75,
    chorusBoost: 1.28, verseCalm: 0.76, allow16th: false
  },
  'all-my-people': {
    style: '电音舞曲·切分律动爆发向',
    targetNps: 8.6, simpleNps: 2.15,
    subdivs: [0, 0.25, 0.5, 0.75],
    holdShare: 0.105, flickShare: 0.135, chordShare: 0.16,
    syncopation: 0.72, stairBias: 0.22, holdMinBeats: 0.75, holdMaxBeats: 1.25,
    chordCooldown: 0.75, holdCooldown: 2.25, flickCooldown: 1.25,
    chorusBoost: 1.38, verseCalm: 0.84, allow16th: true
  },
  'light-dance': {
    style: '轻舞曲·灵动折返技巧配置向',
    targetNps: 8.4, simpleNps: 2.10,
    subdivs: [0, 0.25, 0.5, 0.75],
    holdShare: 0.11, flickShare: 0.14, chordShare: 0.145,
    syncopation: 0.80, stairBias: 0.42, holdMinBeats: 0.75, holdMaxBeats: 1.25,
    chordCooldown: 1.0, holdCooldown: 2.25, flickCooldown: 1.25,
    chorusBoost: 1.35, verseCalm: 0.85, allow16th: true
  },
  '520am': {
    style: '夜色R&B·懒散跳拍延音配置向',
    targetNps: 5.1, simpleNps: 1.95,
    subdivs: [0, 0.25, 0.5, 0.75],
    holdShare: 0.15, flickShare: 0.125, chordShare: 0.115,
    syncopation: 0.90, stairBias: 0.28, holdMinBeats: 1.0, holdMaxBeats: 2.0,
    chordCooldown: 1.5, holdCooldown: 2.0, flickCooldown: 1.5,
    chorusBoost: 1.26, verseCalm: 0.78, allow16th: false
  },
  'pengyou': {
    style: '摇滚酒歌·欢快跳拍双押向',
    targetNps: 8.4, simpleNps: 2.15,
    subdivs: [0, 0.25, 0.5, 0.75],
    holdShare: 0.11, flickShare: 0.13, chordShare: 0.16,
    syncopation: 0.68, stairBias: 0.25, holdMinBeats: 0.75, holdMaxBeats: 1.25,
    chordCooldown: 0.75, holdCooldown: 2.25, flickCooldown: 1.25,
    chorusBoost: 1.36, verseCalm: 0.84, allow16th: true
  },
  'jiugui': {
    style: '戏剧诡魅·大反差跳拍配置向',
    targetNps: 8.3, simpleNps: 2.10,
    subdivs: [0, 0.25, 0.5, 0.75],
    holdShare: 0.115, flickShare: 0.135, chordShare: 0.155,
    syncopation: 0.82, stairBias: 0.34, holdMinBeats: 0.75, holdMaxBeats: 1.5,
    chordCooldown: 0.75, holdCooldown: 2.25, flickCooldown: 1.25,
    chorusBoost: 1.40, verseCalm: 0.80, allow16th: true
  },
  'dongnan': {
    style: '古风顿挫·切分长条韵尾向',
    targetNps: 8.0, simpleNps: 2.10,
    subdivs: [0, 0.25, 0.5, 0.75],
    holdShare: 0.12, flickShare: 0.135, chordShare: 0.145,
    syncopation: 0.78, stairBias: 0.36, holdMinBeats: 0.75, holdMaxBeats: 1.5,
    chordCooldown: 1.0, holdCooldown: 2.25, flickCooldown: 1.25,
    chorusBoost: 1.34, verseCalm: 0.82, allow16th: true
  }
}

// 解码 MP3 并提取三频带真实能量与瞬态特征
function analyzeMp3(mp3Path) {
  const r = spawnSync('ffmpeg', [
    '-v', 'error', '-i', mp3Path,
    '-ac', '1', '-ar', String(SAMPLE_RATE), '-f', 'f32le', 'pipe:1'
  ], { maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) throw Error('ffmpeg failed on ' + mp3Path + ': ' + r.stderr?.toString())
  const pcm = new Float32Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.byteLength >> 2)
  const lowA = 1 - Math.exp(-2 * Math.PI * 180 / SAMPLE_RATE)
  const highA = 1 - Math.exp(-2 * Math.PI * 2400 / SAMPLE_RATE)
  const nFrames = Math.floor(pcm.length * FPS / SAMPLE_RATE)
  const bass = new Float32Array(nFrames)
  const mid = new Float32Array(nFrames)
  const high = new Float32Array(nFrames)
  const bassFlux = new Float32Array(nFrames)
  const midFlux = new Float32Array(nFrames)
  const highFlux = new Float32Array(nFrames)
  const totalFlux = new Float32Array(nFrames)
  let lp = 0, hp = 0, pb = 0, pm = 0, ph = 0
  for (let f = 0, i = 0; f < nFrames; f++) {
    const end = Math.min(pcm.length, Math.round((f + 1) * SAMPLE_RATE / FPS))
    let sb = 0, sm = 0, sh = 0
    for (; i < end; i++) {
      const x = pcm[i]
      lp += lowA * (x - lp)
      hp += highA * (x - hp)
      const b = lp, m = hp - lp, hi = x - hp
      sb += b * b; sm += m * m; sh += hi * hi
    }
    const len = Math.max(1, end - Math.round(f * SAMPLE_RATE / FPS))
    const rb = Math.sqrt(sb / len), rm = Math.sqrt(sm / len), rh = Math.sqrt(sh / len)
    bass[f] = rb; mid[f] = rm; high[f] = rh
    const fb = Math.max(0, rb - pb), fm = Math.max(0, rm - pm), fh = Math.max(0, rh - ph)
    bassFlux[f] = fb; midFlux[f] = fm; highFlux[f] = fh
    totalFlux[f] = fb * 1.15 + fm + fh * 1.1
    pb = rb; pm = rm; ph = rh
  }
  const meanOf = arr => {
    let s = 0
    for (let i = 0; i < arr.length; i++) s += arr[i]
    return s / Math.max(1, arr.length) || 1e-6
  }
  const norm = {
    bass: meanOf(bass), mid: meanOf(mid), high: meanOf(high),
    bassFlux: meanOf(bassFlux), midFlux: meanOf(midFlux),
    highFlux: meanOf(highFlux), totalFlux: meanOf(totalFlux)
  }
  const peakWindow = (arr, sec, winFrames = 5) => {
    const c = Math.round(sec * FPS)
    let best = 0
    for (let k = Math.max(0, c - winFrames); k <= Math.min(nFrames - 1, c + winFrames); k++) {
      if (arr[k] > best) best = arr[k]
    }
    return best
  }
  const avgWindow = (arr, secA, secB) => {
    const a = Math.max(0, Math.round(secA * FPS))
    const b = Math.min(nFrames - 1, Math.round(secB * FPS))
    if (b <= a) return 0
    let s = 0
    for (let k = a; k <= b; k++) s += arr[k]
    return s / (b - a + 1)
  }
  return {
    sample(sec, spanSec = 0.25) {
      return {
        flux: peakWindow(totalFlux, sec, 5) / norm.totalFlux,
        bass: peakWindow(bassFlux, sec, 5) / norm.bassFlux,
        mid: peakWindow(midFlux, sec, 5) / norm.midFlux,
        high: peakWindow(highFlux, sec, 5) / norm.highFlux,
        rms: avgWindow(mid, sec, sec + spanSec) / norm.mid,
        sustain: avgWindow(mid, sec + 0.05, sec + spanSec) / norm.mid,
        bassBody: avgWindow(bass, sec, sec + spanSec) / norm.bass
      }
    }
  }
}

// 4 拍乐句多样手型库（彻底避免单调复读）
const PHRASE_PATTERNS = {
  altA:    [0, 2, 1, 3, 0, 3, 1, 2],
  altB:    [3, 1, 2, 0, 3, 0, 2, 1],
  rollUp:  [0, 1, 2, 3, 2, 1, 0, 2],
  rollDn:  [3, 2, 1, 0, 1, 2, 3, 1],
  zigIn:   [0, 3, 1, 2, 3, 0, 2, 1],
  zigOut:  [1, 2, 0, 3, 2, 1, 3, 0],
  bounceL: [0, 2, 1, 2, 0, 3, 1, 3],
  bounceR: [3, 1, 2, 1, 3, 0, 2, 0]
}
const PATTERN_KEYS = Object.keys(PHRASE_PATTERNS)
const SYM_PAIRS = [[0, 3], [1, 2]]

// ==================== AIZO 定点外科手术优化 ====================
function polishAizo() {
  const dir = 'public/audio/charts'
  const meta = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
  const hardPack = JSON.parse(readFileSync(join(dir, 'hard.json'), 'utf8'))
  const notes = hardPack.short.map(n => ({ ...n, nodes: n.nodes ? n.nodes.map(p => ({ ...p })) : undefined }))
  const beatSec = meta.beatSec
  const timing = { ...meta, phaseMs: meta.charts.hard.shortPhaseMs }
  const { seconds } = grid(timing)

  // 保护区：开局 15 键楼梯（intro）与两段副歌入口楼梯（chorus1 入口 b77..94、chorus2 入口 b242..262）
  const isProtectedStair = n =>
    n.section === 'intro' ||
    (n.at >= 77 && n.at <= 94.5) ||
    (n.at >= 241.5 && n.at <= 262.5)

  // 1. 修复 3 处长条双指硬伤（不动起音时刻与楼梯轨道！）
  for (const n of notes) {
    // (a) b82.0 Lane 0 长条覆盖同手 b82.5 Lane 1 -> 转为 tap，完整保留 0-1-2-3 副歌入口楼梯！
    if (n.type === 'hold' && Math.abs(n.at - 82) < 0.05 && n.lane === 0) {
      n.type = 'tap'; n.duration = 0
    }
    // (b) b17.0 Lane 1 长条（0.5 拍）紧接 b18.0 [1,2] 双押 -> 转为 tap
    if (n.type === 'hold' && Math.abs(n.at - 17) < 0.05 && n.lane === 1) {
      n.type = 'tap'; n.duration = 0
    }
    // (c) b125.5 Lane 2 长条（1.0 拍）紧接 b127.0 [1,2] 双押 -> 收短至 0.5 拍（留足 304ms 安全松手）
    if (n.type === 'hold' && Math.abs(n.at - 125.5) < 0.05 && n.lane === 2) {
      n.duration = 0.5
    }
  }

  // 2. 修复剩余的 4 处反手错位双押 (0+2 / 1+3) -> 顺手对称双押 (0+3 / 1+2)，且不触碰保护区楼梯轨道
  const byAt = new Map()
  for (const n of notes) {
    const k = Math.round(n.at * 1000)
    if (!byAt.has(k)) byAt.set(k, [])
    byAt.get(k).push(n)
  }
  const sortedKeys = [...byAt.keys()].sort((a, b) => a - b)
  for (let idx = 0; idx < sortedKeys.length; idx++) {
    const g = byAt.get(sortedKeys[idx])
    if (g.length !== 2) continue
    g.sort((a, b) => a.lane - b.lane)
    const isDiag = (g[0].lane === 0 && g[1].lane === 2) || (g[0].lane === 1 && g[1].lane === 3)
    if (!isDiag) continue
    const prevLanes = new Set((byAt.get(sortedKeys[idx - 1]) || []).map(x => x.lane))
    const nextLanes = new Set((byAt.get(sortedKeys[idx + 1]) || []).map(x => x.lane))
    // 优先选择与前后轨道最少冲突的对称双押
    const cand = [[0, 3], [1, 2]].sort((p, q) => {
      const score = pair => (prevLanes.has(pair[0]) ? 1 : 0) + (prevLanes.has(pair[1]) ? 1 : 0) +
        (nextLanes.has(pair[0]) ? 1 : 0) + (nextLanes.has(pair[1]) ? 1 : 0)
      return score(p) - score(q)
    })[0]
    g[0].lane = cand[0]; g[0].key = KEYS[cand[0]]
    g[1].lane = cand[1]; g[1].key = KEYS[cand[1]]
  }

  // 3. 温和抬升副歌与乐句重音处的 Flick 频率（26 -> ~50，占比 ~8.3%），严格不动楼梯与双押/长条
  const flickTimes = notes.filter(n => n.type === 'flick').map(n => n.at)
  const holdWindows = notes.filter(n => n.type === 'hold' || n.type === 'slide').map(n => [n.at, n.at + n.duration])
  const audio = analyzeMp3('public/audio/aizo.mp3')
  const candidates = []
  for (let i = 1; i < notes.length - 1; i++) {
    const n = notes[i]
    if (n.type !== 'tap' || n.chordCount >= 2 || isProtectedStair(n)) continue
    if (!['brass', 'chorus1', 'prechorus', 'chorus2'].includes(n.section)) continue
    // 不放进活跃长条内部或刚出长条
    if (holdWindows.some(([a, b]) => n.at >= a - 0.1 && n.at <= b + 0.6)) continue
    // 优先落在句末/强拍/反拍、且前后非 16 分急连处，顺手好甩
    const prevDt = (n.at - notes[i - 1].at) * beatSec * 1000
    const nextDt = (notes[i + 1].at - n.at) * beatSec * 1000
    if (prevDt < 140 || nextDt < 140) continue
    const sec = seconds(n.at)
    const feat = audio.sample(sec, 0.15)
    const isPhraseAccent = (Math.abs((n.at % 4) - 3) < 0.05 || Math.abs((n.at % 4) - 3.5) < 0.05 || Math.abs(n.at % 2) < 0.05)
    const sectionWeight = (n.section === 'chorus1' || n.section === 'chorus2') ? 1.35 : 1.0
    const score = (feat.high * 0.65 + feat.flux * 0.35) * sectionWeight * (isPhraseAccent ? 1.25 : 1.0)
    candidates.push({ n, score })
  }
  candidates.sort((a, b) => b.score - a.score)
  const targetFlicks = 50
  for (const { n } of candidates) {
    if (flickTimes.length >= targetFlicks) break
    if (flickTimes.some(ft => Math.abs(ft - n.at) < 2.0)) continue
    n.type = 'flick'
    flickTimes.push(n.at)
  }

  // 4. 最终检查并保存 AIZO hard.json（保持 full、manifest BPM/Offset/shortPhaseMs 不变）
  const audit = auditChart('aizo', 'hard', meta, notes)
  if (audit.violations.holdEndToChord || audit.violations.holdSameHandOverlap || audit.violations.sameHandChords) {
    throw Error('AIZO polish violation: ' + JSON.stringify(audit.violations))
  }
  hardPack.short = notes
  writeFileSync(join(dir, 'hard.json'), JSON.stringify(hardPack))
  return audit
}

// ==================== 10 首歌曲按音频+曲风差异化重谱 ====================
function buildSongCharts(id) {
  const dir = join('public/audio/songs', id)
  const meta = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
  const profile = PROFILES[id]
  const mp3Path = join('public', meta.audioUrl.replace(/^\//, ''))
  const audio = analyzeMp3(mp3Path)
  const beatSec = meta.beatSec
  const { seconds } = grid(meta)

  // 读取原谱以获取各曲合理的前奏起键位置（如 如果可以 17s / 心似烟火 9s，绝不在静音前奏乱塞键！）
  const oldHard = JSON.parse(readFileSync(join(dir, meta.charts.hard.file), 'utf8')).short
  const oldSimple = JSON.parse(readFileSync(join(dir, meta.charts.easy.file), 'utf8')).short
  const startSec = Math.max(5.0, Math.min(seconds(oldHard[0].at), seconds(oldSimple[0].at)) - 0.05)
  const endSecLimit = meta.shortEndSec - 0.35
  const startBeat = Math.ceil((startSec - meta.firstBeatSec) / beatSec)
  const maxBeat = Math.floor((endSecLimit - meta.firstBeatSec) / beatSec * 4) / 4

  const sectionAt = sec => meta.sections?.find(s => sec >= s.startSec && sec < s.endSec)?.id || 'verse'
  const chorusStarts = (meta.sections || [])
    .filter((s, i) => /^(chorus|drop)/.test(s.id) && !/^(chorus|drop)/.test(meta.sections[i - 1]?.id || ''))
    .map(s => Math.round((s.startSec - meta.firstBeatSec) / beatSec))

  // --- A. 构造候选网格拍点（仅真实音频有声处！）---
  function generateDiff(diff) {
    const hard = diff === 'hard'
    const minNonChordBeats = 0.068 / beatSec
    const minHandBeats = 0.126 / beatSec
    const minLaneGapBeats = 0.118 / beatSec
    const minHoldEndToChordBeats = 0.235 / beatSec
    const minHoldEndToHandBeats = 0.152 / beatSec
    const minHoldEndToLaneBeats = 0.162 / beatSec
    const minHoldBeats = Math.max(hard ? profile.holdMinBeats : 1.0, Math.ceil((0.165 / beatSec) * 4) / 4)
    const maxHoldBeats = hard ? profile.holdMaxBeats : 2.0

    const targetCount = Math.round((hard ? profile.targetNps : profile.simpleNps) * meta.shortEndSec)
    const subdivs = hard ? profile.subdivs : [0]

    // 1. 对每个网格槽打音频显著度分
    const slots = []
    for (let b = startBeat; b <= maxBeat; b++) {
      for (const off of subdivs) {
        const at = Math.round((b + off) * 4) / 4
        if (at > maxBeat) continue
        const sec = seconds(at)
        if (sec < startSec || sec > endSecLimit) continue
        // 静音段绝不放音符
        const e1 = meta.energy1Hz?.[Math.floor(sec)] ?? 0.3
        if (e1 < 0.04) continue
        const f = audio.sample(sec, Math.min(0.45, beatSec * 1.1))
        if (f.rms < 0.12 && f.flux < 0.35) continue

        const secId = sectionAt(sec)
        const isChorus = /^(chorus|drop)/.test(secId)
        const inPreFill = chorusStarts.some(cs => at >= cs - 4 && at < cs)

        // 区分拍位权重：抒情/跳拍曲突出 0.5/0.75 反拍与切分，快歌突出流畅步进
        const isQuarter = off === 0
        const isEighth = off === 0.5
        const isSixteenth = off === 0.25 || off === 0.75
        if (!hard && !isQuarter && !isEighth) continue
        if (hard && isSixteenth && !profile.allow16th && !inPreFill && off === 0.25 && f.flux < 1.35) continue

        let beatBias = isQuarter ? 1.25 : isEighth ? (0.85 + 0.38 * profile.syncopation) : (0.52 + 0.32 * profile.syncopation)
        // 切分跳拍加权：在慢歌/中速跳拍曲中，0.75 拍（附点切分）和反拍 0.5 给予更高表现优先级
        if (hard && profile.syncopation >= 0.75 && (off === 0.5 || off === 0.75) && (b % 2 === 0 || b % 4 === 1)) {
          beatBias *= 1.18
        }
        const sectionMult = isChorus ? profile.chorusBoost : profile.verseCalm
        const score = (f.flux * 0.55 + f.bass * 0.22 + f.mid * 0.15 + f.high * 0.08) * beatBias * sectionMult
        slots.push({ at, b, off, sec, secId, isChorus, inPreFill, f, score, isQuarter, isEighth, isSixteenth })
      }
    }

    // 2. 分段按预算筛选起音时刻（避免密度平铺，拉开主歌/预副歌/副歌呼吸感）
    // 预副歌前 2 拍适当留白，副歌前 4 拍留出过门加速感
    const selectedMoments = []
    const desiredMoments = hard ? Math.round(targetCount / (1 + profile.chordShare * 0.9)) : targetCount
    // 把全曲按 4 拍小节分组，按各小节能量与段落权重分配目标时刻数
    const barMap = new Map()
    for (const s of slots) {
      const bar = Math.floor(s.at / 4)
      if (!barMap.has(bar)) barMap.set(bar, [])
      barMap.get(bar).push(s)
    }
    const bars = [...barMap.entries()].sort((a, b) => a[0] - b[0])
    const barWeights = bars.map(([bar, list]) => {
      const avgRms = list.reduce((a, s) => a + s.f.rms, 0) / list.length
      const hasChorus = list.some(s => s.isChorus)
      const isFill = list.some(s => s.inPreFill)
      const isPreBreak = chorusStarts.some(cs => bar * 4 >= cs - 8 && bar * 4 < cs - 4)
      let w = Math.max(0.35, Math.min(1.6, avgRms))
      if (hasChorus) w *= profile.chorusBoost
      else if (isPreBreak) w *= 0.68 // 副歌前呼吸低谷
      else if (isFill) w *= 1.25
      else w *= profile.verseCalm
      return w
    })
    const weightSum = barWeights.reduce((a, b) => a + b, 0) || 1

    let prevPickedAt = -Infinity
    bars.forEach(([bar, list], idx) => {
      const barStart = bar * 4
      const isFillBar = hard && chorusStarts.some(cs => barStart >= cs - 4 && barStart < cs)
      const isChorusBar = list.some(s => s.isChorus)
      const cap = hard ? (profile.allow16th ? (isChorusBar ? 15 : 13) : 9) : 5
      let quota = Math.max(hard ? 3 : 2, Math.min(cap, Math.round(desiredMoments * barWeights[idx] / weightSum)))
      if (isFillBar) quota = Math.min(cap, Math.max(quota, profile.allow16th ? 10 : 7))

      // 排序挑选本小节最有音乐依据的拍点，同时在 fill 小节保底规整加速过门
      let chosen = []
      if (isFillBar) {
        // 前 2 拍 8 分铺垫 + 后 2 拍流畅 16 分（或 8 分）加速收束
        const cs = chorusStarts.find(c => barStart >= c - 4 && barStart < c)
        const step2 = (profile.allow16th && beatSec * 0.25 * 1000 >= 75) ? 0.25 : 0.5
        const fillBeats = [cs - 4, cs - 3.5, cs - 3, cs - 2.5]
        for (let t = cs - 2; t < cs - 0.01; t += step2) fillBeats.push(Math.round(t * 4) / 4)
        for (const fb of fillBeats) {
          const match = list.find(s => Math.abs(s.at - fb) < 0.01)
          if (match) chosen.push({ ...match, isFill: true, isFillEnd: Math.abs(fb - fillBeats.at(-1)) < 0.01 })
        }
      } else {
        // 始终优先保证小节第一拍（若有声），其余按音频得分挑，并严格遵守最小间隔与防连密
        const ranked = [...list].sort((a, b) => b.score - a.score)
        for (const s of ranked) {
          if (chosen.length >= quota) break
          if (chosen.some(c => Math.abs(c.at - s.at) < minNonChordBeats)) continue
          // 慢歌抒情向不连出 3 个以上紧贴 16 分，保留跳拍呼吸感
          if (hard && !profile.allow16th && s.isSixteenth) {
            const near16 = chosen.filter(c => Math.abs(c.at - s.at) <= 0.3).length
            if (near16 >= 1) continue
          }
          chosen.push(s)
        }
      }
      chosen.sort((a, b) => a.at - b.at)
      for (const s of chosen) {
        if (s.at - prevPickedAt < minNonChordBeats) continue
        selectedMoments.push(s)
        prevPickedAt = s.at
      }
    })

    // 3. 逐时刻编排双指人体工学轨道 + 键型联动 (Tap <-> Hold <-> Flick <-> Chord)
    const notes = []
    const laneFree = [-Infinity, -Infinity, -Infinity, -Infinity]
    const handFree = [-Infinity, -Infinity]
    const handHoldEnd = [-Infinity, -Infinity] // 专门追踪长条结束时刻，严防长条尾接双押与粘手！
    const handLoad = [0, 0]

    let chordIdSeq = 0, chordMoments = 0, holdCount = 0, flickCount = 0
    let lastChordAt = -Infinity, lastHoldAt = -Infinity, lastFlickAt = -Infinity
    let prevSingleLane = -1, prevStreak = 0, prevHand = 1
    let prevMomentLanes = new Set()
    const recentSingles = []
    let activeHold = null // { note, hand, lane, endAt, counterCount }
    let lastHoldEndAt = -Infinity, lastHoldHand = -1
    let phraseKeyIdx = 0

    for (let i = 0; i < selectedMoments.length; i++) {
      const m = selectedMoments[i]
      const at = m.at
      const nextM = selectedMoments[i + 1]

      // 清理已结束的活跃长条
      if (activeHold && at >= activeHold.endAt - 0.001) {
        lastHoldEndAt = activeHold.endAt
        lastHoldHand = activeHold.hand
        activeHold = null
      }

      // 每 4 拍换一个乐句手型，杜绝 8 拍机械死循环
      const barIdx = Math.floor(at / 4)
      const phrasePattern = PHRASE_PATTERNS[PATTERN_KEYS[(barIdx + (m.isChorus ? 3 : 0) + phraseKeyIdx) % PATTERN_KEYS.length]]

      // 检查各轨可用性（含严格同手松手间隔 + 零相邻时刻同轨粘指/跨双押纵连！）
      const canLane = l => {
        const h = l >> 1
        if (activeHold && activeHold.hand === h) return false
        if (prevMomentLanes.has(l)) return false
        if (at < laneFree[l] - 1e-4) return false
        if (at < handFree[h] - 1e-4) return false
        if (at < handHoldEnd[h] + minHoldEndToHandBeats - 1e-4) return false
        return true
      }

      // 判定当前能否放对称双押（Hard 且无活跃长条 且距离任何长条结束 >= 220ms！）
      const safeForChord = hard && !activeHold &&
        (at - lastHoldEndAt >= minHoldEndToChordBeats - 1e-4) &&
        (at - lastChordAt >= profile.chordCooldown) &&
        !m.isFill

      // 计算期望双押率
      const wantChord = safeForChord &&
        (m.isChorus || m.isQuarter || m.f.bass >= 1.25) &&
        (chordMoments / Math.max(1, i + 1) < profile.chordShare * (m.isChorus ? 1.22 : 0.88)) &&
        (m.f.bass >= 1.05 || m.f.flux >= 1.28)

      if (wantChord) {
        // 严格优先对称双押 [0,3] 和 [1,2]（100% 对称双押，绝不滥用 0+2 / 1+3！）
        const pairOrder = (chordMoments % 2 === 0) ? SYM_PAIRS : [SYM_PAIRS[1], SYM_PAIRS[0]]
        const chosenPair = pairOrder.find(([a, b]) => canLane(a) && canLane(b))
        if (chosenPair) {
          chordIdSeq++
          chordMoments++
          lastChordAt = at
          for (const l of chosenPair) {
            notes.push({ at, lane: l, key: KEYS[l], type: 'tap', duration: 0, section: m.secId, chordId: chordIdSeq, chordCount: 2 })
            laneFree[l] = at + minLaneGapBeats
            handFree[l >> 1] = at + minHandBeats
            handLoad[l >> 1]++
          }
          prevMomentLanes = new Set(chosenPair)
          prevSingleLane = -1
          prevStreak = 0
          continue
        }
      }

      // 单键手型决策：若正按着长条，只能用另一只手陪打；
      // 刚打完双押起步时由负载更轻的手先出（且奇偶变化避免死循环）；单键之间始终优先左右手自然交替！
      let targetHand
      if (activeHold) {
        // Simple 模式严禁长条期间另手并发
        if (!hard) continue
        targetHand = 1 - activeHold.hand
        // 长条期间最多配 2 个干净的陪打，保持清爽不拥挤
        if (activeHold.counterCount >= 2 && m.isSixteenth) continue
      } else if (m.isFill) {
        targetHand = 1 - prevHand
      } else if (prevMomentLanes.size >= 2) {
        // 双押后的第一颗单键：按负载与乐句索引自然换手起拍，防止连续几组双押之间永远同一只手起手
        const diffLoad = handLoad[0] - handLoad[1]
        if (Math.abs(diffLoad) >= 2) targetHand = diffLoad > 0 ? 1 : 0
        else targetHand = (chordMoments + phraseKeyIdx) & 1
      } else if (Math.abs(handLoad[0] - handLoad[1]) >= 5 && i > 0 && (at - selectedMoments[i - 1].at) >= 0.75) {
        // 乐句呼吸间隙时平滑拉回左右手平衡，绝不在紧凑交互中断拍
        targetHand = handLoad[0] > handLoad[1] ? 1 : 0
      } else {
        targetHand = 1 - prevHand
      }

      // 在目标手内挑最顺手的轨道（参考乐句模板，避开连续 3 颗同轨 & 机械 4 键死循环）
      const patLane = phrasePattern[i % phrasePattern.length]
      let lane = (patLane >> 1) === targetHand ? patLane : (targetHand * 2 + (patLane & 1))
      if (recentSingles.length >= 8) {
        const a4 = recentSingles.slice(-8, -4).join('')
        const b4 = recentSingles.slice(-4).join('')
        if (a4 === b4 && lane === recentSingles[recentSingles.length - 4] && canLane(lane ^ 1)) {
          lane ^= 1
          phraseKeyIdx++
        }
      }
      if (lane === prevSingleLane && prevStreak >= 2) lane ^= 1
      if (!canLane(lane)) lane ^= 1
      if (!canLane(lane) && !activeHold) {
        // 换另一只手尝试
        const altHand = 1 - targetHand
        lane = altHand * 2 + (patLane & 1)
        if (!canLane(lane)) lane ^= 1
      }
      if (!canLane(lane)) continue

      const hand = lane >> 1
      // 再防一次 3 连同轨
      if (lane === prevSingleLane && prevStreak >= 2) {
        if (canLane(lane ^ 1)) lane ^= 1
        else continue
      }

      // --- 决定键型：Hold / Flick / Tap 流畅联动 ---
      let type = 'tap'
      let duration = 0

      // 1) 优先检验是否做“长条尾后异手顺势上挑 Flick”联动！（慢歌半拍可达 ~0.48s，放宽到 0.52s）
      const justReleasedOtherHand = hard && !activeHold && lastHoldHand >= 0 && hand !== lastHoldHand &&
        (at - lastHoldEndAt >= 0.05 / beatSec) && (at - lastHoldEndAt <= 0.52 / beatSec)

      // 2) 检查是否放长条 Hold（主歌/延音强处高发，副歌保留短律动长条，并主动把长条区间内的多余时刻交给对侧陪打）
      const holdBudget = hard
        ? (holdCount / Math.max(1, notes.length + 1) < profile.holdShare * (m.isChorus ? (profile.allow16th ? 0.65 : 0.90) : 1.32))
        : (holdCount / Math.max(1, notes.length + 1) < 0.14)

      const canStartHold = !activeHold && !m.isFill && holdBudget &&
        (at - lastHoldAt >= (hard ? profile.holdCooldown * 0.8 : 3.5)) &&
        (m.f.sustain >= 0.42 || m.isQuarter || m.isEighth) &&
        (at + minHoldBeats <= maxBeat - 0.5) &&
        (!hard || Math.abs(handLoad[0] - handLoad[1]) < 4 || hand === (handLoad[0] >= handLoad[1] ? 0 : 1))

      if (canStartHold) {
        let candidateDurs = hard ? [1.5, 1.25, 1.0, 0.75, 2.0] : [2, 1]
        candidateDurs = candidateDurs.filter(d => d >= minHoldBeats && d <= maxHoldBeats && at + d <= maxBeat - 0.25)
        let pickedDur = 0
        for (const d of candidateDurs) {
          const endAt = Math.round((at + d) * 4) / 4
          if (seconds(endAt) > endSecLimit) continue
          if (chorusStarts.some(cs => at < cs - 4 && endAt > cs - 4.25)) continue
          if (!hard) {
            const clash = selectedMoments.some((om, k) => k > i && om.at < endAt + minHoldEndToHandBeats)
            if (clash) continue
          } else {
            // Hard 模式：只要长条本身不撞进强双押前，长条期间允许对侧手自由陪打 0..2 颗单点（多余的由单手冷却自动跳过，绝不同手冲突！）
            const insideCount = selectedMoments.filter((om, k) => k > i && om.at < endAt).length
            if (insideCount > 4) continue
          }
          pickedDur = d
          break
        }
        if (pickedDur > 0) {
          type = 'hold'
          duration = pickedDur
          holdCount++
          lastHoldAt = at
          activeHold = { hand, lane, endAt: at + duration, counterCount: 0 }
          handHoldEnd[hand] = at + duration
        }
      }

      // 3) 若不是 Hold，则检查是否做清脆 Flick 上滑联动（长条尾异手上挑优先！）
      if (type === 'tap' && hard) {
        const flickBudget = flickCount / Math.max(1, notes.length + 1) < profile.flickShare * (m.isChorus ? 1.28 : 0.96)
        const flickReady = (at - lastFlickAt >= (justReleasedOtherHand ? Math.min(1.0, profile.flickCooldown) : profile.flickCooldown))
        const notTooFastAfter = !nextM || (nextM.at - at) * beatSec * 1000 >= 115
        const wantFlick =
          m.isFillEnd ||
          (justReleasedOtherHand && flickReady && notTooFastAfter && (flickCount / Math.max(1, notes.length + 1) < profile.flickShare * 1.45)) ||
          (flickReady && flickBudget && notTooFastAfter && (
            (m.f.high >= 1.18 && m.f.flux >= 1.1) ||
            (m.isChorus && (Math.abs((at % 4) - 3) < 0.05 || Math.abs((at % 4) - 3.5) < 0.05 || m.off === 0.5)) ||
            (!m.isChorus && m.off !== 0 && m.f.flux >= 1.28)
          ))
        if (wantFlick) {
          type = 'flick'
          flickCount++
          lastFlickAt = at
        }
      }

      // 记录音符并更新手/轨锁
      notes.push({ at, lane, key: KEYS[lane], type, duration, section: m.secId, chordId: 0, chordCount: 1 })
      if (activeHold && type !== 'hold') activeHold.counterCount++
      const endAt = at + duration
      laneFree[lane] = endAt + (duration > 0 ? minHoldEndToLaneBeats : minLaneGapBeats)
      handFree[hand] = Math.max(handFree[hand], endAt + (duration > 0 ? minHoldEndToHandBeats : minHandBeats))
      handLoad[hand]++
      prevHand = hand
      prevMomentLanes = new Set([lane])
      recentSingles.push(lane)
      if (recentSingles.length > 16) recentSingles.shift()
      if (lane === prevSingleLane) prevStreak++
      else { prevSingleLane = lane; prevStreak = 1 }
      if (i % 16 === 15) phraseKeyIdx++
    }

    // 4. 终极双指铁律后处理卫士（保证 0 违例！）
    return sanitizeChart(notes, meta, diff)
  }

  const simpleNotes = generateDiff('simple')
  const hardNotes = generateDiff('hard')

  // 写入 JSON（严守 BPM / firstBeatSec / phaseMs / sections 不变，仅同步 counts）
  const easyPack = JSON.parse(readFileSync(join(dir, meta.charts.easy.file), 'utf8'))
  const hardPack = JSON.parse(readFileSync(join(dir, meta.charts.hard.file), 'utf8'))
  easyPack.short = simpleNotes
  hardPack.short = hardNotes
  meta.charts.easy.counts.short = simpleNotes.length
  meta.charts.hard.counts.short = hardNotes.length

  writeFileSync(join(dir, meta.charts.easy.file), JSON.stringify(easyPack))
  writeFileSync(join(dir, meta.charts.hard.file), JSON.stringify(hardPack))
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(meta, null, 2) + '\n')

  return {
    simple: auditChart(id, 'simple', meta, simpleNotes),
    hard: auditChart(id, 'hard', meta, hardNotes)
  }
}

// 确定性后处理清洗：确保投影后（含 phaseMs）仍然 0 违例
function sanitizeChart(rawNotes, meta, diff) {
  const spec = meta.charts[diff === 'simple' ? 'easy' : 'hard']
  const timing = spec.shortPhaseMs ? { ...meta, phaseMs: spec.shortPhaseMs } : meta
  const { seconds } = grid(timing)
  const beatSec = meta.beatSec
  const notes = rawNotes.sort((a, b) => a.at - b.at || a.lane - b.lane)

  // 将任何导致尾接双押 (<225ms) 或尾接同手 (<148ms) 或同手重叠的长条，在 1/4 拍格内安全缩短或转为 Tap
  const byAt = new Map()
  for (const n of notes) {
    const k = Math.round(n.at * 1000)
    if (!byAt.has(k)) byAt.set(k, [])
    byAt.get(k).push(n)
  }
  const moments = [...byAt.entries()].sort((a, b) => a[0] - b[0])

  for (const n of notes) {
    if (n.type !== 'hold' && n.type !== 'slide') continue
    const startSec = seconds(n.at)
    const hh = n.lane >> 1
    let maxEndSec = meta.shortEndSec - 0.32
    for (const [, g] of moments) {
      const aSec = seconds(g[0].at)
      if (aSec <= startSec + 0.005) continue
      if (g.length >= 2) {
        maxEndSec = Math.min(maxEndSec, aSec - 0.232)
      }
      if (g.some(x => x !== n && (x.lane >> 1) === hh)) {
        maxEndSec = Math.min(maxEndSec, aSec - 0.152)
      }
      if (g.some(x => x !== n && x.lane === n.lane)) {
        maxEndSec = Math.min(maxEndSec, aSec - 0.162)
      }
      if (aSec > startSec + n.duration * beatSec + 0.35) break
    }
    const curEndSec = seconds(n.at + n.duration)
    if (curEndSec > maxEndSec) {
      // 向下找最长的合法拍格时长（simple 严格整数拍，hard 1/4 拍）
      const step = diff === 'simple' ? 1 : 0.25
      let d = Math.floor(((maxEndSec - startSec) / beatSec) / step) * step
      while (d > 0 && seconds(n.at + d) > maxEndSec) d = Math.round((d - step) / step) * step
      if (d > 0 && (seconds(n.at + d) - startSec) >= 0.156) {
        n.duration = d
      } else {
        n.type = 'tap'
        n.duration = 0
        delete n.nodes
      }
    }
  }

  // 重新规整 chordId / chordCount 并清除极少数相位投影后仍过紧的冲突单键
  const clean = []
  const handLastSec = [-Infinity, -Infinity]
  const laneEndSec = [-Infinity, -Infinity, -Infinity, -Infinity]
  const moments2 = new Map()
  for (const n of notes) {
    const k = Math.round(n.at * 1000)
    if (!moments2.has(k)) moments2.set(k, [])
    moments2.get(k).push(n)
  }
  let cid = 0
  let prevMomentSec = -Infinity
  let prevLanes = new Set()
  for (const [, g] of [...moments2.entries()].sort((a, b) => a[0] - b[0])) {
    const aSec = seconds(g[0].at)
    if (aSec - prevMomentSec < 0.068) continue
    if (g.length === 2) {
      let ok = g.every(x => !prevLanes.has(x.lane) && aSec >= laneEndSec[x.lane] + 0.115 && aSec >= handLastSec[x.lane >> 1] + 0.125)
      if (!ok) {
        // 尝试切到另一对对称双押以避开上一时刻轨道
        const alt = SYM_PAIRS.find(([a, b]) => !prevLanes.has(a) && !prevLanes.has(b) &&
          aSec >= laneEndSec[a] + 0.115 && aSec >= laneEndSec[b] + 0.115 &&
          aSec >= handLastSec[0] + 0.125 && aSec >= handLastSec[1] + 0.125)
        if (alt) {
          g[0].lane = alt[0]; g[0].key = KEYS[alt[0]]
          g[1].lane = alt[1]; g[1].key = KEYS[alt[1]]
          ok = true
        }
      }
      if (!ok) {
        // 降级为可用的单键
        const single = g.find(x => !prevLanes.has(x.lane) && aSec >= laneEndSec[x.lane] + 0.115 && aSec >= handLastSec[x.lane >> 1] + 0.125)
        if (!single) continue
        single.chordId = 0; single.chordCount = 1
        const eSec = seconds(single.at + single.duration)
        laneEndSec[single.lane] = eSec
        handLastSec[single.lane >> 1] = Math.max(handLastSec[single.lane >> 1], eSec)
        clean.push(single)
        prevMomentSec = aSec
        prevLanes = new Set([single.lane])
        continue
      }
      cid++
      for (const x of g) {
        x.chordId = cid; x.chordCount = 2; x.type = 'tap'; x.duration = 0
        laneEndSec[x.lane] = aSec
        handLastSec[x.lane >> 1] = aSec
        clean.push(x)
      }
      prevMomentSec = aSec
      prevLanes = new Set(g.map(x => x.lane))
    } else {
      const x = g[0]
      if (prevLanes.has(x.lane)) {
        const alt = x.lane ^ 1
        if (!prevLanes.has(alt) && aSec >= laneEndSec[alt] + 0.115 && aSec >= handLastSec[alt >> 1] + 0.125) {
          x.lane = alt; x.key = KEYS[alt]
        } else {
          continue
        }
      }
      if (aSec < laneEndSec[x.lane] + 0.115 || aSec < handLastSec[x.lane >> 1] + 0.125) continue
      x.chordId = 0; x.chordCount = 1
      const eSec = seconds(x.at + x.duration)
      laneEndSec[x.lane] = eSec
      handLastSec[x.lane >> 1] = Math.max(handLastSec[x.lane >> 1], eSec)
      clean.push(x)
      prevMomentSec = aSec
      prevLanes = new Set([x.lane])
    }
  }

  // 打破任何连续 12 颗以上相同 4 键重复循环（优先同手翻轨，其次安全换手，保持零相邻同轨纵连）
  const momentMap = new Map()
  for (const n of clean) {
    const k = Math.round(n.at * 1000)
    if (!momentMap.has(k)) momentMap.set(k, [])
    momentMap.get(k).push(n)
  }
  const orderedMoments = [...momentMap.entries()].sort((a, b) => a[0] - b[0])
  const momentIndexByKey = new Map(orderedMoments.map(([k], idx) => [k, idx]))
  const singles = clean.filter(n => n.chordCount === 1)

  for (let i = 0; i <= singles.length - 12; i++) {
    const p4 = singles.slice(i, i + 4).map(n => n.lane).join('')
    if (singles.slice(i, i + 12).map(n => n.lane).join('') !== p4.repeat(3)) continue
    let broken = false
    for (let offset = 11; offset >= 6 && !broken; offset--) {
      const cand = singles[i + offset]
      const mIdx = momentIndexByKey.get(Math.round(cand.at * 1000))
      const prevM = mIdx > 0 ? orderedMoments[mIdx - 1][1] : []
      const nextM = mIdx + 1 < orderedMoments.length ? orderedMoments[mIdx + 1][1] : []
      const cStart = seconds(cand.at)
      const cEnd = seconds(cand.at + cand.duration)
      const candidates = [cand.lane ^ 1, (cand.lane ^ 2), (cand.lane ^ 3)]
      for (const alt of candidates) {
        if (prevM.some(x => x.lane === alt) || nextM.some(x => x.lane === alt)) continue
        const altHand = alt >> 1
        const clash = clean.some(o => {
          if (o === cand) return false
          const oStart = seconds(o.at)
          const oEnd = seconds(o.at + o.duration)
          if (o.lane === alt && !(cEnd + 0.165 <= oStart || oEnd + 0.165 <= cStart)) return true
          if ((o.lane >> 1) === altHand && !(cEnd + 0.155 <= oStart || oEnd + 0.155 <= cStart)) return true
          return false
        })
        if (clash) continue
        cand.lane = alt
        cand.key = KEYS[alt]
        broken = true
        i += 7
        break
      }
    }
  }

  return clean
}

// ==================== 执行全部 11 首优化 ====================
console.log('=== POLISHING AIZO ===')
const aizoRes = polishAizo()
console.log('aizo/hard:', { total: aizoRes.total, taps: aizoRes.taps, holds: aizoRes.holds, flicks: aizoRes.flicks, chords: aizoRes.chords, symPct: aizoRes.symPct, nps: aizoRes.nps, violations: aizoRes.violations })

const ready = JSON.parse(readFileSync('catalog-ready.json', 'utf8'))
for (const id of ready) {
  console.log(`\n=== RECHARTING ${id} (${PROFILES[id].style}) ===`)
  const res = buildSongCharts(id)
  console.log(`  simple: tot=${res.simple.total} T=${res.simple.taps} H=${res.simple.holds} NPS=${res.simple.nps} L=${res.simple.leftPct}%`)
  console.log(`  hard:   tot=${res.hard.total} T=${res.hard.taps} H=${res.hard.holds}(c=${res.hard.holdsWithCounter},tf=${res.hard.holdTailToFlick}) F=${res.hard.flicks} C=${res.hard.chords}(sym=${res.hard.symPct}%) NPS=${res.hard.nps} L=${res.hard.leftPct}%`)
}
console.log('\nRECHART_DONE')
