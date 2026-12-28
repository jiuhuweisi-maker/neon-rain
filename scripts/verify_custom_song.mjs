import {catalog} from '../song-catalog.js'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { validateNotes } from '../score.js'

import { clicks } from './test_clicks.mjs'

const browser = await chromium.launch(process.env.CHROMIUM_PATH ?
  {executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader']} : {channel:'msedge'})
try {
  const page = await browser.newPage()
  const errors=[]
  page.on('pageerror', e=>{console.log(e);errors.push(e.message)})
  page.on('console', m=>{ if(m.type()==='error'){console.log(m.text());errors.push(m.text())} })
  await page.goto((process.env.GAME_URL||'http://127.0.0.1:5188/')+'?inspect=1')
  await page.waitForSelector('#play:enabled')
  assert.equal(await page.getAttribute('#catalog [aria-pressed=true]','data-song'),'aizo')
  assert.equal(await page.locator('#catalog button').count(),catalog.filter(e=>e.directory).length)
  const expected = await page.evaluate(async()=> (await (await fetch('/audio/charts/manifest.json')).json()).charts.hard.counts.short)
  await page.evaluate(()=>localStorage.neon_rain_best_v2='{}')
  const input = page.locator('#local-song')
  await input.setInputFiles({name:'invalid.wav',mimeType:'audio/wav',buffer:Buffer.alloc(16)})
  await page.waitForSelector('#launch:enabled')
  assert.match(await page.textContent('#song-status'),/无法解码/)
  assert.equal(await page.textContent('#now-song'),'AIZO')
  await input.setInputFiles({name:'clicks.wav',mimeType:'audio/wav',buffer:clicks()})
  await page.waitForSelector('#launch:enabled')
  console.log(await page.innerText('#song-panel'))
  assert.equal(await page.textContent('#now-song'),'clicks.wav')
  assert.match(await page.textContent('#local-info'),/0:20/)
  assert.ok(Math.abs(parseFloat(await page.textContent('#local-info'))-120)<6)
  for (const [width,height] of [[360,780],[390,844],[1280,720]]) {
    await page.setViewportSize({width,height})
    await page.locator('#launch').click({trial:true})
    await page.click('#tune-home')
    await page.locator('#restore-song').click({trial:true})
    await page.click('#t-done')
  }
  await page.click('[data-diff=hard]')
  await page.click('#launch')
  await page.waitForFunction(()=>window.__THREE_GAME_TEST_HOOKS__.getClockElapsedSec()>.3)
  await page.keyboard.press('Escape')
  await page.click('#btn-pause-home')
  for(const diff of ['simple','hard']) {
    await page.click('#play')
    await page.click('[data-diff='+diff+']')
    const result = await page.evaluate(async diff=>{
      const api=window.__THREE_GAME_TEST_HOOKS__
      const scores=[]
      for(const perfect of [false,true]) {
        const advance=await api.startInputTest(diff)
        const notes=api.getEvents()
        const queue=[]
        const add=(t,l,down)=>queue.push({t,l,down})
        if(perfect) {
          for(const n of notes) {
            let lane=n.lane
            add(n.at*500,lane,true)
            if(n.nodes) {
              const mid=(n.at+n.duration/2)*500
              add(mid,lane,false)
              lane=n.nodes.at(-1).lane
              add(mid,lane,true)
            }
            add((n.at+n.duration)*500+15,lane,false)
          }
        } else {
          let seed=23
          const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
          for(let t=4900;t<20000;t+=50+random()*100) {
            const l=Math.floor(random()*4)
            add(t,l,true)
            add(t+20,l,false)
          }
        }
        let now=0
        for(const {t,l,down} of queue.sort((a,b)=>a.t-b.t)) {
          while(now+12<t) advance(now+=12)
          advance(now=t)
          window.dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code:'Key'+'DFJK'[l]}))
        }
        advance(21000)
        scores.push(api.hitSnapshot().score)
      }
      api.finishInputTest()
      return {notes:api.getEvents(),scores}
    },diff)
    const {notes,scores}=result
    console.log(diff,notes.length,scores)
    assert.ok(notes.length>10 && validateNotes(notes,.5)<=(diff==='simple'?1:2))
    assert.ok(scores[0]<400000 && scores[1]>850000)
    await page.click('#home')
  }
  const [original,custom]=await page.evaluate(()=>[localStorage.neon_rain_best_v2,JSON.parse(localStorage.neon_rain_custom_v1)])
  assert.equal(original,'{}')
  assert.equal(Object.keys(custom).length,2)
  for(const value of Object.values(custom)) assert.ok(value.score>850000)
  await page.click('#play')
  await page.click('#tune-home')
  await page.click('#restore-song')
  await page.click('#t-done')
  assert.equal(await page.textContent('#now-song'),'AIZO')
  assert.match(await page.textContent('[data-song=aizo]'),/BEST —/)
  await page.click('#launch')
  await page.waitForFunction(()=>window.__THREE_GAME_TEST_HOOKS__.getClockElapsedSec()>.3)
  assert.equal(await page.evaluate(()=>window.__THREE_GAME_TEST_HOOKS__.getEvents().length),expected)
  assert.deepEqual(errors,[])
  console.log('CUSTOM_SONG_OK')
} finally {await browser.close()}
