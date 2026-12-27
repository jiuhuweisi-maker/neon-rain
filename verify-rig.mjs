import {chromium} from 'playwright'
const browser=await chromium.launch({channel:'msedge'})
const p=await browser.newPage({viewport:{width:1060,height:650}})
const errors=[]
p.on('console',m=>{if(['error','warning'].includes(m.type()))errors.push(m.text().slice(0,300))})
p.on('pageerror',e=>errors.push(String(e)))
try{
await p.goto('http://127.0.0.1:5173/?classic=1&vrm=1')
await p.waitForSelector('#play:enabled',{timeout:6000})
await p.evaluate(async()=>{
 const {ronin,blade,grip,oni}=await import(performance.getEntriesByType('resource').find(e=>e.name.includes('/world.js')).name)
 const hand=ronin.getObjectByName('VRMAvatar')?.getObjectByName('rightHand')
 if(!hand)throw Error('Sample did not load')
 const stats=window.rigTest={error:0,sides:[],split:0,frames:0,minDet:1}
 function check(){
  stats.frames++
  const h=hand.getWorldPosition(grip.clone())
  stats.error=Math.max(stats.error,h.distanceTo(blade.localToWorld(grip.clone())))
  stats.minDet=Math.min(stats.minDet,ronin.matrixWorld.determinant())
  if(oni.visible && document.body.dataset.mode==='fight'){
   const sign=Math.sign(ronin.position.x)
   if(!stats.sides.includes(sign))stats.sides.push(sign)
   stats.split=Math.max(stats.split,oni.getObjectByName('OniRight').position.x)
  }
  requestAnimationFrame(check)
 }
 check()
})
await p.waitForTimeout(350)
await p.screenshot({path:'rig.jpg'})
await p.click('#play')
await p.waitForFunction(()=>document.querySelector('#cue').textContent.includes('冲刺'),null,{timeout:3500})
await p.keyboard.press('j')
await p.waitForFunction(()=>window.rigTest.split>.21,null,{timeout:2500})
await p.screenshot({path:'split.jpg'})
await p.waitForTimeout(450)
await p.screenshot({path:'rig-left.jpg'})
const stats=await p.evaluate(()=>window.rigTest)
console.log(stats)
if(stats.minDet<.99||stats.error>.01||!stats.sides.includes(-1)||!stats.sides.includes(1)||stats.split<.35||errors.length)throw Error('rig check failed')
}finally{console.log(errors);await browser.close()}



