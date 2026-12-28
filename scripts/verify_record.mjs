import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const browser=await chromium.launch({channel:'msedge'})
try {
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(10000)
  await page.goto(new URL('/record.html',process.argv[2] || 'http://127.0.0.1:5197').href)
  await page.waitForSelector('#toggle:enabled')
  assert.equal(await page.locator('#song button').count(),11)
  async function start() {
    await page.click('#toggle')
    await page.waitForFunction(()=>document.querySelector('#toggle.live') && document.querySelector('progress').value>.15)
  }
  async function result(pending) {
    const download=await pending
    return JSON.parse(await readFile(await download.path(),'utf8'))
  }
  await start()
  await page.keyboard.down('d')
  await page.keyboard.down('d')
  await page.keyboard.up('d')
  const stop=page.waitForEvent('download')
  await page.click('#toggle')
  const rhythm=await result(stop)
  assert.equal(rhythm.events.length,1)
  assert.equal(rhythm.events[0].lane,undefined)
  assert.equal(rhythm.reason,'stop')
  assert.equal(rhythm.songId,'aizo')
  assert(rhythm.events[0].timeMs>0 && rhythm.events[0].timeMs<=rhythm.endMs)
  const again=page.waitForEvent('download')
  await page.click('#download')
  assert.deepEqual(await result(again),rhythm)
  // Shorten only this browser's test response to exercise end-of-song export.
  await page.route('**/520am/manifest.json',async route=>{
    const response=await route.fetch()
    const meta=await response.json()
    await route.fulfill({response,json:{...meta,shortEndSec:1.5}})
  })
  await page.click('[data-song="520am"]')
  await page.check('[value=lanes]')
  const ended=page.waitForEvent('download')
  await start()
  await page.keyboard.down('f')
  await page.keyboard.down('k')
  await page.keyboard.up('f')
  await page.keyboard.up('k')
  await page.keyboard.press('j')
  await page.keyboard.press('d')
  const lanes=await result(ended)
  assert.equal(lanes.songId,'520am')
  assert.equal(lanes.reason,'ended')
  assert.equal(lanes.endMs,1500)
  assert.deepEqual(lanes.events.map(e=>e.lane),[1,3,2,0])
  assert(lanes.events[0].upMs>=lanes.events[1].timeMs)
  for(const e of lanes.events) assert(e.timeMs>0 && e.upMs>=e.timeMs && e.upMs<1500)
  assert.deepEqual(errors,[])
  console.log('RECORD_OK',lanes.sync)
} finally {await browser.close()}
