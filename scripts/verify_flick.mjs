import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'msedge'})
try {
  for(const [name,width,height] of [['mobile',390,844],['desktop',1280,760]]) {
    const page=await browser.newPage({viewport:{width,height},hasTouch:name==='mobile'})
    const errors=[]
    page.on('pageerror',e=>errors.push(String(e)))
    await page.goto((process.env.GAME_URL||'http://127.0.0.1:5188/')+'?inspect=1')
    await page.waitForSelector('#play:enabled')
    await page.click('#play')
    await page.click('[data-diff=hard]')
    await page.click('#launch')
    await page.waitForFunction(()=>window.__THREE_GAME_TEST_HOOKS__.getClockElapsedSec()>1)
    await page.evaluate(()=>{
      const api=window.__THREE_GAME_TEST_HOOKS__
      const note=api.getEvents().find(n=>n.type==='flick')
      window.target=api.noteTargetSec(note)
      window.flickLane=note.lane
      // Play the lead-in using two independent pointers, including the opening chord.
      const el=document.querySelector('#lanes')
      const rect=el.getBoundingClientRect()
      const queue=[]
      window.pressLog=[]
      window.expectedBefore=0
      for(const n of api.getEvents()){
        if(n.at>=note.at) break
        expectedBefore++
        const add=(at,kind,lane)=>queue.push({at:api.noteTargetSec({at}),kind,lane,id:10+n.lane})
        add(n.at,'pointerdown',n.lane)
        if(n.type==='slide') add(n.at+n.duration/2,'pointermove',n.nodes.at(-1).lane)
        add(n.at+(n.duration||.09),'pointerup',n.type==='slide'?n.nodes.at(-1).lane:n.lane)
      }
      queue.sort((a,b)=>a.at-b.at)
      function play(){
        while(queue.length && queue[0].at<=api.getClockElapsedSec()){
          const e=queue.shift()
          el.dispatchEvent(new PointerEvent(e.kind,{pointerType:'touch',pointerId:e.id,bubbles:true,
              clientX:rect.left+rect.width*(e.lane+.5)/4,clientY:rect.top+40}))
          if(e.kind==='pointerdown')pressLog.push(api.hitSnapshot().lastHitMs)
        }
        if(queue.length)requestAnimationFrame(play)
      }
      play()
    })
    await page.waitForFunction(()=>window.__THREE_GAME_TEST_HOOKS__.getClockElapsedSec()>target-.48)
    if(process.argv.includes("--capture")) await page.screenshot({path:'artifacts/shinjuku-15/'+name+'-arrow.png'})
    const summary=await page.evaluate(async mobile=>{
      const api=window.__THREE_GAME_TEST_HOOKS__
      const frame=()=>new Promise(requestAnimationFrame)
      const lanes=document.querySelector('#lanes'), rect=lanes.getBoundingClientRect()
      function fire(type,id,lane,dy=0){
        lanes.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'touch',pointerId:id,
          clientX:rect.left+rect.width*(lane+.5)/4,clientY:rect.top+40+dy}))
      }
      while(api.getClockElapsedSec()<target-.08) await frame()
      const before=api.hitSnapshot().perfect
      if(mobile) {
        fire('pointerdown',1,flickLane)
        fire('pointerdown',2,(flickLane+2)%4)
        fire('pointermove',2,(flickLane+2)%4,-21)
        fire('pointercancel',2,(flickLane+2)%4)
      }
      const consumed=api.hitSnapshot().perfect-before
      while(api.getClockElapsedSec()<target-.002) await frame()
      if(mobile){
        fire('pointermove',1,flickLane,-19)
        fire('pointerup',1,flickLane,-24)
      } else {
        dispatchEvent(new KeyboardEvent('keydown',{code:'Space'}))
        dispatchEvent(new KeyboardEvent('keyup',{code:'Space'}))
      }
      const hit=api.hitSnapshot()
      let gap=Infinity, chop=0, peak=0
      for(let i=0;i<75;i++){
        await frame()
        const d=window.__THREE_GAME_DIAGNOSTICS__
        gap=Math.min(gap,api.clearance().gap)
        chop=Math.max(chop,d.chop)
        peak=Math.max(peak,d.jump)
        if(!d.jump&&i>1)break
      }
      return {pressLog,before,expectedBefore:window.expectedBefore,consumed,perfect:hit.perfect-before,ms:hit.lastHitMs,gap,peak,chop}
    },name==='mobile')
    console.log(name,summary,errors)
    assert.deepEqual(errors,[])
    assert.ok(summary.expectedBefore>=2 && summary.before===summary.expectedBefore && summary.consumed===0 && summary.perfect===1 && summary.peak>.5 && summary.chop>.5)
    if(summary.gap<=0) process.exitCode=1
    await page.evaluate(async()=>{
      const api=window.__THREE_GAME_TEST_HOOKS__
      await api.setState('flick-impact')
      api.setPausedForScreenshot(true)
      await new Promise(requestAnimationFrame)
    })
    await page.screenshot({path:'artifacts/shinjuku-15/'+name+'-jump.png'})
    await page.close()
  }
} finally {await browser.close()}
