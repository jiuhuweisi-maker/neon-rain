import {session,sizes} from './mobile-session.mjs'
import {mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'
mkdirSync('artifacts/stage',{recursive:true})
await session(async p=>{
 const shots=async (name,state)=>{
  await p.evaluate(s=>window.__THREE_GAME_TEST_HOOKS__.setState(s),state)
  const stats=await p.evaluate(async()=>{
   const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve))
   const times=[]
   let prev=await frame()
   for(let i=0;i<7;i++){
    const next=await frame()
    times.push(Math.round(next-prev))
    prev=next
   }
   const {actor,stage,palette,fever,intensity,breath,songSec,lowQuality,score,renderer,character}=window.__THREE_GAME_DIAGNOSTICS__
   return {actor,stage,palette,fever,intensity,breath,songSec,lowQuality,score,renderer,pose:character.state,times,end:window.__THREE_GAME_TEST_HOOKS__.projectedLayout().end}
  })
  console.log(name,JSON.stringify(stats))
  await p.screenshot({path:'artifacts/stage/'+name+'.png',scale:'css'})
  return stats
 }
 const back=()=>p.evaluate(()=>document.querySelector('#btn-pause-home').click())
 const preset=async low=>p.evaluate(low=>{
  const q=document.querySelector('#quality')
  if((q.getAttribute('aria-pressed')==='true')!==low)q.click()
 },low)
 const paletteSet=new Set()
 const ids=['minato-penguin','thanos','rocket','frog','matina']
 for(const [i,id] of ids.entries()){
  const [width,height]=sizes[i%3]
  await p.setViewportSize({width,height})
  await p.click('#play')
  await p.click('[data-actor="'+id+'"]')
  await p.waitForFunction(id=>window.__THREE_GAME_DIAGNOSTICS__.actor===id,id)
  await preset(false)
  if(!i){
   const base=await shots('verse','gate')
   assert.equal(base.fever,0)
   assert.equal(base.stage.shafts,0)
   await back()
  }
  const high=await shots(id+'-high','chorus')
  assert.ok(high.fever>.6 && high.stage.shafts===6 && high.stage.motes===96)
  assert.equal(high.actor,id)
  assert.equal(high.pose,'chorus')
  paletteSet.add(high.palette.join())
  await back()
  await preset(true)
  const low=await shots(id+'-low','chorus')
  assert.ok(low.fever>.6 && low.stage.motes===0)
  assert.equal(low.score,high.score)
  assert.deepEqual(low.end,high.end)
  await back()
  if(i===ids.length-1){
   await preset(false)
   await p.emulateMedia({reducedMotion:'reduce'})
   const safe=await shots('reduced','chorus')
   assert.equal(safe.score,high.score)
   assert.deepEqual(safe.end,high.end)
   assert.equal(safe.stage.shafts+safe.stage.motes+safe.fever+safe.breath+safe.intensity,0)
  }
 }
 assert.equal(paletteSet.size,5)
})
