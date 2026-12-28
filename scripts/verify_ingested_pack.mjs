// Run after test_ingest.mjs with its temporary directory as the argument.
// Build a private copy: never put a fixture in the actual public/ tree.
import assert from 'node:assert/strict'
import {cpSync,mkdirSync,mkdtempSync,readFileSync,readdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {build,preview} from 'vite'
import {chromium} from 'playwright'
const source=resolve(import.meta.dirname,'..')
const fixture=resolve(process.argv[2])
mkdirSync(join(source,'artifacts'),{recursive:true})
const target=mkdtempSync(join(source,'artifacts/ingest-preview-'))
const entry='audio/songs/light-dance'
const manifest=JSON.parse(readFileSync(join(fixture,'public',entry,'manifest.json')))
assert.equal(manifest.durationSec,65)
for(const name of readdirSync(source)){
  if(!name.startsWith('.') && (/\.(html|js|css|json)$/.test(name)||name==='tools'||name==='public'))
    cpSync(join(source,name),join(target,name),{recursive:true})
}
cpSync(join(fixture,'public',entry),join(target,'public',entry),{recursive:true})
cpSync(join(fixture,'catalog-ready.json'),join(target,'catalog-ready.json'))
await build({root:target,logLevel:'error'})
const server=await preview({root:target,preview:{host:'127.0.0.1',port:5188,strictPort:true}})
let browser
try {
  browser=await chromium.launch(process.env.CHROMIUM_PATH?
    {executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader']}:{channel:'msedge'})
  const page=await browser.newPage({viewport:{width:390,height:844}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto('http://127.0.0.1:5188/?inspect=1')
  await page.waitForSelector('#catalog:enabled',{timeout:60000})
  await page.click('#play')
  await page.click('[data-song=light-dance]')
  await page.waitForSelector('#launch:enabled')
  assert.match(await page.textContent('[data-song=light-dance]'),/1:03/)
  for(const diff of ['simple','hard']){
    if(!await page.locator('body.browsing').count())await page.click('#play')
    await page.click('[data-diff='+diff+']')
    await page.click('#launch')
    await page.waitForFunction(()=>window.__THREE_GAME_TEST_HOOKS__.getClockElapsedSec()>.25)
    const count=await page.evaluate(()=>window.__THREE_GAME_TEST_HOOKS__.getEvents().length)
    assert.equal(count,manifest.charts[diff==='simple'?'easy':'hard'].counts.short)
    console.log(diff,count)
    await page.keyboard.press('Escape')
    await page.click('#btn-pause-home')
  }
  await page.click('#play')
  await page.click('[data-song=aizo]')
  await page.click('#shelf-back')
  assert.equal(await page.getAttribute('#catalog [aria-pressed=true]','data-song'),'aizo')
  assert.deepEqual(errors,[])
  console.log('INGEST_UI_OK')
} finally {
  await browser?.close()
  await server.close()
}
