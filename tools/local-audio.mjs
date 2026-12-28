import { spawnSync } from 'node:child_process'
import { statSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { envelope, tempo } from '../chart-engine.js'

const formats = new Map(Object.entries({'.wav':'wav','.mp3':'mp3','.flac':'flac','.ogg':'ogg','.m4a':'mov'}))
const rate = 22050
function run(file, options) {
  const format = formats.get(extname(file).toLowerCase())
  if (!format || !statSync(file).isFile()) throw Error('需要本地 WAV / MP3 / FLAC / OGG / M4A 文件')
  const result = spawnSync('ffmpeg',['-nostdin','-hide_banner','-v','info','-n',
    '-protocol_whitelist','file','-f',format,'-i',resolve(file),'-map','0:a:0','-vn','-sn','-dn',
    '-map_metadata','-1','-map_chapters','-1',...options],{maxBuffer:128*1024**2,timeout:180000})
  if (result.error) throw result.error
  if (result.status!==0) throw Error(result.stderr.toString().slice(-450))
  return result
}

export function decode(file) {
  const buf=run(file,['-t','601','-ar',String(rate),'-ac','1','-f','f32le','pipe:1']).stdout
  const pcm=new Float32Array(buf.buffer,buf.byteOffset,buf.byteLength/4)
  if (pcm.length>600*rate || pcm.length<=60*rate) throw Error('原件必须长于 60 秒且不超过 10 分钟')
  return {...envelope(pcm,rate),durationSec:pcm.length/rate}
}

const norm='loudnorm=I=-14:TP=-2:LRA=11'
function measure(file, prefix='') {
  const text=run(file,['-af',prefix+norm+':print_format=json','-f','null','-']).stderr.toString()
  const values=JSON.parse(text.slice(text.lastIndexOf('{'),text.lastIndexOf('}')+1))
  for(const key of ['input_i','input_tp','input_lra','input_thresh','target_offset'])
    if(!Number.isFinite(Number(values[key]))) throw Error('响度测量无效')
  return values
}

export function scan(file) {
  const {flux,energy1Hz,durationSec}=decode(file)
  const {input_i,input_tp}=measure(file)
  const beat=tempo(flux)
  // Fraction of predicted beats with a salient transient within 35 ms.
  const threshold=2*flux.reduce((sum,v)=>sum+v,0)/flux.length
  let hits=0,total=0
  for(let t=beat.firstBeatSec;t<durationSec;t+=beat.beatSec) {
    const i=Math.round(t*200)
    if(Math.max(...flux.slice(Math.max(0,i-7),i+8))>threshold) hits++
    total++
  }
  const ends=[]
  const mean=a=>a.reduce((s,x)=>s+x,0)/a.length
  for(let i=61;i+3<energy1Hz.length;i++){
    const before=mean(energy1Hz.slice(i-4,i)), after=mean(energy1Hz.slice(i,i+4))
    if(before>.2 && after<before*.72 && i-(ends.at(-1)?.atSec??0)>=4)
      ends.push({atSec:i,relativeDrop:1-after/before})
  }
  return {sourceDurationSec:durationSec,sourceLUFS:Number(input_i),sourcePeakDBTP:Number(input_tp),
    candidate:{...beat,beatSupport:hits/total,energyDrops:ends}}
}

export function master(file,out,end,beatSec) {
  const fade=Math.min(2,beatSec*3)
  const cut='atrim=end='+end+',asetpts=PTS-STARTPTS,afade=t=out:st='+(end-fade)+':d='+fade+','
  const first=measure(file,cut)
  const second=norm+':linear=true:measured_I='+first.input_i+':measured_TP='+first.input_tp+
    ':measured_LRA='+first.input_lra+':measured_thresh='+first.input_thresh+':offset='+first.target_offset
  run(file,['-af',cut+second,'-ar','44100','-c:a','libmp3lame','-b:a','192k',out])
  // Measure the encoded delivery file, not loudnorm's pre-encoder estimate.
  const final=measure(out)
  const stats={fadeSec:fade,cutLUFS:Number(first.input_i),measuredLUFS:Number(final.input_i),
    measuredPeakDBTP:Number(final.input_tp)}
  if(Math.abs(stats.measuredLUFS+14)>.6 || stats.measuredPeakDBTP>=0)
    throw Error('成品响度或真峰值超限 '+JSON.stringify(stats))
  return stats
}
