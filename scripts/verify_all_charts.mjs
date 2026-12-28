import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { grid } from '../beat-grid.js'
import { validateNotes } from '../score.js'

const ready = JSON.parse(readFileSync('catalog-ready.json', 'utf8'))
const ids = ['aizo', ...ready]

// 严苛双指铁律阈值
const LIMITS = {
  maxSimul: 2,
  minNonChordGapMs: 65,
  minSameHandStepMs: 120,
  minSameLaneGapMs: 110,
  minHoldMs: 150,
  minHoldEndToChordMs: 220,     // 严禁“长条尽头紧接双押”
  minHoldEndToSameHandMs: 140,  // 长条尾到同手下一键安全松手间隔
  minHoldEndToSameLaneMs: 150,  // 长条尾到同轨下一键安全间隔
  minSymChordPct: 90,           // 对称双押 (0+3 / 1+2) 最低占比
  maxConsecutiveSameLane: 2
}

export function auditChart(id, diff, meta, rawNotes) {
  const spec = meta.charts[diff === 'simple' ? 'easy' : 'hard']
  const timing = spec.shortPhaseMs ? { ...meta, phaseMs: spec.shortPhaseMs } : meta
  const notes = grid(timing).project(rawNotes)
  const beatSec = meta.beatSec

  // 基础并发校验
  const peak = validateNotes(notes, beatSec)

  const byAt = new Map()
  for (const n of notes) {
    const k = Math.round(n.at * 1000)
    if (!byAt.has(k)) byAt.set(k, [])
    byAt.get(k).push(n)
  }

  let holds = 0, flicks = 0, taps = 0
  let chords = 0, symChords = 0, diagChords = 0, sameHandChords = 0
  let holdEndToChord = 0, holdEndToSameHand = 0, holdEndToSameLane = 0, holdSameHandOverlap = 0
  let sameHandJacks = 0, nonChordTooClose = 0, sameLaneOverlap = 0, shortHold = 0, twistedSlide = 0
  let maxSimulHandViolations = 0
  let holdsWithCounter = 0, holdTailToFlick = 0
  const handCounts = [0, 0]

  // 1. 逐时刻双押与并发检查
  const moments = [...byAt.entries()].sort((a, b) => a[0] - b[0])
  for (const [, g] of moments) {
    if (g.length > 2) maxSimulHandViolations++
    if (g.length === 2) {
      chords++
      const ls = g.map(x => x.lane).sort((a, b) => a - b)
      if ((ls[0] >> 1) === (ls[1] >> 1)) sameHandChords++
      else if ((ls[0] === 0 && ls[1] === 3) || (ls[0] === 1 && ls[1] === 2)) symChords++
      else diagChords++
    }
  }

  // 2. 逐音符同手并发、同手步距、连续同轨、长条冲突检查
  const laneEndMs = [-Infinity, -Infinity, -Infinity, -Infinity]
  const handLastOnsetMs = [-Infinity, -Infinity]
  let prevAtMs = -Infinity
  let curLane = -1, streak = 0, maxStreak = 0

  for (let i = 0; i < notes.length; i++) {
    const n = notes[i]
    const atMs = n.at * beatSec * 1000
    const durMs = (n.duration || 0) * beatSec * 1000
    const endMs = atMs + durMs
    const hand = n.lane >> 1
    handCounts[hand]++

    if (n.type === 'hold' || n.type === 'slide') {
      holds++
      if (durMs < LIMITS.minHoldMs - 1) shortHold++
      if (n.type === 'slide') {
        if (!n.nodes || n.nodes.length < 2) twistedSlide++
        else {
          for (let k = 1; k < n.nodes.length; k++) {
            const dl = Math.abs(n.nodes[k].lane - n.nodes[k - 1].lane)
            if (dl > 1 || (n.nodes[k].lane >> 1) !== (n.nodes[0].lane >> 1)) twistedSlide++
          }
        }
      }
    } else if (n.type === 'flick') {
      flicks++
    } else {
      taps++
    }

    // 非同拍最小间隔
    if (atMs > prevAtMs + 0.5 && atMs - prevAtMs < LIMITS.minNonChordGapMs - 0.5) {
      nonChordTooClose++
    }
    prevAtMs = atMs

    // 同轨重叠
    if (atMs < laneEndMs[n.lane] + LIMITS.minSameLaneGapMs - 1) {
      sameLaneOverlap++
    }
    laneEndMs[n.lane] = endMs

    // 同手高频纵连（允许 AIZO 开局/副歌入口人工保留的极少数 16 分顺指楼梯滚指）
    const isChordMember = (byAt.get(Math.round(n.at * 1000))?.length || 1) >= 2
    if (!isChordMember && atMs - handLastOnsetMs[hand] > 0.5 && atMs - handLastOnsetMs[hand] < LIMITS.minSameHandStepMs - 0.5) {
      sameHandJacks++
    }
    if (!isChordMember || (i > 0 && Math.abs(notes[i - 1].at - n.at) < 1e-4)) {
      handLastOnsetMs[hand] = atMs
    }

    // 连续同轨计数（不含双押）
    if (!isChordMember) {
      if (n.lane === curLane) streak++
      else { curLane = n.lane; streak = 1 }
      if (streak > maxStreak) maxStreak = streak
    } else {
      curLane = -1; streak = 0
    }
  }

  // 3. 逐长条严格扫描：同手重叠 / 尾接双押 / 尾接同手过近 / 对侧陪打 / 尾接 Flick 联动
  for (const h of notes) {
    if (h.type !== 'hold' && h.type !== 'slide') continue
    const sMs = h.at * beatSec * 1000
    const eMs = (h.at + h.duration) * beatSec * 1000
    const hh = h.lane >> 1
    let hasCounter = false
    let hasTailFlick = false

    for (const [k, g] of moments) {
      const aMs = (k / 1000) * beatSec * 1000
      if (aMs <= sMs + 5) continue
      // 长条进行中：同手不得再出任何键；异手单点记为陪打联动
      if (aMs < eMs - 10) {
        if (g.some(x => x !== h && (x.lane >> 1) === hh)) holdSameHandOverlap++
        if (g.length >= 2) maxSimulHandViolations++
        if (g.length === 1 && (g[0].lane >> 1) !== hh) hasCounter = true
        continue
      }
      const dt = aMs - eMs
      if (dt > 550) break
      if (g.length >= 2 && dt >= -25 && dt < LIMITS.minHoldEndToChordMs - 1) {
        holdEndToChord++
      }
      if (dt >= -10 && dt < LIMITS.minHoldEndToSameHandMs - 1) {
        if (g.some(x => x !== h && (x.lane >> 1) === hh)) holdEndToSameHand++
      }
      if (dt >= -10 && dt < LIMITS.minHoldEndToSameLaneMs - 1) {
        if (g.some(x => x !== h && x.lane === h.lane)) holdEndToSameLane++
      }
      if (dt >= 40 && dt <= 360 && g.some(x => x.type === 'flick' && (x.lane >> 1) !== hh)) {
        hasTailFlick = true
      }
    }
    if (hasCounter) holdsWithCounter++
    if (hasTailFlick) holdTailToFlick++
  }

  // 4. 任意时刻双指并发检查（同时按住/点击不能 > 2 且不能同手 > 1）
  for (const [, g] of moments) {
    const aMs = g[0].at * beatSec * 1000
    const activeHands = [0, 0]
    for (const x of g) activeHands[x.lane >> 1]++
    for (const h of notes) {
      if (h.type !== 'hold' && h.type !== 'slide') continue
      const sMs = h.at * beatSec * 1000
      const eMs = (h.at + h.duration) * beatSec * 1000
      if (sMs < aMs - 15 && eMs > aMs + 15) activeHands[h.lane >> 1]++
    }
    if (activeHands[0] > 1 || activeHands[1] > 1 || activeHands[0] + activeHands[1] > 2) {
      maxSimulHandViolations++
    }
  }

  // 5. 机械复读机循环检测（检查是否出现连续 16 颗相同 4 键重复循环）
  const singleLanes = notes.filter(n => (byAt.get(Math.round(n.at * 1000))?.length || 1) === 1).map(n => n.lane)
  let monoLoops = 0
  for (let i = 0; i <= singleLanes.length - 16; i++) {
    const p4 = singleLanes.slice(i, i + 4).join('')
    if (singleLanes.slice(i, i + 16).join('') === p4.repeat(4)) {
      monoLoops++
      i += 15
    }
  }

  const total = notes.length
  const leftPct = Number(((100 * handCounts[0]) / Math.max(1, total)).toFixed(1))
  const symPct = chords ? Number(((100 * symChords) / chords).toFixed(1)) : 100
  const nps = Number((total / meta.shortEndSec).toFixed(2))

  return {
    id, title: meta.title, diff, bpm: Number(meta.bpm.toFixed(1)), sec: Number(meta.shortEndSec.toFixed(1)),
    total, taps, holds, flicks, chords, symChords, diagChords, symPct, nps, leftPct,
    holdsWithCounter, holdTailToFlick, peak, maxStreak, monoLoops,
    violations: {
      sameHandChords,
      holdEndToChord,
      holdEndToSameHand,
      holdEndToSameLane,
      holdSameHandOverlap,
      maxSimulHandViolations,
      nonChordTooClose,
      sameLaneOverlap,
      shortHold,
      twistedSlide,
      sameHandJacks
    }
  }
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('verify_all_charts.mjs')) {
  let failed = 0
  const summary = []
  for (const id of ids) {
    const dir = id === 'aizo' ? 'public/audio/charts' : join('public/audio/songs', id)
    const meta = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
    for (const diff of ['simple', 'hard']) {
      const spec = meta.charts[diff === 'simple' ? 'easy' : 'hard']
      const pack = JSON.parse(readFileSync(join(dir, spec.file), 'utf8'))
      assert.equal(pack.short.length, spec.counts.short, `${id}/${diff} manifest count mismatch`)
      const res = auditChart(id, diff, meta, pack.short)
      const v = res.violations
      // AIZO 允许保留原手写开局/副歌入口楼梯内的 4 处极短滚指，其余全部必须为 0
      const allowedJacks = (id === 'aizo' && diff === 'hard') ? 4 : 0
      const errs = []
      if (res.peak > (diff === 'simple' ? 1 : 2)) errs.push(`peak=${res.peak}`)
      if (v.sameHandChords > 0) errs.push(`sameHandChords=${v.sameHandChords}`)
      if (v.holdEndToChord > 0) errs.push(`holdEndToChord=${v.holdEndToChord}`)
      if (v.holdEndToSameHand > 0) errs.push(`holdEndToSameHand=${v.holdEndToSameHand}`)
      if (v.holdEndToSameLane > 0) errs.push(`holdEndToSameLane=${v.holdEndToSameLane}`)
      if (v.holdSameHandOverlap > 0) errs.push(`holdSameHandOverlap=${v.holdSameHandOverlap}`)
      if (v.maxSimulHandViolations > 0) errs.push(`maxSimulHandViolations=${v.maxSimulHandViolations}`)
      if (v.nonChordTooClose > 0) errs.push(`nonChordTooClose=${v.nonChordTooClose}`)
      if (v.sameLaneOverlap > 0) errs.push(`sameLaneOverlap=${v.sameLaneOverlap}`)
      if (v.shortHold > 0) errs.push(`shortHold=${v.shortHold}`)
      if (v.twistedSlide > 0) errs.push(`twistedSlide=${v.twistedSlide}`)
      if (v.sameHandJacks > allowedJacks) errs.push(`sameHandJacks=${v.sameHandJacks} (max ${allowedJacks})`)
      if (res.maxStreak > (diff === 'simple' ? 3 : LIMITS.maxConsecutiveSameLane)) errs.push(`maxStreak=${res.maxStreak}`)
      if (diff === 'hard' && res.symPct < LIMITS.minSymChordPct) errs.push(`symPct=${res.symPct}% < ${LIMITS.minSymChordPct}%`)
      if (res.leftPct < 42 || res.leftPct > 58) errs.push(`leftPct=${res.leftPct}%`)
      if (diff === 'simple' && res.chords > 0) errs.push(`simple has chords=${res.chords}`)
      if (diff === 'hard' && res.monoLoops > 0) errs.push(`monoLoops=${res.monoLoops}`)

      const status = errs.length ? 'FAIL: ' + errs.join(', ') : 'OK'
      if (errs.length) failed++
      if (diff === 'hard') summary.push(res)
      console.log(
        `${(id + '/' + diff).padEnd(20)} BPM=${String(res.bpm).padStart(5)} tot=${String(res.total).padStart(3)} ` +
        `T=${String(res.taps).padStart(3)} H=${String(res.holds).padStart(2)}(c=${String(res.holdsWithCounter).padStart(2)},tf=${String(res.holdTailToFlick).padStart(2)}) ` +
        `F=${String(res.flicks).padStart(2)} C=${String(res.chords).padStart(3)}(sym=${String(res.symPct).padStart(5)}%) ` +
        `NPS=${res.nps.toFixed(2)} L=${res.leftPct}% | ${status}`
      )
    }
  }
  console.log(`\nALL_CHARTS_AUDIT: ${failed === 0 ? 'PASS (22/22)' : 'FAILED ' + failed + ' charts'}`)
  if (failed > 0) process.exit(1)
}
