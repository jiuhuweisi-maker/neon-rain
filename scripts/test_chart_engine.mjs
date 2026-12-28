import assert from 'node:assert/strict'
import { analyze, arrange } from '../chart-engine.js'
import { validateNotes } from '../score.js'
import rules from '../tools/chart_rules.json' with { type:'json' }

const rate = 22050
assert.throws(()=>analyze(new Float32Array(rate*12),rate))
for (const bpm of [90,120,150,180]) {
  const pcm = new Float32Array(rate*30)
  for (let t=.125; t<30; t+=60/bpm) pcm[Math.round(t*rate)]=1
  const {meta,charts} = analyze(pcm,rate)
  assert.ok(Math.abs(meta.bpm-bpm)<2, String(meta.bpm))
  for (const [diff,{short}] of Object.entries(charts)) {
    assert.ok(short.length>10)
    assert.ok(validateNotes(short,meta.beatSec) <= (diff==='hard'?2:1))
    const end = [-1,-1,-1,-1]
    let previous = 0
    for (const n of short) {
      const t = meta.firstBeatSec + n.at*meta.beatSec
      const tail = t+n.duration*meta.beatSec
      assert.ok(t>=5 && tail<=29.7)
      assert.ok(t===previous || t-previous>=rules.hardConstraints.minNonChordGapMs/1000-1e-6)
      previous=t
      for (const lane of new Set([n.lane,...(n.nodes||[]).map(p=>p.lane)])) {
        assert.ok(t-end[lane]>=rules.hardConstraints.minSameLaneReleaseGapMs/1000-1e-6)
        end[lane]=tail
      }
    }
    console.log(bpm,meta.bpm,diff,short.length)
  }
}

const meta = {durationSec:40,beatSec:.5,firstBeatSec:0,energy1Hz:Array(40).fill(1),
  sections:[{id:'verse',startSec:0},{id:'chorus',startSec:16}]}
for (const [profile,divisor] of [['steady',1],['triplet',3],['burst',4],['drums',2],['contour',2]]) {
  const flux = new Float32Array(8000)
  const features = new Map()
  for (let i=0;i<80*divisor;i++) {
    const at=Math.floor(i/divisor)+(i%divisor)/divisor
    flux[Math.round(at*100)]=1
    if (profile==='drums') features.set(at,{drum:i%8<3?1:0})
    if (profile==='contour') features.set(at,{pitch:60+Math.abs(i%8-4)})
  }
  const {short,load,patterns,report}=arrange(meta,flux,'hard',features)
  console.log(profile,load,patterns,report.avgNpsRange.value.toFixed(2))
  assert.ok(validateNotes(short,.5)<=2)
  assert.ok(load[0]/short.length>=.4 && load[0]/short.length<=.6)
  const trill=short.filter(n=>n.at>=30 && n.at<32)
  assert.equal(trill.length,8)
  for(let i=1;i<trill.length;i++) assert.notEqual(trill[i].lane>>1,trill[i-1].lane>>1)
  if (profile==='burst') assert.ok(report.avgNpsRange.inRange)
  if (profile==='triplet') assert.ok(short.some(n=>Math.abs(n.at%1-1/3)<.001))
  if (profile==='drums') assert.ok(patterns.double>0)
  if (profile==='contour') assert.ok(patterns.turn>0 && patterns.stairs>0)
  if (profile==='steady') {
    const pairs=short.filter(n=>n.chordId).map(n=>n.lane).join('')
    for(const chord of ['03','12','02','13']) assert.ok(pairs.includes(chord))
  }
}

// Deterministic stress pass across tempos with sparse, irregular transients.
let seed=731
const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
for(let i=0;i<90;i++) {
  const bpm=70+random()*150
  const input={...meta,beatSec:60/bpm,firstBeatSec:random()*.2}
  const flux=Float32Array.from({length:8000},()=>random()>.96?random():0)
  const hard=arrange(input,flux,'hard')
  assert.ok(validateNotes(hard.short,input.beatSec)<=2)
}
console.log('CHART_ENGINE_OK')
