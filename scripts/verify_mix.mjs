import {chromium} from 'playwright'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'msedge'})
try{
  const p=await browser.newPage()
  await p.route('**/audio-check.html',r=>r.fulfill({contentType:'text/html',body:'<title>Mix QA</title>'}))
  for(const name of ['audio.js','hit-bank.js']){
    await p.route('**/'+name,r=>r.fulfill({contentType:'text/javascript',path:name}))
  }
  await p.goto((process.env.GAME_URL||'http://127.0.0.1:5188/')+'audio-check.html')
  const stats=await p.evaluate(async()=>{
    const sampleRate=48000, start=24, duration=20
    const ctx=new OfflineAudioContext(2,sampleRate*duration,sampleRate)
    // Substitute the device with the browser's offline renderer. Schedule the
    // game's buffer starts on the real chart, without a wall-clock wait.
    window.AudioContext=function(){return ctx}
    ctx.resume=async()=>{}
    const audio=await import('/audio.js')
    const {music}=audio.audioBus()
    audio.setKeySoundEnabled(true)
    audio.sound('start')
    const song=await ctx.decodeAudioData(await (await fetch('/audio/aizo.mp3')).arrayBuffer())
    const backing=ctx.createBufferSource()
    backing.buffer=song
    backing.connect(music)
    backing.start(0,start,duration)
    const meta=await (await fetch('/audio/charts/manifest.json')).json()
    const {short}=await (await fetch('/audio/charts/hard.json')).json()
    const create=ctx.createBufferSource.bind(ctx)
    let when=0,hits=0
    ctx.createBufferSource=()=>{
      const voice=create(), launch=voice.start.bind(voice)
      voice.start=()=>launch(when)
      return voice
    }
    for(const n of short){
      const onset=meta.firstBeatSec+n.at*meta.beatSec-start
      if(onset<0||onset>=duration)continue
      when=onset
      audio.strike(n,'PERFECT')
      hits++
      if(n.duration){
        for(let t=.5;t<n.duration;t+=.5){
          when=onset+t*meta.beatSec
          audio.hitDetail('pulse',n.lane)
        }
        when=onset+n.duration*meta.beatSec
        audio.hitDetail('release',n.lane)
      }
    }
    const buffer=await ctx.startRendering()
    let peak=0,clipped=0,songPower=0,deltaPower=0
    for(let c=0;c<2;c++){
      const mixed=buffer.getChannelData(c), src=song.getChannelData(c)
      for(let i=0;i<mixed.length;i++){
        const dry=.8*.50*src[i+start*sampleRate]
        peak=Math.max(peak,Math.abs(mixed[i]))
        if(Math.abs(mixed[i])>=1) clipped++
        songPower+=dry*dry
        deltaPower+=(mixed[i]-dry)**2
      }
    }
    return {hits,peak,clipped,relativeDifferenceDb:10*Math.log10(deltaPower/songPower)}
  })
  console.log(stats)
  assert.ok(stats.hits>100&&stats.peak<1&&stats.clipped===0&&stats.relativeDifferenceDb>-14)
  writeFileSync('artifacts/shinjuku-10/mix.json',JSON.stringify(stats,null,2))
}finally{await browser.close()}
