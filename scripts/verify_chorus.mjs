import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
const timing=process.argv.includes('--timing')
const dir='artifacts/shinjuku-09'
const browser=await chromium.launch({channel:'msedge'})
try{
  const p=await browser.newPage({viewport:{width:1440,height:900}})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('console',m=>{if(m.type()==='error') errors.push(m.text())})
  await p.goto((process.env.GAME_URL||'http://127.0.0.1:5188/')+'?inspect=1')
  await p.waitForSelector('#play:enabled')
  await p.click('#play')
  await p.click('[data-diff="hard"]')
  await p.click('#launch')
  await p.waitForFunction(()=>window.__THREE_GAME_TEST_HOOKS__.getClockElapsedSec()>.1)
  await p.evaluate(async()=>{
    const api=window.__THREE_GAME_TEST_HOOKS__
    const {short}=await (await fetch('/audio/charts/hard.json')).json()
    const keys=['KeyD','KeyF','KeyJ','KeyK']
    const queue=[]
    const add=(at,lane,down)=>queue.push({sec:api.noteTargetSec({at}),code:keys[lane],down})
    for(const n of short){
      if(n.at>150)break
      let l=n.lane
      add(n.at,l,true)
      for (const node of n.nodes||[]) if(node.lane!==l){
        add(node.at,l,false);l=node.lane;add(node.at,l,true)
      }
      add(n.at+(n.duration||.09),l,false)
    }
    queue.sort((a,b)=>a.sec-b.sec)
    let baseline, drift=0, calls=0,frames=0, prev=0
    window.durations=[]
    const measure=now=>{
      const sec=api.getClockElapsedSec()
      if(prev && sec>=5 && sec<44)window.durations.push([sec,now-prev])
      prev=now
      const diag=window.__THREE_GAME_DIAGNOSTICS__
      if(diag.beat>14){
        const pts=Object.values(api.projectedLayout()).flat(2)
        baseline??=pts
        drift=Math.max(drift,...pts.map((x,i)=>Math.abs(x-baseline[i])))
        calls=Math.max(calls,diag.renderer.calls)
        frames++
      }
      window.runStats={drift,calls,frames,section:diag.section,beat:diag.beat,chorus:diag.chorus,...api.hitSnapshot()}
      requestAnimationFrame(measure)
    }
    measure()
    function play(){
      while(queue.length && queue[0].sec<=api.getClockElapsedSec()+.001){
        const k=queue.shift()
        dispatchEvent(new KeyboardEvent(k.down?'keydown':'keyup',{code:k.code,bubbles:true}))
      }
      if(queue.length)setTimeout(play,Math.max(2,(queue[0].sec-api.getClockElapsedSec())*1000-7))
    }
    play()
  })
  if(timing) {
    await p.waitForFunction(()=>window.__THREE_GAME_TEST_HOOKS__.getClockElapsedSec()>=44,null,{timeout:56000})
    const times=await p.evaluate(()=>window.durations)
    const ranges={}
    for(const [name,start,end] of [['play',5,24],['chorus',24,44]]){
      const samples=times.filter(([s])=>s>=start&&s<end).sort((a,b)=>a[1]-b[1])
      ranges[name]={count:samples.length,p95:samples[Math.floor(samples.length*.95)][1],
        over33ms:samples.filter(x=>x[1]>33).length,worst:samples.at(-1)}
    }
    console.log(ranges)
    writeFileSync(dir+'/timing.json',JSON.stringify(ranges,null,2))
  } else for(const beat of [100.4,101.4,102.1,103.2]){
    await p.waitForFunction(b=>window.runStats.beat>=b,beat,{timeout:42000})
    await p.screenshot({path:dir+'/shots/live-'+beat+'.png'})
  }
  const stats=await p.evaluate(()=>window.runStats)
  writeFileSync(dir+(timing?'/live-timing.json':'/live.json'),JSON.stringify({stats,errors},null,2))
  console.log(stats,errors)
  assert.deepEqual(errors,[])
  assert.ok(stats.calls<=150 && stats.drift<.001 && stats.chorus>.5 && stats.perfect>120)
}finally{await browser.close()}
