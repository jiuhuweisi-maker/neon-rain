import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { gradeInput, WINDOWS_BY_DIFF } from '../score.js'

for(const win of Object.values(WINDOWS_BY_DIFF)){
  for (const [ms, grade] of [[-win.earlyPerfect,'PERFECT'],[win.great,'GREAT'],
    [-win.earlyGood,'GOOD'],[-win.earlyGood-1,'BAD'],[win.good+1,null],[-win.earlyBad-1,null]]){
    assert.equal(gradeInput(ms,win),grade)
  }
}

const browser = await chromium.launch({channel:'msedge'})
try {
  const page = await browser.newPage()
  const errors=[]
  page.on('pageerror', e=>errors.push(e.message))
  await page.goto((process.env.GAME_URL || 'http://127.0.0.1:5188/')+'?inspect=1')
  await page.waitForSelector('#play:enabled')
  await page.evaluate(()=>document.querySelector('#audio').click())
  const results = await page.evaluate(async(windowsByDiff)=>{
    const api = window.__THREE_GAME_TEST_HOOKS__
    const ms = (await (await fetch('/audio/charts/manifest.json')).json()).beatSec*1000
    const key = (lane,down)=>window.dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',
      {code:lane===4?'Space':'Key'+'DFJK'[lane],bubbles:true}))
    const out=[]
    for(const diff of ['simple','hard']) {
      for(const mode of ['perfect','normal','good','early','broken','random','mash','allKeys','bounce']){
        const advance = await api.startInputTest(diff)
        const notes = api.getEvents()
        const queue=[]
        const add=(t,l,down)=>queue.push({t,l,down})
        let seed=9107
        const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
        if(mode==='random'||mode==='mash'){
          for(let t=notes[0].at*ms-180;t<notes.at(-1).at*ms+100;t+=mode==='mash'?55:45+rand()*125){
            const lanes=mode==='random'?[Math.floor(rand()*4)]:[0,1,2,3]
            for(const l of lanes){add(t,l,true);add(t+21,l,false)}
          }
        } else {
          const played = new Set()
          const win = windowsByDiff[diff]
          for(const n of notes){
            let offset=0
            const scale = n.type === 'flick' ? 1.15 : 1
            if(mode==='normal') offset=(rand()-.5)*(diff==='simple'?100:78)
            if(mode==='early') offset=-Math.round(((win.earlyGood+win.earlyBad)/2)*scale)
            if(mode==='good') offset=Math.round(((win.great+win.good)/2)*scale)
            const t=n.at*ms+offset
            if(mode==='allKeys'){
              if(!played.has(t))for(let l=0;l<4;l++){add(t,l,true);add(t+20,l,false)}
              played.add(t)
              continue
            }
            let l=n.lane
            add(t,l,true)
            if(mode==='bounce' && !n.duration){
              add(t+4,l,false);add(t+14,l,true)
            }
            if(n.duration && mode!=='broken'){
              for(let i=1;i<(n.nodes?.length||0);i++){
                const nd=n.nodes[i], when=(nd.at+n.nodes[i-1].at)*ms/2
                if(nd.lane!==l){
                  add(when,nd.lane,true);add(when,l,false);l=nd.lane
                }
              }
              add((n.at+n.duration)*ms+6,l,false)
            }else add(t+24,l,false)
          }
        }
        queue.sort((a,b)=>a.t-b.t)
        let t=queue[0].t-1
        for(const ev of queue){
          while(t+12<ev.t)advance(t+=12)
          advance(t=ev.t)
          key(ev.l,ev.down)
        }
        for(let j=0;j<150;j++)advance(t+=12)
        const s=api.hitSnapshot()
        out.push({diff,mode,total:notes.length,...s})
      }
    }
    return out
  }, WINDOWS_BY_DIFF)
  console.table(results.map(({diff,mode,score,accuracy,perfect,great,good,bad,miss,maxCombo})=>
      ({diff,mode,score,accuracy,perfect,great,good,bad,miss,maxCombo})))
  assert.deepEqual(errors,[])
  for(const s of results){
    const id=s.diff+'/'+s.mode
    assert.equal(s.judged-s.extraBad,s.total,id)
    assert.ok(Math.abs(s.score-10000*s.accuracy)<=501,id)
    if(['perfect','bounce'].includes(s.mode))assert.equal(s.score,1000000,id)
    if(s.mode==='normal')assert.ok(s.score>900000 && s.maxCombo===s.total,id)
    if(s.mode==='broken')assert.ok(s.miss>0 && s.score<1000000,id)
    if(s.mode==='good')assert.equal(s.maxCombo,0,id)
    if(s.mode==='early')assert.ok(s.bad>0 && s.score<50000,id)
    if(['mash','random','allKeys'].includes(s.mode))assert.ok(s.score<400000,id)
  }
  console.log('JUDGEMENT_OK')
} finally {await browser.close()}
