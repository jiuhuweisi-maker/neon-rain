import assert from 'node:assert/strict'
import {catalog,openSong} from '../song-catalog.js'
import {getBestRecord,saveBestRecord} from '../score.js'
const storage = new Map()
globalThis.localStorage = {getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}
const legacy = '{"simple_short":{"score":789}}'
storage.set('neon_rain_best_v2',legacy)
assert.equal(catalog.length,11)
assert.equal(new Set(catalog.map(e=>e.id)).size,11)
for(const e of catalog.filter(e=>!e.directory)) await assert.rejects(openSong(e),/未就绪/)
const ids = [...catalog.slice(1).map(e=>'song_'+e.id),'abc123']
for (const [i,id] of ids.entries()) {
  for (const diff of ['simple','hard']) {
    const score = (diff==='simple'?100:200)+i
    saveBestRecord(diff,'short',{score},id)
    saveBestRecord(diff,'short',{score:1},id)
    assert.equal(getBestRecord(diff,'short',id).score,score)
  }
}
assert.equal(storage.get('neon_rain_best_v2'),legacy)
assert.equal(getBestRecord('simple','short').score,789)
assert.equal(Object.keys(JSON.parse(storage.get('neon_rain_catalog_v1'))).length,20)
console.log('CATALOG_OK')
