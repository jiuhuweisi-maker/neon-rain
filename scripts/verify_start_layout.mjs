import {session} from './mobile-session.mjs'
import assert from 'node:assert/strict'
await session(async page=>{
 for(const [width,height] of [[1280,760],[1440,900],[1024,650],[390,844],[844,390],[412,915]]){
  await page.setViewportSize({width,height})
  const layout=await page.evaluate(()=>{
   const play=document.querySelector('#play')
   const r=play.getBoundingClientRect(),s=document.querySelector('#song-panel').getBoundingClientRect()
   return {
    clickable:play.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),
    inside:r.x>=0&&r.right<=innerWidth&&r.y>=0&&r.bottom<=innerHeight,
    separate:r.bottom<=s.y||r.y>=s.bottom||r.right<=s.x||r.x>=s.right
   }
  })
  console.log(width,layout)
  assert.deepEqual(layout,{clickable:true,inside:true,separate:true})
 }
})
