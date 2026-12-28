import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
const url=process.env.GAME_URL||'http://127.0.0.1:5197/'
const browser=await chromium.launch({channel:'msedge'})
mkdirSync('artifacts/combat',{recursive:true})
try {
 const p=await browser.newPage({viewport:{width:960,height:540}})
 const errors=[]
 const geometryCounts=[]
 p.on('pageerror',e=>errors.push(e.message))
 await p.goto(url+'?inspect=1')
 await p.waitForSelector('#play:enabled')
 for(const id of ['thanos','rocket','frog','matina','minato-penguin','thanos']){
   await p.click('#play')
   await p.click('[data-actor="'+id+'"]')
   await p.waitForFunction(id=>window.__THREE_GAME_DIAGNOSTICS__?.actor===id,id)
   const result=await p.evaluate(async()=>{
     const api=window.__THREE_GAME_TEST_HOOKS__
     const tick=()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(window.__THREE_GAME_DIAGNOSTICS__)))
     const step=await api.startInputTest('hard')
     const notes=api.getEvents()
     const rows=[]
     const frame=await tick()
     for(const kind of ['chord','flick','tap']){
       const n=notes.find((n,i)=>kind==='chord'?n.type==='tap'&&notes[i+1]?.at===n.at&&notes[i+1].type==='tap':
          n.type===kind&&(kind!=='tap'||notes[i-1]?.at!==n.at&&notes[i+1]?.at!==n.at&&n.at>notes.find(a=>a.type==='flick').at))
       const at=(api.noteTargetSec(n)-api.noteTargetSec({at:0}))*1000
       step(at-40);step(at);step(at) // settle deferred misses from skipped notes before dispatch
       const before=performance.now()
       for(const head of kind==='chord'?notes.filter(a=>a.at===n.at):[n]){
         const code=kind==='flick'?'Space':'Key'+head.key
         for(const ev of ['keydown','keyup'])window.dispatchEvent(new KeyboardEvent(ev,{code,bubbles:true}))
       }
       const handler=performance.now()-before
       const d=await tick()
       rows.push({kind,action:d.character.action,handler,frame:performance.now()-before,jump:d.jump,calls:d.renderer.calls})
     }
     const deadline=performance.now()+650
     while(window.__THREE_GAME_DIAGNOSTICS__.jump>0 && performance.now()<deadline)await tick()
     const end=window.__THREE_GAME_DIAGNOSTICS__
     return {rows,land:end.jump,idle:frame.renderer.calls,mem:end.renderer.geometries}
   })
   geometryCounts.push(result.mem)
   console.log(id,JSON.stringify(result))
   assert.equal(result.land,0)
   assert.deepEqual(result.rows.map(r=>r.action),['chord','flick','tap'])
   assert.ok(result.rows[1].jump>0)
   await p.evaluate(()=>window.__THREE_GAME_TEST_HOOKS__.finishInputTest())
   await p.waitForTimeout(650)
   await p.screenshot({path:'artifacts/combat/'+id+'.png'})
   await p.click('#home')
 }
 assert.equal(geometryCounts.at(-1),geometryCounts.at(-2))
 assert.deepEqual(errors,[])
 console.log('COMBAT_OK')
}finally{await browser.close()}
