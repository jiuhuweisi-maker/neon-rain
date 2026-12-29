import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import { clicks } from './test_clicks.mjs'

const browser=await chromium.launch(process.env.CHROMIUM_PATH ?
  {executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader']} : {channel:'msedge'})
try {
  const page=await browser.newPage({viewport:{width:390,height:844}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(process.env.GAME_URL||'http://127.0.0.1:5188/')
  await page.waitForSelector('#play:enabled',{timeout:60000})
  await page.click('#play')
  await page.click('#tune-home')
  const chooser=page.waitForEvent('filechooser')
  await page.click('#upload-song')
  await (await chooser).setFiles({name:'pulse.wav',mimeType:'audio/wav',buffer:clicks()})
  await page.waitForFunction(()=>document.querySelector('#now-song').textContent==='pulse.wav')
  assert.match(await page.innerText('#local-info'),/120.0 BPM/)
  await page.click('#launch')
  await page.waitForFunction(()=>document.body.dataset.mode!=='home')
  assert.deepEqual(errors,[])
  console.log('LOCAL_UPLOAD_OK')
} finally {await browser.close()}
