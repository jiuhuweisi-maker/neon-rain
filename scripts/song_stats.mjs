import {catalog} from '../song-catalog.js'
import {readFileSync,writeFileSync} from 'node:fs'
// Build a compact index so opening the drawer never downloads 22 charts.
const stats={}
for(const {id,directory} of catalog){
 if(!directory)continue
 const read=file=>JSON.parse(readFileSync('public'+directory+file))
 const {bpm,shortEndSec,charts}=read('manifest.json')
 const row=stats[id]={bpm,seconds:Math.floor(shortEndSec)}
 for(const diff of ['easy','hard']){
   const {short}=read(charts[diff].file)
   const count=type=>short.filter(n=>n.type===type).length
   row[diff==='easy'?'simple':diff]=[short.length,count('hold')+count('slide'),count('flick'),short.filter(n=>n.chordCount===2).length/2]
 }
}
writeFileSync('song-stats.json',JSON.stringify(stats,null,2)+'\n')
