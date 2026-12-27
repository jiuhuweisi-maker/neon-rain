import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({channel:'msedge'})
try {
  const page = await browser.newPage({hasTouch:true, viewport:{width:960,height:680}})
  const errors = []
  page.on('pageerror', e=>errors.push(e.message))
  await page.goto((process.env.GAME_URL || 'http://127.0.0.1:5188/')+'?inspect=1')
  await page.waitForSelector('#play:enabled')
  const results = await page.evaluate(async()=>{
    const api=window.__THREE_GAME_TEST_HOOKS__
    await api.startRealSyncTest()
    const rows=[], lanes=document.querySelector('#lanes')
    const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
    const frame=()=>new Promise(requestAnimationFrame)
    // Deliberately defer dispatch of two events; their creation time stays intact.
    for(const [i,n] of api.getEvents().slice(0,4).entries()){
      const touch=i%2===1, target=api.noteTargetSec(n)
      const rect=lanes.getBoundingClientRect()
      const event=down=>touch
        ? new PointerEvent(down?'pointerdown':'pointerup',{pointerType:'touch',pointerId:3,bubbles:true,
            clientX:rect.left+rect.width*(n.lane+.5)/4,clientY:rect.top+20})
        : new KeyboardEvent(down?'keydown':'keyup',{code:'Key'+n.key,bubbles:true})
      const send=e=>(touch?lanes:window).dispatchEvent(e)
      await delay(Math.max(0,(target-api.getClockElapsedSec())*1000-16))
      while(api.getClockElapsedSec()<target) await delay(1)
      const press=event(true)
      const offset=(api.getClockElapsedSec()-target)*1000
      if(i>=2) await delay(38)
      const sent=performance.now()
      send(press)
      const {lastHitMs,judged}=api.hitSnapshot()
      const pressed=lanes.children[n.lane].classList.contains('pressed')
      await frame()
      const first=window.__THREE_GAME_DIAGNOSTICS__.slashT
      send(event(false))
      while(window.__THREE_GAME_DIAGNOSTICS__.slashT<.2 && performance.now()-sent<150) await frame()
      rows.push({input:touch?'touch':'key',queued:Math.round(sent-press.timeStamp),
        error:Math.round(lastHitMs-offset),first:+first.toFixed(3),swingMs:Math.round(performance.now()-sent),judged,pressed})
    }
    return rows
  })
  console.table(results)
  assert.deepEqual(errors,[])
  assert.ok(results.every((r,i)=>r.pressed && r.judged===i+1))
  assert.ok(results.every(r=>Math.abs(r.error)<=10 && r.first>=.045))
} finally { await browser.close() }
