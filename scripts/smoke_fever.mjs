import { preview } from 'vite'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
const dir='artifacts/shinjuku-11'
mkdirSync(dir,{recursive:true})
const server=await preview({preview:{host:'127.0.0.1',port:5191,open:false}})
let browser
try {
  browser=await chromium.launch({channel:'msedge'})
  const page=await browser.newPage({viewport:{width:1120,height:700},reducedMotion:'no-preference'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.addInitScript(()=>localStorage.setItem('neon_rain_settings_v1',JSON.stringify({lengthMode:'full',difficulty:'hard'})))
  await page.goto(server.resolvedUrls.local[0]+'?inspect=1')
  await page.waitForSelector('#play:enabled',{timeout:10000})
  await page.waitForFunction(()=>!!window.__THREE_GAME_DIAGNOSTICS__,null,{timeout:5000})
  assert.equal(await page.locator('[data-len]').count(),0)
  assert.equal(await page.innerText('.sp-duration'),'SHORT · 1:35')
  assert.equal(await page.evaluate(()=>window.__THREE_GAME_DIAGNOSTICS__.lengthMode),'short')
  const sample=async state=>page.evaluate(async state=>{
    const api=window.__THREE_GAME_TEST_HOOKS__
    await api.setState(state)
    let peak=0
    for(let i=0;i<12;i++){
      await new Promise(requestAnimationFrame)
      peak=Math.max(peak,window.__THREE_GAME_DIAGNOSTICS__.renderer.calls)
    }
    const {fever,section,lengthMode}=window.__THREE_GAME_DIAGNOSTICS__
    return {peak,fever,section,lengthMode,end:api.projectedLayout().end}
  },state)
  const base=await sample('gate')
  const hot=await sample('chorus')
  console.log({base:base.peak,chorus:hot.peak,fever:hot.fever,section:hot.section,errors})
  assert.equal(base.fever,0)
  assert.ok(hot.fever>.5 && hot.peak<=150)
  assert.deepEqual(base.end,hot.end)
  await page.screenshot({path:dir+'/fever.png'})
  await page.emulateMedia({reducedMotion:'reduce'})
  const calm=await sample('chorus')
  assert.equal(calm.fever,0)
  assert.deepEqual(errors,[])
  console.log('SHORT_FEVER_OK')
} finally {await browser?.close();server.httpServer.close()}
