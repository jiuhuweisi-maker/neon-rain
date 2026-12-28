import {chromium,webkit} from 'playwright'
import {preview} from 'vite'
import {mkdirSync} from 'node:fs'
export const sizes=[[390,844],[844,390],[412,915]]
export async function session(fn){
 mkdirSync('artifacts/mobile',{recursive:true})
 const port=Number(process.env.PORT||5193)
 const server=await preview({preview:{host:'127.0.0.1',port,strictPort:true}})
 let browser
 try{
  browser=process.env.WEBKIT?await webkit.launch():await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=user-gesture-required']})
  const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:Number(process.env.DPR||1)})
  p.setDefaultTimeout(120000)
  const errors=[]
  p.on('pageerror',e=>{errors.push(e.message);console.error(e)})
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text());if(['warning','error'].includes(m.type()))console.log(m.type(),m.text().slice(0,120))})
  await p.goto('http://127.0.0.1:'+port+'/?inspect=1')
  await p.waitForSelector('#play:enabled')
  await fn(p)
  if(errors.length)throw Error(errors.join('\n'))
  console.log('MOBILE_OK')
 }finally{await browser?.close();await server.close()}
}
