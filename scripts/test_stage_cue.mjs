import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stageCue} from '../stage-cue.js'
const read=p=>JSON.parse(readFileSync(p))
const a=read('public/audio/charts/manifest.json')
for(const [s,on] of [[23.99,false],[24,true],[25,true],[44,false],[74.99,false],[75,true],[94,true],[95,false]]){
 const q=stageCue(a,s,true,true)
 assert.equal(q.hot,on)
 if(!on)assert.equal(q.level,0)
 assert.equal(stageCue(a,s,false,true).level,0)
}
for(const id of read('catalog-ready.json')){
 const m=read('public/audio/songs/'+id+'/manifest.json')
 for(let s=0;s<m.durationSec;s+=.1)assert.equal(stageCue(m,s,true,false).level,0)
}
console.log('STAGE_CUE_OK')
