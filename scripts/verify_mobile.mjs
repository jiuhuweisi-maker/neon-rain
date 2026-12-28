import {session,sizes} from './mobile-session.mjs'
import assert from 'node:assert/strict'
await session(async p=>{
 const failures=[]
 for(const [width,height] of sizes){
  await p.setViewportSize({width,height})
  for(const state of (process.env.MENU_ONLY?['menu']:process.env.GATE_ONLY?['gate']:['menu','gate','chorus','result'])){
   if(state!=='menu') await p.evaluate(state=>window.__THREE_GAME_TEST_HOOKS__.setState(state),state)
   await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
   const report=await p.evaluate(state=>{
    const sel=state==='menu'?'#play,#song-panel button,#song-panel select,#audio':state==='result'?'#retry,#home':'#lanes button,#pause-btn'
    const problems=[]
    for(const e of document.querySelectorAll(sel)){
     const r=e.getBoundingClientRect()
     if(!r.width)continue
     const x=r.x+r.width/2,y=r.y+r.height/2
     if(!e.contains(document.elementFromPoint(x,y))||r.x<0||r.y<0||r.right>innerWidth+1||r.bottom>innerHeight+1||r.height<39||r.width<39)problems.push([e.id||e.textContent,Math.round(x),Math.round(y),r.width,r.height])
    }
    for(const e of [document.documentElement,document.body,document.querySelector('#song-panel'),document.querySelector('dialog')]){
     if(e.scrollHeight>e.clientHeight+1||e.scrollWidth>e.clientWidth+1)problems.push([e.id||e.tagName,e.scrollHeight,e.clientHeight,e.scrollWidth,e.clientWidth])
    }
    const d=window.__THREE_GAME_DIAGNOSTICS__
    return {problems,mode:d.mode,section:d.section,dpr:d.renderer.dpr,low:d.lowQuality,action:getComputedStyle(document.querySelector('#lanes')).touchAction}
   },state)
   console.log(width,state,JSON.stringify(report))
   if((state==='gate'&&report.section!=='brass')||report.problems.length||!report.low||report.dpr>1||report.action!=='none'||(state==='chorus'&&!/^(chorus|drop)/.test(report.section)))failures.push([width,state,report])
   await p.screenshot({path:'artifacts/mobile/'+(process.env.WEBKIT?'wk-':'')+width+'x'+height+'-'+state+'.png',scale:'css'})
  }
  if(!process.env.GATE_ONLY&&!process.env.MENU_ONLY)await p.evaluate(()=>document.querySelector('#home').click())
 }
 assert.deepEqual(failures,[])
})
