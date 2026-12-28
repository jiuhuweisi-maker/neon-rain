import {session} from './mobile-session.mjs'
import assert from 'node:assert/strict'
await session(async p=>{
 await p.tap('#play')
    await p.tap('#launch')
 const read=()=>p.evaluate(()=>{
  const {songSec,beat,section,fever,stage,sync}=window.__THREE_GAME_DIAGNOSTICS__
  return {songSec,beat,section,fever,stage,sync}
 })
 for(const target of [6,25,45]){
  await p.waitForFunction(t=>window.__THREE_GAME_DIAGNOSTICS__.songSec>=t,target)
  const d=await read()
  console.log(d)
  assert.ok(d.sync && d.songSec<target+15)
  assert.equal(d.stage.shafts,target===25?6:0)
  assert.equal(d.fever>0,target===25)
 }
})
