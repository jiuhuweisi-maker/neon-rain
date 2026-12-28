import {chromium} from 'playwright'
import {preview} from 'vite'
import assert from 'node:assert/strict'
import {cast,pose} from '../cast.js'
import {mkdirSync} from 'node:fs'
mkdirSync('artifacts/cast',{recursive:true})
for(const c of cast){
 for(const state of ['select','intro','idle','hit','miss','chorus','result']){
   for(const quiet of [true,false]){
     const p=pose(c,state,.31,true,quiet)
     assert.ok(p.every(Number.isFinite))
     if(quiet)assert.equal(p[1],0)
   }
 }
 assert.notDeepEqual(pose(c,'result',.31,true,false),pose(c,'result',.31,false,false))
}
const port=Number(process.env.PORT||5188)
const server=await preview({preview:{port,host:'127.0.0.1',strictPort:true}})
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']})
 const p=await browser.newPage({viewport:{width:844,height:390},deviceScaleFactor:.65,hasTouch:true})
 const errors=[]
 p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
 p.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,180))})
 p.setDefaultTimeout(90000)
 await p.goto('http://127.0.0.1:'+port+'/?inspect=1')
 await p.click('#play')
 await p.waitForSelector('#actor:enabled')
 assert.equal(await p.getAttribute('#actor','data-current'),cast[0].id)
 for(const c of [...cast.slice(1).filter(c=>!process.env.ONLY||process.env.ONLY===c.id),cast[0]]){
   await p.click('[data-actor="'+c.id+'"]')
   await p.waitForFunction(id=>window.__THREE_GAME_DIAGNOSTICS__?.actor===id,c.id)
   const d=await p.evaluate(()=>window.__THREE_GAME_DIAGNOSTICS__.character)
   console.log(c.id,d)
   assert.equal(d.id,c.id)
   if(c!==cast[0]){
     assert.ok(Math.abs(d.floor)<.01&&d.textured>0)
     assert.equal(d.clips.length,Number(c.id==='frog'))
     assert.equal(d.skin>0,['frog','rocket'].includes(c.id))
   }
   await p.screenshot({path:'artifacts/cast/'+c.id+'.png'})
 }
 assert.deepEqual(errors,[])
 console.log('CAST_OK')
}finally{await browser?.close();await server.close()}
