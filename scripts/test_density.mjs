import assert from 'node:assert/strict'
import { densityTarget, densityReport } from '../density.js'
import { arrange } from '../chart-engine.js'
for (const [sec,min,max] of [[75,525,675],[90,700,810],[95,700,855],[100,700,900],[110,770,990]]) {
  const slow = densityTarget(sec,90), fast = densityTarget(sec,175,sec*2)
  assert.equal(slow.min,min)
  assert.equal(slow.max,max)
  assert.equal(slow.preferred,min)
  assert.equal(fast.preferred,sec<90?min:max)
  if(sec>=90 && sec<=100) assert.equal(fast.preferredMin,800)
  assert.equal(densityReport(slow,min-1).shortfall,1)
  assert.equal(densityReport(slow,max+1).excess,1)
  const meta={durationSec:sec,firstBeatSec:0,beatSec:.5,sections:[],energy1Hz:Array(sec).fill(1)}
  for(const subdivision of [1,4]){
    const flux=new Float32Array(sec*200)
    for(let i=0;i<flux.length;i+=100/subdivision) flux[i]=1
    const {short,report:{density:d}}=arrange(meta,flux,'hard')
    assert.equal(d.nps,short.length/sec)
    assert.equal(d.inRange,subdivision===4)
    console.log(sec,subdivision,d.count,d.nps.toFixed(2),d.shortfall,d.excess)
  }
}

for(const bpm of [160,180,210]) {
  const beatSec=60/bpm, seconds=95
  const meta={durationSec:seconds,firstBeatSec:0,beatSec,sections:[],energy1Hz:Array(seconds).fill(1)}
  const flux=new Float32Array(seconds*200), features=new Map()
  for(let at=0;at*beatSec<seconds;at+=.25){
    flux[Math.round(at*beatSec*200)]=1
    if(Number.isInteger(at)) features.set(at,{drum:1})
  }
  const {report:{density:d}}=arrange(meta,flux,'hard',features)
  console.log('fast',bpm,d.count,d.nps.toFixed(2),d.preferredShortfall,d.excess)
  assert.ok(d.inRange && d.preferredShortfall===0)
}
console.log('DENSITY_OK')
