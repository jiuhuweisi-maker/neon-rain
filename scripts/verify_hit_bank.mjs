import {chromium} from 'playwright'
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'msedge'})
try{
  const page=await browser.newPage()
  const result=await page.evaluate(async source=>{
    const {createHitBank}=await import(URL.createObjectURL(new Blob([source],{type:'text/javascript'})))
    const runs={}
    for(const name of ['PERFECT','GREAT','GOOD','chord','hold','pulse','release','flick','miss','stress']){
      const ctx=new OfflineAudioContext(1,14400,48000)
      const fx=createHitBank(ctx,ctx.destination)
      if(['pulse','release','miss'].includes(name)) fx.play(name)
      else for(let i=0;i<(name==='stress'?16:name==='chord'?2:1);i++){
        fx.hit({lane:i%4,at:1,type:name==='stress'?'flick':name,chordCount:name==='chord'?2:1},
          ['PERFECT','GREAT','GOOD'].includes(name)?name:'PERFECT')
      }
      const data=(await ctx.startRendering()).getChannelData(0)
      let peak=0,power=0,diff=0
      for(let i=1;i<data.length;i++){
        peak=Math.max(peak,Math.abs(data[i]))
        power+=data[i]*data[i]
        diff+=(data[i]-data[i-1])**2
      }
      runs[name]={peak,rms:Math.sqrt(power/data.length),brightness:diff/power,tail:data.at(-1)}
    }
    return runs
  },readFileSync('hit-bank.js','utf8'))
  writeFileSync('artifacts/shinjuku-09/audio.json',JSON.stringify(result,null,2))
  for(const r of Object.values(result))assert.ok(r.peak>0&&r.peak<.465&&r.tail===0)
  assert.ok(result.PERFECT.brightness>result.GREAT.brightness&&result.GREAT.brightness>result.GOOD.brightness)
  assert.ok(result.chord.rms>result.PERFECT.rms&&result.pulse.rms<result.hold.rms*.35)
  assert.ok(result.flick.rms>result.PERFECT.rms&&result.flick.brightness>result.PERFECT.brightness*.85&&result.flick.tail===0)
  console.log('HIT_BANK_OK',result.stress.peak,{flickRms:+result.flick.rms.toFixed(4),perfectRms:+result.PERFECT.rms.toFixed(4),flickBright:+result.flick.brightness.toFixed(4)})
}finally{await browser.close()}
