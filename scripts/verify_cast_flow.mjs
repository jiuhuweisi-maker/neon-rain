import {chromium} from 'playwright'
import {preview} from 'vite'
import assert from 'node:assert/strict'
const server=await preview({preview:{port:5194,host:'127.0.0.1',strictPort:true}})
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']})
 const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:.25,hasTouch:true})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.setDefaultTimeout(90000)
 const url='http://127.0.0.1:5194/'
 await page.goto(url+'?inspect=1')
 await page.waitForSelector('#play:enabled')
 await page.click('#play')
 await page.click('[data-actor=thanos]')
 await page.waitForFunction(()=>window.__THREE_GAME_DIAGNOSTICS__?.actor==='thanos')
 const wait=async state=>{
  await page.waitForFunction(s=>window.__THREE_GAME_DIAGNOSTICS__.character.state===s,state)
  console.log(state)
 }
 await wait('select')
 await page.evaluate(async()=>{
  const api=window.__THREE_GAME_TEST_HOOKS__
  window.step=await api.startInputTest('simple')
  window.ms=(api.noteTargetSec({at:1})-api.noteTargetSec({at:0}))*1000
 })
 await wait('intro')
 await page.evaluate(()=>window.step(2*window.ms))
 await wait('idle')
 await page.evaluate(()=>{
  const [n]=window.__THREE_GAME_TEST_HOOKS__.getEvents()
  window.step(n.at*window.ms)
  for(const type of ['keydown','keyup'])window.dispatchEvent(new KeyboardEvent(type,{code:'Key'+'DFJK'[n.lane]}))
 })
 await page.waitForFunction(()=>window.__THREE_GAME_DIAGNOSTICS__.character.action==='tap')
 await page.evaluate(()=>window.step((window.__THREE_GAME_TEST_HOOKS__.getEvents()[1].at+1)*window.ms))
 await wait('miss')
 await page.evaluate(()=>window.__THREE_GAME_TEST_HOOKS__.setState('chorus'))
 await wait('chorus')
 await page.evaluate(()=>window.__THREE_GAME_TEST_HOOKS__.finishInputTest())
 await wait('result')
 await page.goto(url+'?classic=1')
 await page.waitForSelector('#play:enabled')
 assert.equal(await page.locator('#actor').count(),0)
 assert.deepEqual(errors,[])
 console.log('FLOW_CLASSIC_OK')
}finally{await browser?.close();await server.close()}
