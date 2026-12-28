import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {session} from './mobile-session.mjs'

await session(async p=>{
 const ids=['aizo',...JSON.parse(readFileSync('catalog-ready.json'))]
 for(const id of ids){
  if(id!=='aizo'){
   await p.selectOption('#catalog',id)
   await p.waitForSelector('#restore-song')
  }
  const result=await p.evaluate(async()=>{
   const api=window.__THREE_GAME_TEST_HOOKS__
   const el=document.querySelector('#lanes')
   const start=()=>api.startInputTest('hard')
   let step=await start()
   const notes=api.getEvents()
   const ms=(api.noteTargetSec({at:1})-api.noteTargetSec({at:0}))*1000
   const r=el.getBoundingClientRect(),w=r.width/4
   const send=(type,id,lane,dx=0,dy=0)=>el.dispatchEvent(new PointerEvent('pointer'+type,{pointerType:'touch',pointerId:id,clientX:r.x+w*(lane+.5)+dx,clientY:r.bottom-16-dy,bubbles:true,cancelable:true}))
   const settle=at=>{step(at*ms-50);step(at*ms);step(at*ms)}
   const t=notes.find(n=>n.type==='tap')
   settle(t.at)
   let base=api.hitSnapshot()
   send('down',5,t.lane)
   send('up',5,t.lane)
   const tap=api.hitSnapshot().perfect-base.perfect
   step=await start()
   const f=notes.find(n=>n.type==='flick')
   settle(f.at);base=api.hitSnapshot()
   const edge=(f.lane===3?-1:1)
   send('down',7,f.lane,edge*(w/2-6))
   send('move',7,f.lane,edge*(w/2+8),5)
   send('move',7,f.lane,edge*(w/2+18),52)
   send('up',7,f.lane,edge*(w/2+21),65)
   const snap=api.hitSnapshot()
   api.finishInputTest()
   return {tap,flick:snap.perfect-base.perfect,extra:snap.extraBad-base.extraBad,pointers:api.mobileSnapshot().pointers}
  })
  console.log(id,result)
  assert.deepEqual(result,{tap:1,flick:1,extra:0,pointers:0})
  await p.click('#home')
  if(id!=='aizo')await p.click('#restore-song')
 }
})
console.log('CATALOG_INPUT_OK')
