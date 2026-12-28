import {session} from './mobile-session.mjs'
import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
mkdirSync('artifacts/stage',{recursive:true})
await session(async p=>{
 await p.setViewportSize({width:1024,height:650})
 const read=()=>p.evaluate(async()=>{
   for(let i=0;i<6;i++)await new Promise(r=>requestAnimationFrame(r))
   const {fever,breath,intensity,stage,score,reduceShake,reduceFlash,lowQuality}=window.__THREE_GAME_DIAGNOSTICS__
   return {fever,breath,intensity,stage,score,reduceShake,reduceFlash,lowQuality}
 })
 for(const q of ['low','high']){
   const d=await read()
   assert.equal(d.stage.contact,q==='high')
   await p.screenshot({path:'artifacts/stage/wet-'+q+'.png'})
   if(q==='low'){await p.click('#tune-home');await p.click('#quality');await p.click('#t-done')}
 }
 for(const shake of [false,true]){
   await p.click('#tune-home')
   await p.click('[data-comfort=reduceFlash]')
   if(shake)await p.click('[data-comfort=reduceShake]')
   await p.click('#t-done')
   await p.evaluate(()=>window.__THREE_GAME_TEST_HOOKS__.setState('chorus'))
   const d=await read()
   console.log(d)
   assert.equal(d.reduceShake,shake)
   assert.equal(d.reduceFlash,!shake)
   assert.equal(d.breath,0)
   assert.equal(d.stage.motes,0)
   assert.equal(d.stage.shafts,shake?6:0)
   if(!shake)assert.equal(d.intensity+d.fever,0)
   await p.evaluate(()=>document.querySelector('#btn-pause-home').click())
 }
})
