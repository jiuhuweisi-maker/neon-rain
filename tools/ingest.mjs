import {grid} from '../beat-grid.js'
import {summary} from './chart-summary.mjs'
// node tools/ingest.mjs jobs.json [--install]
// Without --install this is a read-only scan. All cuts need human sign-off.
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,renameSync,existsSync,rmSync} from 'node:fs'
import {resolve,dirname,join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {catalog} from '../song-catalog.js'
import {arrange} from '../chart-engine.js'
import {validateNotes} from '../score.js'
import {scan,decode,master} from './local-audio.mjs'
import rules from '../tools/chart_rules.json' with {type:'json'}

const root=resolve(import.meta.dirname,'..')
const registry=join(root,'catalog-ready.json')
const read=file=>JSON.parse(readFileSync(file,'utf8'))
const write=(file,data)=>writeFileSync(file,JSON.stringify(data,null,2)+'\n',{flag:'wx'})
const [config,flag,...extra]=process.argv.slice(2)
if(!config || (flag && flag!=='--install') || extra.length) throw Error('node tools/ingest.mjs jobs.json [--install]')
const jobs=read(config)
if(!Array.isArray(jobs) || !jobs.length) throw Error('需要非空 JSON 数组')

function review(job,source) {
  const {bpm,firstBeatSec,chorusStartSec,endSec,endBeat}=job
  if((job.confirmed!==true && !(job.previewOnly===true && job.gridReviewed===true)) || !Number.isFinite(bpm) || bpm<70 || bpm>220 ||
      !Number.isFinite(firstBeatSec) || firstBeatSec<0 || firstBeatSec>=source.sourceDurationSec)
    throw Error('请核对速度、首拍和段落后设置 confirmed')
  const beatSec=60/bpm
  if((endBeat==null)===(endSec==null)) throw Error('结束秒或拍号二选一')
  if(endSec!=null && !Number.isFinite(endSec)) throw Error('结束秒无效')
  const beat=endBeat??Math.round((endSec-firstBeatSec)/beatSec)
  if(job.phaseMs && endBeat==null) throw Error('分段拍格必须标明结束拍号')
  const end=grid({...job,beatSec}).seconds(beat)
  if(!Number.isInteger(beat) || beat<=0 || (endSec!=null && Math.abs(end-endSec)>.045) ||
      end<=60 || end>source.sourceDurationSec || !Number.isFinite(chorusStartSec) ||
      chorusStartSec<0 || chorusStartSec>=end) throw Error('结束点须在一分钟之后、音频内且贴合整数拍，需标明副歌起点')
  if(job.gridStartBeat!=null && (!Number.isInteger(job.gridStartBeat)||job.gridStartBeat<0||job.gridStartBeat>=beat)) throw Error('无效起谱拍')
  return {beatSec,bpm,firstBeatSec,end,chorusStartSec}
}

function install(entry,file,job,source) {
  const {id,title,author}=entry
  const {beatSec,bpm,firstBeatSec,end,chorusStartSec}=review(job,source)
  const parent=join(root,'public/audio/songs'),dest=join(parent,id)
  if(existsSync(dest) || read(registry).includes(id)) throw Error('目标已存在，拒绝覆盖')
  mkdirSync(parent,{recursive:true})
  const staging=mkdtempSync(join(root,'.ingest-'))
  try {
    const name=id+'.mp3',out=join(staging,name)
    const measured=master(file,out,end,beatSec)
    const {durationSec,flux,energy1Hz}=decode(out)
    if(Math.abs(durationSec-end)>.04) throw Error('成品时长不匹配')
    const meta={previewOnly:job.previewOnly===true,gridStartBeat:job.gridStartBeat,phaseMs:job.phaseMs,version:1,rulesVersion:rules.version,title,author,bpm,beatSec,firstBeatSec,
      audioUrl:'/audio/songs/'+id+'/'+name,durationSec,shortEndSec:durationSec,energy1Hz,
      totalBeatsShort:(durationSec-firstBeatSec)/beatSec,charts:{},maxSimultaneousNotes:0,
      mastering:{...source,...measured,[job.previewOnly===true?'candidateEndSec':'confirmedEndSec']:end},
      sections:[{id:'verse',startSec:0,endSec:chorusStartSec},{id:'chorus',startSec:chorusStartSec,endSec:durationSec}]}
    for(const diff of ['simple','hard']){
      const pack=arrange(meta,flux,diff)
      const chartFile=diff+'.json'
      write(join(staging,chartFile),pack)
      const {short}=read(join(staging,chartFile))
      const peak=validateNotes(short,beatSec)
      if(diff==='simple' && peak!==1) throw Error('简单谱面重叠')
      meta.maxSimultaneousNotes=Math.max(meta.maxSimultaneousNotes,peak)
      meta.charts[diff==='simple'?'easy':'hard']={file:chartFile,counts:{short:short.length},maxSimultaneousNotes:peak}
      if(diff==='hard') meta.hardStats={...pack.report,patterns:pack.patterns,load:pack.load,summary:summary(grid(meta).project(short),meta)}
    }
    write(join(staging,'manifest.json'),meta)
    const ready=read(registry)
    const next=join(root,'.ready-'+randomUUID()+'.json')
    write(next,[...ready,id])
    try {
      renameSync(staging,dest)
      renameSync(next,registry)
    } finally {rmSync(next,{force:true})}
    return {ready:true,shortEndSec:durationSec,bpm,firstBeatSec,...measured,charts:meta.charts,hard:meta.hardStats}
  } finally {rmSync(staging,{recursive:true,force:true})}
}

for(const job of jobs) {
  const result={id:job?.id,installed:false}
  try {
    const entry=catalog.find(e=>e.id===job?.id)
    if(!entry || entry.id==='aizo' || entry.directory) throw Error('未知或已启用的曲目')
    const file=resolve(dirname(config),job.file)
    const source=scan(file)
    Object.assign(result,source)
    if(flag) Object.assign(result,install(entry,file,job,source),{installed:true})
  } catch(error) {
    result.error=error.message
    process.exitCode=1
  }
  console.log(JSON.stringify(result))
}
