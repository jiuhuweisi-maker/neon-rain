import {session} from './mobile-session.mjs'
import assert from 'node:assert/strict'
await session(async p=>{
 const c=await p.context().newCDPSession(p)
 await p.evaluate(()=>{
  window.vis=[]
  document.addEventListener('visibilitychange',()=>vis.push([document.visibilityState,document.body.dataset.mode]))
  window.fingers=[]
  document.querySelector('#lanes').addEventListener('pointerdown',e=>fingers.push([e.pointerId,e.isTrusted]))
 })
 await p.tap('#play')
    await p.tap('#launch')
 await p.waitForFunction(()=>window.__THREE_GAME_TEST_HOOKS__.getClockElapsedSec()>.1)
 const state=()=>p.evaluate(()=>{
  const api=window.__THREE_GAME_TEST_HOOKS__,d=window.__THREE_GAME_DIAGNOSTICS__
  return {...api.mobileSnapshot(),elapsed:api.getClockElapsedSec(),mode:document.body.dataset.mode,vis,fingers,dpr:d.renderer.dpr}
 })
 const playing=await state()
 console.log('playing',playing)
 assert.equal(playing.audio,'running')
 assert.ok(playing.dpr<=1)
 const r=await p.locator('#lanes').boundingBox()
 const send=(type,touchPoints)=>c.send('Input.dispatchTouchEvent',{type,touchPoints})
 await send('touchStart',[1,3].map(id=>({id,x:r.x+r.width*(id+.5)/4,y:r.y+26})))
 const down=await state()
 console.log('down',down)
 assert.equal(down.pointers,2)
 assert.ok(down.fingers.every(([,trusted])=>trusted))
 assert.equal(new Set(down.fingers.map(([id])=>id)).size,2)
 await send('touchEnd',[])
 assert.equal((await state()).pointers,0)
 if(process.env.SIMULATE_VISIBILITY){
  console.log('Synthetic visibilitychange, real audio')
  await p.evaluate(()=>{
   Object.defineProperty(document,'hidden',{configurable:true,value:true})
   Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'})
   document.dispatchEvent(new Event('visibilitychange'))
   delete document.hidden
   delete document.visibilityState
   document.dispatchEvent(new Event('visibilitychange'))
  })
 }else{
 await c.send('Emulation.setFocusEmulationEnabled',{enabled:false})
 await c.send('Page.setWebLifecycleState',{state:'frozen'})
 await new Promise(r=>setTimeout(r,1000))
 await c.send('Page.setWebLifecycleState',{state:'active'})
 }
 const paused=await state()
 console.log('background',paused)
 assert.equal(paused.mode,'paused')
 assert.equal(paused.pointers,0)
 assert.ok(paused.vis.some(([v])=>v==='hidden'))
 await p.evaluate(()=>{
   document.querySelector('#btn-resume').click()
   if(document.body.dataset.mode!=='countdown')throw Error('No countdown')
   window.dispatchEvent(new Event('pagehide'))
 })
 const interrupted=await state()
 console.log('interrupted',interrupted)
 assert.equal(interrupted.mode,'paused')
 assert.equal(interrupted.elapsed,paused.elapsed)
 await p.tap('#btn-resume')
 await p.waitForFunction(t=>document.body.dataset.mode==='fight'&&window.__THREE_GAME_TEST_HOOKS__.getClockElapsedSec()>t,paused.elapsed)
 console.log('resumed',await state())
})
