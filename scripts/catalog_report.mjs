import {grid} from '../beat-grid.js'
import {summary} from '../tools/chart-summary.mjs'
import { densityTarget, densityReport } from '../density.js'
// Read local catalog metadata only. Never substitute estimates for measurements.
import { readFile, access } from 'node:fs/promises'
import { catalog } from '../song-catalog.js'
import { validateNotes } from '../score.js'

const read = async path => JSON.parse(await readFile('public'+path,'utf8'))
const report = []
for (const entry of catalog) {
  const {id,title,author,directory} = entry
  const row = {id,title,author:author??null,ready:false}
  report.push(row)
  if (!directory) continue
  const meta = await read(directory+'manifest.json')
  await access('public'+meta.audioUrl)
  for (const [name,diff] of [['easy','simple'],['hard','hard']]) {
    const spec = meta.charts[name]
    const {short} = await read(directory+spec.file)
    const notes=grid(meta).project(short)
    const peak = validateNotes(notes,meta.beatSec)
    if (short.length!==spec.counts.short || peak>spec.maxSimultaneousNotes ||
        (diff==='simple' && peak>1)) throw Error('Invalid '+id+' '+diff)
    row[diff] = {count:short.length,peak,summary:summary(notes,meta)}
  }
  row.hard.density = densityReport(densityTarget(meta.shortEndSec,meta.bpm,meta.strongDrumCount),row.hard.count)
  row.legacy = id==='aizo'
  Object.assign(row,{ready:true,phaseAnchors:meta.phaseMs?.length||0,chorusStartSec:meta.sections?.find(s=>s.id==="chorus")?.startSec,bpm:meta.bpm,firstBeatSec:meta.firstBeatSec,
    sourceDurationSec:meta.mastering?.sourceDurationSec??(id==='aizo'?meta.durationSec:null),
    shortEndSec:meta.shortEndSec,measuredLUFS:meta.mastering?.measuredLUFS??null})
}
console.log(JSON.stringify(report,null,2))
