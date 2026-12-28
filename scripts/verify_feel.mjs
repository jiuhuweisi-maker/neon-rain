import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {hitTiming} from '../hit-timing.js'

assert.deepEqual(hitTiming([]),{fast:0,late:0,exact:0,count:0,mean:null})
assert.deepEqual(hitTiming([{success:true,headMs:-30},{success:true,headMs:10},
  {success:true,headMs:0},{success:false,headMs:50},{success:false}]),
  {fast:1,late:1,exact:1,count:3,mean:-6.7})
const browser=await chromium.launch(process.env.CHROMIUM_PATH?
  {executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader']}:{channel:'msedge'})
try {
  for(const mobile of [false,true]){
    const page=await browser.newPage({hasTouch:mobile,viewport:mobile?{width:360,height:780}:{width:1280,height:720}})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    const press=s=>mobile?page.tap(s):page.click(s)
    await page.goto((process.env.GAME_URL||'http://127.0.0.1:5188/')+'?inspect=1')
    await page.waitForSelector('#play:enabled',{timeout:60000})
    await press('#tune-home')
    await page.getByRole('dialog',{name:'游戏设置'}).waitFor()
    const flash=page.getByRole('button',{name:'减弱强闪'})
    const motion=page.getByRole('button',{name:'减弱震动'})
    if(mobile) {await flash.tap();await motion.tap()}
    else {await flash.press('Space');await motion.press('Enter')}
    assert.equal(await flash.getAttribute('aria-pressed'),'true')
    assert.equal(await motion.getAttribute('aria-pressed'),'true')
    await page.fill('#t-offsetMs','42')
    assert.equal(await page.getAttribute('#t-offsetMs','aria-valuetext'),'+42 ms')
    assert.ok(await page.locator('#tuning').evaluate(el=>el.scrollWidth<=el.clientWidth))
    await press('#t-done')
    await press('#play')
    await press('#launch')
    await page.waitForFunction(()=>window.__THREE_GAME_TEST_HOOKS__.getClockElapsedSec()>.5)
    await press('#pause-btn')
    await press('#tune-pause')
    assert.equal(await flash.getAttribute('aria-pressed'),'true')
    await page.fill('#t-offsetMs','-35')
    await page.waitForFunction(()=>window.__THREE_GAME_DIAGNOSTICS__.sync.offsetMs===-35)
    await press('#t-done')
    const restart=await page.evaluate(()=>{
      const a=window.__THREE_GAME_TEST_HOOKS__
      const before=a.getClockElapsedSec()
      window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyR'}))
      return [before,a.getClockElapsedSec(),document.body.dataset.mode,a.hitSnapshot().judged]
    })
    assert.ok(restart[0]>.4 && restart[1]<.1 && restart[2]==='fight' && restart[3]===0)
    const result=await page.evaluate(async mobile=>{
      const api=window.__THREE_GAME_TEST_HOOKS__
      const advance=await api.startInputTest('simple')
      const lanes=document.querySelector('#lanes'),rect=lanes.getBoundingClientRect()
      const grades=[]
      for(const [i,n] of api.getEvents().slice(0,5).entries()){
        const target=(api.noteTargetSec(n)-api.noteTargetSec({at:0}))*1000
        advance(target+[-20,80,120,-170,200][i])
        if(i===4) advance(target+216)
        else for(const down of [true,false]){
          if(mobile) lanes.dispatchEvent(new PointerEvent(down?'pointerdown':'pointerup',
            {pointerType:'touch',pointerId:1,bubbles:true,clientX:rect.left+rect.width*(n.lane+.5)/4,clientY:rect.top+10}))
          else window.dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code:'Key'+n.key}))
        }
        grades.push(lanes.children[n.lane].dataset.grade)
      }
      const hidden=getComputedStyle(lanes.querySelector('.lfx')).visibility
      api.finishInputTest()
      return {grades,hidden,summary:document.querySelector('dialog p').innerText}
    },mobile)
    console.log({mobile,restart,result})
    assert.deepEqual(result.grades,['PERFECT','GREAT','GOOD','BAD','MISS'])
    assert.equal(result.hidden,'hidden')
    assert.match(result.summary,/FAST 1\s+正中 0\s+LATE 2/)
    assert.match(result.summary,/平均偏移 \+\d+\.\d ms/)
    await press('#home')
    await press('#tune-home')
    await press('#t-reset')
    assert.equal(await flash.getAttribute('aria-pressed'),'false')
    assert.equal(await motion.getAttribute('aria-pressed'),'false')
    await page.emulateMedia({reducedMotion:'reduce'})
    await page.waitForFunction(()=>document.querySelector('[data-comfort]').disabled)
    assert.equal(await flash.getAttribute('aria-pressed'),'true')
    assert.ok(await motion.isDisabled())
    assert.deepEqual(errors,[])
    await page.close()
  }
  console.log('FEEL_OK')
}finally{await browser.close()}
