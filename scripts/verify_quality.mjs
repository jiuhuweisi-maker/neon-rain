import {session,sizes} from './mobile-session.mjs'
import assert from 'node:assert/strict'
await session(async p=>{
 for(const [width,height] of sizes){
  await p.setViewportSize({width,height})
  for(const low of [true,false,true]){
   const info=await p.evaluate(async low=>{
    const btn=document.querySelector('#quality')
    if((btn.getAttribute('aria-pressed')==='true')!==low)btn.click()
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())))
    const d=window.__THREE_GAME_DIAGNOSTICS__
    return {dpr:devicePixelRatio,render:d.renderer.dpr,low:d.lowQuality}
   },low)
   console.log(width,info)
   assert.equal(info.low,low)
   assert.ok(info.dpr>=2)
   assert.ok(info.render<=(low?1:1.35))
   assert.ok(width*height*info.render**2<=(low?480000:900000)+1)
  }
 }
})
