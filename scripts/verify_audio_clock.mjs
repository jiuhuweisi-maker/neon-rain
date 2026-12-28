// Standalone real Web Audio check. No WebGL draw loop or fake song clock.
import {createServer} from 'vite'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const server=process.env.GAME_URL ? null : await createServer({server:{host:'127.0.0.1',port:5198,strictPort:true}})
await server?.listen()
let browser
try{
  browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{channel:'msedge'})
  const page=await browser.newPage()
  await page.goto((process.env.GAME_URL||'http://127.0.0.1:5198/')+'audio/charts/manifest.json')
  const data=await page.evaluate(async()=>{
    const {loadCharts,preloadAizoBuffer,aizoClock}=await import('/score.js')
    const {audioBus}=await import('/audio.js')
    const {context}=audioBus()
    await context.resume()
    const [{meta,charts},buffer]=await Promise.all([loadCharts(),preloadAizoBuffer()])
    const start=diff=>meta.firstBeatSec+charts[diff].short[0].at*meta.beatSec
    const channels=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i))
    let sample=0
    while(sample<buffer.length && channels.every(c=>Math.abs(c[sample])<10**(-45/20))) sample++
    const clock=aizoClock(buffer,meta,'short',0)
    const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
    await sleep(600)
    const initial=clock.elapsedSec(), ctxStart=context.currentTime, wall=performance.now()
    while(performance.now()-wall<220) {}
    const elapsed=clock.elapsedSec()
    const driftMs=1000*((elapsed-initial)-(context.currentTime-ctxStart))
    const unshifted=clock.now()
    clock.setOffset(75)
    const shifted=(unshifted-clock.now())*meta.beatSec*1000
    clock.pause()
    const frozen=clock.elapsedSec()
    await sleep(180)
    const pauseDelta=clock.elapsedSec()-frozen
    clock.resume()
    await sleep(400)
    const resumeDelta=clock.elapsedSec()-frozen
    const sync=clock.sync()
    clock.stop()
    return {initial,elapsed,driftMs,shifted,pauseDelta,resumeDelta,sync,
      onset:sample/buffer.sampleRate,firstBeatSec:meta.firstBeatSec,simple:start('simple'),hard:start('hard')}
  })
  console.log(data)
  assert.ok(data.initial>0 && data.elapsed-data.initial>.15 && Math.abs(data.driftMs)<25)
  assert.ok(Math.abs(data.shifted-75)<10 && data.pauseDelta===0 && data.resumeDelta>.2 && data.resumeDelta<.5)
  assert.ok(data.onset<Math.min(data.simple,data.hard) && data.simple>=5 && Math.abs(data.hard-2.72021)<.001)
  console.log('AUDIO_CLOCK_OK')
} finally {await browser?.close();await server?.close()}
