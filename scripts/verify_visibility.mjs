import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
const out = 'artifacts/shinjuku-09/motion'
mkdirSync(out,{recursive:true})
const browser=await chromium.launch({channel:'msedge'})
const report={}
try {
  for(const [tier,width,height] of [['desktop',1280,760],['mobile',390,844]]) {
    const p=await browser.newPage({viewport:{width,height},hasTouch:tier==='mobile'})
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    await p.goto((process.env.GAME_URL||'http://127.0.0.1:5188/')+'?inspect=1')
    await p.waitForSelector('#play:enabled',{timeout:15000})
    await p.waitForTimeout(400)
    const sample=()=>p.evaluate(()=>window.__THREE_GAME_TEST_HOOKS__.clearance())
    assert.equal((await sample()).action,'idle')
    await p.click('#play')
    await p.click('#launch')
    await p.waitForFunction(()=>window.__THREE_GAME_TEST_HOOKS__.getClockElapsedSec() >= 3.15,null,{timeout:10000})
    const frames=[]
    for(let i=0;i<7;i++){
      frames.push(await sample())
      await p.screenshot({path:out+'/'+tier+'-'+i+'.jpg'})
      await p.waitForTimeout(90)
    }
    assert.ok(frames.every(f=>f.action==='waddle'))
    assert.ok(new Set(frames.map(f=>f.time)).size>3)
    const gaps=await p.evaluate(async()=>{
      const hooks=window.__THREE_GAME_TEST_HOOKS__,gaps={}
      for(const state of ['active-play','hard-burst','chorus','impact','flick-impact']){
        await hooks.setState(state)
        const samples=[]
        let first=window.firstLayout

        for(let i=0;i<14;i++) {
          await new Promise(requestAnimationFrame)
          const layout=JSON.stringify(hooks.projectedLayout())
          if (!first) first=window.firstLayout=layout
          if (layout!==first) throw Error('Unstable lane projection in '+state)
          samples.push(hooks.clearance().gap)
        }
        gaps[state]=Math.min(...samples)
      }
      return gaps
    })
    report[tier]={frames,gaps,errors}
    console.log(tier,gaps)
    await p.close()
  }
  writeFileSync(out+'/results.json',JSON.stringify(report,null,2))
  for(const r of Object.values(report)) {
    assert.deepEqual(r.errors,[])
    assert.ok([...r.frames.map(f=>f.gap),...Object.values(r.gaps)].every(v=>Number.isFinite(v)&&v>0))
  }
}finally{await browser.close()}
