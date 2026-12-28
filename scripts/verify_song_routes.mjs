import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import { clicks } from './test_clicks.mjs'

const browser=await chromium.launch(process.env.CHROMIUM_PATH ?
  {executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader']} : {channel:'msedge'})
try {
  for (const path of ['?classic=1','?classic=1&vrm=1','']) {
    const page=await browser.newPage({viewport:{width:390,height:844}})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.goto((process.env.GAME_URL||'http://127.0.0.1:5188/')+path)
    await page.waitForSelector('#play:enabled',{timeout:60000})
    assert.equal(await page.locator('#upload-song').count(),path?0:1)
    if (!path) {
      const chooser=page.waitForEvent('filechooser')
      await page.click('#tune-home')
      await page.click('#upload-song')
      await (await chooser).setFiles({name:'pulse.wav',mimeType:'audio/wav',buffer:clicks()})
      await page.waitForSelector('#launch:enabled')
      assert.equal(await page.textContent('#now-song'),'pulse.wav')
      console.log(await page.innerText('#song-panel'))
    }
    await page.click(path?'#play':'#launch')
    await page.waitForFunction(()=>document.body.dataset.mode!=='home')
    console.log(path||'default',await page.getAttribute('body','data-mode'),errors)
    assert.deepEqual(errors,[])
    await page.close()
  }
} finally {await browser.close()}
