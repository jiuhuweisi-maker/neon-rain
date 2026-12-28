import {session,sizes} from './mobile-session.mjs'
import assert from 'node:assert/strict'
await session(async p=>{
 const results=[]
 for(const [width,height] of sizes){
  await p.setViewportSize({width,height})
  const row=await p.evaluate(async()=>{
   const api=window.__THREE_GAME_TEST_HOOKS__
   const el=document.querySelector('#lanes')
   const start=()=>api.startInputTest('hard')
   let step=await start()
   const notes=api.getEvents()
   const ms=(api.noteTargetSec({at:1})-api.noteTargetSec({at:0}))*1000
   const r=el.getBoundingClientRect(),w=r.width/4
   const send=(type,id,lane,dx=0,dy=0)=>el.dispatchEvent(new PointerEvent('pointer'+type,{pointerType:'touch',pointerId:id,clientX:r.x+w*(lane+.5)+dx,clientY:r.bottom-16-dy,bubbles:true,cancelable:true}))
   const settle=at=>{step(at*ms-50);step(at*ms);step(at*ms)}
   const [a,b]=notes.filter(n=>n.type==='tap'&&notes.some(m=>m.at===n.at&&m.lane!==n.lane&&m.type==='tap'))
   if(a.at!==b.at)throw Error('missing pair')
   settle(a.at)
   let base=api.hitSnapshot()
   send('down',11,a.lane);send('down',27,b.lane)
   const pair=api.hitSnapshot().perfect-base.perfect, pointers=api.mobileSnapshot().pointers
   send('up',11,a.lane);send('cancel',27,b.lane)
   const clear=api.mobileSnapshot().pointers
   step=await start()
   const h=notes.find(n=>n.type==='hold'&&notes.some(m=>m.at>n.at&&m.at<n.at+n.duration&&m.type==='tap'))
   const other=notes.find(m=>m.at>h.at&&m.at<h.at+h.duration&&m.type==='tap')
   settle(h.at);base=api.hitSnapshot()
   send('down',21,h.lane)
   step(other.at*ms);send('down',22,other.lane);send('up',22,other.lane)
   const held=api.mobileSnapshot().held[h.lane]
   step((h.at+h.duration)*ms+1);send('up',21,h.lane)
   const hold=api.hitSnapshot().perfect-base.perfect
   step=await start()
   const f=notes.find(n=>n.type==='flick')
   settle(f.at);base=api.hitSnapshot()
   const edge=(f.lane===3?-1:1)
   send('down',7,f.lane,edge*(w/2-6))
   send('move',7,f.lane,edge*(w/2+8),5)
   send('move',7,f.lane,edge*(w/2+18),52)
   send('up',7,f.lane,edge*(w/2+21),65)
   const snap=api.hitSnapshot()
   return {pair,pointers,clear,held,hold,flick:snap.perfect-base.perfect,extra:snap.extraBad-base.extraBad,remaining:api.mobileSnapshot().pointers}
  })
  console.log(width,row)
  results.push(row)
 }
 for(const r of results)assert.deepEqual(r,{pair:2,pointers:2,clear:0,held:true,hold:2,flick:1,extra:0,remaining:0})
})
