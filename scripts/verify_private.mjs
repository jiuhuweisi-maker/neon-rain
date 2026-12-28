import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {build,preview} from 'vite'
import {chromium,webkit} from 'playwright'
const source=resolve(import.meta.dirname,'..')
const ids=JSON.parse(readFileSync('catalog-ready.json')).filter(id=>process.argv.length===2||process.argv.slice(2).includes(id))
assert.ok(ids.length)
if(process.argv.length>2)assert.deepEqual([...ids].sort(),process.argv.slice(2).sort())
const target=source
const outDir='artifacts/preview-'+Number(process.env.PORT||5188)
await build({root:target,build:{outDir},logLevel:'error'})
const server=await preview({root:target,build:{outDir},preview:{host:'127.0.0.1',port:Number(process.env.PORT||5188),strictPort:true}})
let browser
try {
  browser=process.env.WEBKIT?await webkit.launch():await chromium.launch(process.env.CHROMIUM_PATH?
    {executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader']}:{channel:'msedge'})
  const page=await browser.newPage({viewport:{width:390,height:844}})
  const errors=[]
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text())})
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto('http://127.0.0.1:'+String(process.env.PORT||5188)+'/?inspect=1')
  await page.waitForSelector('#catalog:enabled',{timeout:60000})
  page.setDefaultTimeout(90000)
  for(const id of ids){
  const manifest=JSON.parse(readFileSync('public/audio/songs/'+id+'/manifest.json'))
  console.log(id)
  await page.click('#play')
  await page.click('[data-song="'+id+'"]')
  await page.waitForSelector('#launch:enabled')
  assert.equal(await page.getAttribute('[data-song="'+id+'"]','aria-pressed'),'true')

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
    const result = await page.evaluate(async diff=>{
      const api=window.__THREE_GAME_TEST_HOOKS__
      const scores=[]
      const ms=(api.noteTargetSec({at:1})-api.noteTargetSec({at:0}))*1000
      for(const perfect of [false,true]) {
        const advance=await api.startInputTest(diff)
        const notes=api.getEvents()
        const queue=[]
        const add=(t,l,down)=>queue.push({t,l,down})
        if(perfect) {
          for(const n of notes) {
            let lane=n.lane
            add(n.at*ms,lane,true)
            if(n.nodes) {
              const mid=(n.at+n.duration/2)*ms
              add(mid,lane,false)
              lane=n.nodes.at(-1).lane
              add(mid,lane,true)
            }
            add((n.at+n.duration)*ms+15,lane,false)
          }
        } else {
          let seed=23
          const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
          for(let t=4900;t<notes.at(-1).at*ms;t+=50+random()*100) {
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
        advance(api.getEvents().at(-1).at*ms+4000)
        scores.push(api.hitSnapshot().score)
      }
      api.finishInputTest()
      return {notes:api.getEvents(),scores}
    },diff)
    console.log(result.scores)
    assert.ok(result.scores[0]<400000 && result.scores[1]>850000)
    await page.click('#home')
  }
  await page.click('#play')
  await page.click('[data-song=aizo]')
  await page.click('#shelf-back')
  assert.equal(await page.getAttribute('#catalog [aria-pressed=true]','data-song'),'aizo')
  }
  const scores=await page.evaluate(()=>JSON.parse(localStorage.neon_rain_catalog_v1))
  console.log(Object.keys(scores))
  assert.deepEqual(Object.keys(scores).sort(),ids.flatMap(id=>["simple","hard"].map(d=>"song_"+id+"_"+d+"_short")).sort())
  assert.deepEqual(errors,[])
  console.log('INGEST_UI_OK')
} finally {
  await browser?.close()
  await server.close()
}
