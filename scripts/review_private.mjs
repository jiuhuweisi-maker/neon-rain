import {grid} from '../beat-grid.js'
import {decode} from '../tools/local-audio.mjs'
import {summary} from '../tools/chart-summary.mjs'
import {arrange} from '../chart-engine.js'
import {validateNotes} from '../score.js'
import {readFileSync,writeFileSync} from 'node:fs'
const read=p=>JSON.parse(readFileSync(p))
const save=(p,x)=>writeFileSync(p,JSON.stringify(x,null,2)+'\n')
for(const id of read('catalog-ready.json')){
 if(process.argv.some(arg=>arg.startsWith('--only=')) && !process.argv.includes('--only='+id))continue
 const dir='public/audio/songs/'+id+'/'
 const meta=read(dir+'manifest.json')
 const {flux}=decode(dir+id+'.mp3')
 const pack=arrange(meta,flux,'hard')
 const {short}=pack
 const peak=validateNotes(short,meta.beatSec)
 console.log(id,short.length,peak,pack.patterns,pack.load)
 if(process.argv.includes('--write')){
  meta.previewOnly=true
  meta.charts.hard.counts.short=short.length
  meta.maxSimultaneousNotes=meta.charts.hard.maxSimultaneousNotes=peak
  meta.hardStats={...pack.report,patterns:pack.patterns,load:pack.load,summary:summary(grid(meta).project(short),meta)}
  save(dir+'hard.json',pack)
  save(dir+'manifest.json',meta)
 }
}
