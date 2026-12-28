import assert from 'node:assert/strict'
import {grid} from '../beat-grid.js'
import {readFileSync} from 'node:fs'
import {validateNotes} from '../score.js'
const read=p=>JSON.parse(readFileSync(p))
const meta={beatSec:.5,firstBeatSec:.1}
const sample=[{at:1,duration:2,nodes:[{at:1},{at:3}]}]
assert.equal(grid(meta).project(sample),sample)
const [slide]=grid({...meta,phaseMs:[[0,0],[2,20],[4,10]]}).project(sample)
assert.ok(Math.abs(slide.at-1.02)<1e-8)
assert.ok(Math.abs(slide.duration-2.01)<1e-8)
assert.equal(slide.nodes[1].at,slide.at+slide.duration)
assert.equal(sample[0].at,1)
for(const phaseMs of [[[0,0],[0,1]],[[1,0],[2,0]],[[0,0],[1,16]],[[0,0],[30,251]]])
  assert.throws(()=>grid({...meta,phaseMs}))
const rules=read('tools/chart_rules.json')
for(const id of read('catalog-ready.json')){
  const dir='public/audio/songs/'+id+'/'
  const m=read(dir+'manifest.json')
  for(const diff of ['simple','hard']){
    const notes=read(dir+diff+'.json').short
    for(const n of notes) assert.ok(rules.quantization[diff+'DivisorsPerBeat'].some(d=>Math.abs(n.at*d-Math.round(n.at*d))<1e-5))
    const projected=grid(m).project(notes)
    assert.ok(validateNotes(projected,m.beatSec)<=(diff==='simple'?1:2))
    const moments=new Map()
    const released=[-Infinity,-Infinity,-Infinity,-Infinity]
    const last=[-Infinity,-Infinity]
    for(const n of projected){
      const hand=n.lane>>1
      const chord=moments.get(n.at)||new Map()
      assert.ok(!chord.has(hand),'same-hand chord '+id)
      chord.set(hand,n)
      moments.set(n.at,chord)
      for(const l of new Set([n.lane,...(n.nodes||[]).map(x=>x.lane)])){
        assert.ok((n.at-released[l])*m.beatSec*1000>=rules.hardConstraints.minSameLaneReleaseGapMs-1e-6,'release '+id)
        released[l]=n.at+n.duration
      }
      assert.ok((n.at-last[hand])*m.beatSec*1000>=rules.hardConstraints.minSameHandStepMs-1e-6)
      last[hand]=n.at
    }
    let previous=new Map(),older=new Map()
    for(const current of moments.values()){
      for(const [hand,n] of current){
        const prev=previous.get(hand)
        if(prev?.lane!==n.lane)continue
        assert.notEqual(older.get(hand)?.lane,n.lane,'three consecutive attacks including chords '+id)
        assert.ok(prev.strong && n.strong && previous.size===1 && current.size===1,'non-drum jack '+id)
      }
      older=previous
      previous=current
    }
    console.log(id,diff,notes.length)
  }
}
console.log('GRID_OK')
