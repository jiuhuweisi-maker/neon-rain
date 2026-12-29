// Verify the same projected charts as the player, including both hands on slides.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {validateNotes} from '../score.js'
import {grid} from '../beat-grid.js'
import stats from '../song-stats.json' with {type:'json'}
import rules from '../tools/chart_rules.json' with {type:'json'}

const read=path=>JSON.parse(readFileSync(path,'utf8'))
const {minSameHandStepMs,minNonChordGapMs}=rules.hardConstraints
for(const [id,info] of Object.entries(stats)){
  const dir=id==='aizo'?'public/audio/charts/':'public/audio/songs/'+id+'/'
  const meta=read(dir+'manifest.json')
  for(const diff of ['simple','hard']){
    const cfg=meta.charts[diff==='simple'?'easy':'hard']
    const raw=read(dir+cfg.file).short
    const notes=grid({...meta,phaseMs:cfg.shortPhaseMs??meta.phaseMs}).project(raw)
    const max=diff==='simple'?1:2
    const name=id+' '+diff
    for(const list of [raw,notes])assert.ok(validateNotes(list,meta.beatSec)<=max,name)
    assert.equal(cfg.counts.short,notes.length,name)
    let last=-Infinity,previous,chords=0
    const tails=[-Infinity,-Infinity]
    for(const n of notes){
      const t=n.at*meta.beatSec
      const end=t+n.duration*meta.beatSec
      const side=n.lane>>1
      const label=name+' '+t.toFixed(3)
      assert.ok(end+meta.firstBeatSec<=meta.shortEndSec,label)
      assert.ok((t-tails[side])*1000>=minSameHandStepMs-1e-4,label)
      if(t===last){
        assert.equal(n.lane+previous.lane,3,label)
        assert.ok(n.chordId && n.chordId===previous.chordId,label)
        chords++
      }else assert.ok((t-last)*1000>=minNonChordGapMs-1e-4,label)
      if(n.nodes)for(const node of n.nodes){
        assert.ok(node.at>=n.at-1e-6 && node.at<=n.at+n.duration+1e-6,label)
      }
      tails[side]=end
      last=t
      previous=n
    }
    assert.deepEqual(info[diff],[notes.length,notes.filter(n=>n.duration>0).length,
      notes.filter(n=>n.type==='flick').length,chords],name)
  }
  console.log(id,'OK')
}
