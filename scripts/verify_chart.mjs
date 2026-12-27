import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { approachTimeMs, validateNotes } from '../score.js'
import { PerspectiveCamera, Vector3 } from 'three'
import { noteZ, spawnDepth } from '../approach.js'
const read = name => JSON.parse(readFileSync('public/audio/charts/' + name + '.json', 'utf8'))
const charts = {meta: read('manifest'), charts: {simple:read('easy'), hard:read('hard')}}
const { bpm, beatSec, firstBeatSec } = charts.meta
console.log('=== 谱面硬性断言核验 (shinjuku-10) ===')
console.log(`修正后真实 BPM: ${bpm} (beatSec=${beatSec}s, firstBeatSec=${firstBeatSec}s)`)
assert.ok(bpm >= 170 && bpm <= 220, `BPM 应在真实主拍区间 [170, 220]，实测 ${bpm}`)

// 打印 BanG Dream! 式流速 -> approachTime (ms) 对照表
assert.equal(bpm, 197.4)
assert.equal(beatSec, 60 / bpm)
assert.equal(charts.meta.maxSimultaneousNotes, 2)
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
      if(!list.some(n=>n.source==='manual')) for (const type of ['flick','hold','slide']) assert.ok(list.some(n=>n.type===type))
      for (let i=1;i<list.length;i++) {
        const gap=(list[i].at-list[i-1].at)*beatSec
        assert.ok(!gap || gap>=.113-1e-8)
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
      if (tSec < 5.0) introNotes++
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
    console.log(
      `\n[${diff}/${len}] total=${list.length} | maxSimultaneousNotes=${maxSimul} | sameLaneOverlaps=${sameLaneOverlaps} | ` +
      `invalidDurations=${invalidDurations} | introNotes=${introNotes} | cleaned=${JSON.stringify(cl)}`
    )
    assert.ok(maxSimul <= 2, `${diff}/${len} 出现超过双押的并发: ${maxSimul}`)
    assert.equal(sameLaneOverlaps, 0, `${diff}/${len} 出现同轨重叠: ${sameLaneOverlaps}`)
    assert.equal(invalidDurations, 0, `${diff}/${len} 出现非法/负时长音符: ${invalidDurations}`)
    assert.equal(introNotes, 0, `${diff}/${len} 前奏 00:00-00:05 应为 0 音符`)
  }
}

console.log(`\nCHART_ASSERT_OK: maxSimultaneousNotes=${globalMaxSimul} (<= 2), zero same-lane overlaps, zero negative durations!`)
