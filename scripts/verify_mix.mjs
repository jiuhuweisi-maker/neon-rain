import {chromium} from 'playwright'
import {writeFileSync,mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'
mkdirSync('artifacts/shinjuku-10',{recursive:true})
const browser=await chromium.launch({channel:'msedge'})
try{
  const p=await browser.newPage()
  await p.route('**/audio-check.html',r=>r.fulfill({contentType:'text/html',body:'<title>Mix QA</title>'}))
  for(const name of ['audio.js','hit-bank.js']){
    await p.route('**/'+name,r=>r.fulfill({contentType:'text/javascript',path:name}))
  }
  await p.goto((process.env.GAME_URL||'http://127.0.0.1:5188/')+'audio-check.html')
  for(const ambient of [false,true]){
    if(ambient)await p.reload()
    const stats=await p.evaluate(async ambient=>{
      const sampleRate=48000, start=24, duration=20
      const ctx=new OfflineAudioContext(2,sampleRate*duration,sampleRate)
      // Substitute the device with the browser's offline renderer. Schedule the
      // game's buffer starts on the real chart, without a wall-clock wait.
      window.AudioContext=function(){return ctx}
      ctx.resume=async()=>{}
      const audio=await import('/audio.js')
      const {music}=audio.audioBus()
      audio.setKeySoundEnabled(true)
      if(ambient) audio.sound('start')
      const song=await ctx.decodeAudioData(await (await fetch('/audio/aizo.mp3')).arrayBuffer())
      const backing=ctx.createBufferSource()
      backing.buffer=song
      backing.connect(music)
      backing.start(0,start,duration)
      const meta=await (await fetch('/audio/charts/manifest.json')).json()
      const {short}=await (await fetch('/audio/charts/hard.json')).json()
      const points=meta.charts.hard.shortPhaseMs
      const seconds=at=>{
        const i=points.findLastIndex(([beat])=>beat<=at)
        const [beat,shift]=points[i],next=points[i+1]
        const delta=next?(next[1]-shift)*(at-beat)/(next[0]-beat):0
        return meta.firstBeatSec+at*meta.beatSec+(shift+delta)/1000
      }
      const create=ctx.createBufferSource.bind(ctx)
      let when=0,hits=0
      ctx.createBufferSource=()=>{
        const voice=create(), launch=voice.start.bind(voice)
        voice.start=()=>launch(when)
        return voice
      }
      for(const n of short){
        const onset=seconds(n.at)-start
        if(onset<0||onset>=duration)continue
        when=onset
        audio.strike(n,'PERFECT')
        hits++
        if(n.duration){
          for(let t=.5;t<n.duration;t+=.5){
            when=seconds(n.at+t)-start
            audio.hitDetail('pulse',n.lane)
          }
          when=seconds(n.at+n.duration)-start
          audio.hitDetail('release',n.lane)
        }
      }
      const buffer=await ctx.startRendering()
      let peak=0,clipped=0,songPower=0,deltaPower=0
      for(let c=0;c<2;c++){
        const mixed=buffer.getChannelData(c), src=song.getChannelData(c)
        for(let i=0;i<mixed.length;i++){
          const dry=.8*audio.defaultMix.bgm/100*src[i+start*sampleRate]
          peak=Math.max(peak,Math.abs(mixed[i]))
          if(Math.abs(mixed[i])>=1) clipped++
          songPower+=dry*dry
          deltaPower+=(mixed[i]-dry)**2
        }
      }
      return {ambient,hits,peak,clipped,relativeDifferenceDb:10*Math.log10(deltaPower/songPower)}
    },ambient)
    console.log(stats)
    assert.ok(stats.hits>100&&stats.peak<1&&stats.clipped===0&&stats.relativeDifferenceDb > -16 && stats.relativeDifferenceDb < -6)
    writeFileSync('artifacts/shinjuku-10/'+(ambient?'mix':'isolated')+'.json',JSON.stringify(stats,null,2))
  }
}finally{await browser.close()}
