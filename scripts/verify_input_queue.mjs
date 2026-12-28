import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const browser=await chromium.launch(process.env.CHROMIUM_PATH?
  {executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader']}:{channel:'msedge'})
try {
  const p=await browser.newPage({hasTouch:true,viewport:{width:390,height:844}})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.goto((process.env.GAME_URL||'http://127.0.0.1:5188/')+'?inspect=1')
  await p.waitForSelector('#play:enabled',{timeout:60000})
  const results=await p.evaluate(async()=>{
    const api=window.__THREE_GAME_TEST_HOOKS__, rows=[]
    const el=document.querySelector('#lanes')
    for(const kind of ['key','space','swipe']){
      for(const queued of [true,false]){
        const advance=await api.startInputTest(kind==='key'?'simple':'hard')
        const notes=api.getEvents(), n=notes.find(n=>n.type===(kind==='key'?'tap':'flick'))
        const target=(api.noteTargetSec(n)-api.noteTargetSec({at:0}))*1000
        const rect=el.getBoundingClientRect()
        const touch=(type,y)=>new PointerEvent(type,{bubbles:true,pointerId:7,pointerType:'touch',
          clientX:rect.left+rect.width*(n.lane+.5)/4,clientY:rect.top+y})
        const make=()=>kind==='swipe'?touch('pointermove',20):
          new KeyboardEvent('keydown',{code:kind==='key'?'Key'+n.key:'Space',bubbles:true})
        advance(target-60)
        if(kind==='swipe') el.dispatchEvent(touch('pointerdown',40))
        advance(target)
        const press=make()
        // Simulate a stalled main thread with genuine event creation times.
        // Advance the song clock once before the browser delivers the queue.
        while(performance.now()-press.timeStamp<165) {}
        const age=performance.now()-press.timeStamp
        advance(target+age,true)
        const before=api.hitSnapshot()
        const sender=kind==='swipe'?el:window
        sender.dispatchEvent(queued?press:make())
        const hit=api.hitSnapshot()
        if(kind==='swipe') el.dispatchEvent(touch('pointerup',15))
        advance(target+age+16)
        const after=api.hitSnapshot()
        rows.push({kind,queued,age:Math.round(age),delta:hit.perfect-before.perfect,
          ms:hit.lastHitMs,extra:after.extraBad-before.extraBad,perfect:after.perfect,miss:after.miss,
          expectedMiss:notes.filter(x=>x.at<=n.at).length-(queued?1:0)})
      }
    }
    return rows
  })
  console.table(results)
  assert.deepEqual(errors,[])
  for(const r of results){
    assert.equal(r.delta,Number(r.queued),r.kind)
    assert.equal(r.perfect,Number(r.queued),r.kind)
    if(r.queued) assert.ok(Math.abs(r.ms)<=10 && r.extra===0)
    assert.equal(r.miss,r.expectedMiss,r.kind)
  }
  console.log('INPUT_QUEUE_OK')
} finally {await browser.close()}
