import {session} from './mobile-session.mjs'
import assert from 'node:assert/strict'
await session(async page=>{
 const errors=[]
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
 page.on('pageerror',e=>errors.push(e.message))
 for(const [width,height] of [[1280,760],[1440,900],[1024,650],[390,844],[844,390],[412,915],[320,568]]){
  await page.setViewportSize({width,height})
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
  await page.waitForTimeout(600)
  const check=async selector=>page.evaluate(selector=>{
    const el=document.querySelector(selector), r=el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)) &&
       r.x>=0 && r.right<=innerWidth && r.y>=0 && r.bottom<=innerHeight &&
       el.scrollWidth<=el.clientWidth+1
  },selector)
  assert.ok(await check('#play'))
  await page.tap('#play')
  await page.waitForFunction(()=>document.querySelector('.library').getAnimations().length===0 && document.body.classList.contains('browsing'))
  await page.waitForTimeout(280)
  assert.ok(await check('#launch'))
  assert.equal(await page.locator('select').count(),0)
  assert.ok(await page.locator('.song-card').evaluateAll(rows=>rows.length===11 && rows.every(el=>el.scrollWidth<=el.clientWidth+1)))
  await page.tap('[data-diff=hard]')
  await page.tap('[data-song=light-dance]')
  await page.waitForSelector('[data-song=light-dance][aria-pressed=true]')
  await page.waitForTimeout(410)
  assert.ok(await check('#launch'))
  await page.tap('[data-song=aizo]')
  await page.waitForSelector('[data-song=aizo][aria-pressed=true]')
  await page.tap('#shelf-back')
  console.log(width,height,'OK')
 }
 assert.deepEqual(errors,[])
})
