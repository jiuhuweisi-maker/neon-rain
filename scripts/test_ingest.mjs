import {mkdtempSync,writeFileSync,readFileSync,cpSync,mkdirSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {noiseClicks} from './test_clicks.mjs'

const root=mkdtempSync(join(tmpdir(),'nr-ingest-'))
const repo=resolve(import.meta.dirname,'..')
mkdirSync(join(root,'tools'))
// Copy only the CLI and its code dependencies to a throwaway catalog.
for(const path of ['package.json','song-catalog.js','score.js','audio.js','drums.js','hit-bank.js',
    'beat-grid.js','chart-engine.js','upload-chart.js','music-track.js','attack-weights.json','density.js','tools/ingest.mjs','tools/chart-summary.mjs','tools/local-audio.mjs','tools/chart_rules.json'])
  cpSync(join(repo,path),join(root,path))
const read=path=>JSON.parse(readFileSync(join(root,path)))
const write=(path,data)=>writeFileSync(join(root,path),JSON.stringify(data))
write('catalog-ready.json',[])
const wav=noiseClicks()
writeFileSync(join(root,'原件.wav'),wav)
const run=(jobs,flag,expected)=>{
  write('jobs.json',jobs)
  const res=spawnSync(process.execPath,['tools/ingest.mjs','jobs.json',...flag],{cwd:root,encoding:'utf8'})
  assert.equal(res.status,expected,res.stderr+res.stdout)
  return res.stdout.trim().split('\n').map(line=>JSON.parse(line))
}
const job={id:'light-dance',file:'原件.wav',confirmed:true,bpm:120,firstBeatSec:0,chorusStartSec:49,endBeat:130}
const [analysis]=run([job],[],0)
assert.equal(analysis.candidate.bpm,120)
assert.ok(analysis.candidate.beatSupport>.9 && analysis.candidate.energyDrops.length)
assert.deepEqual(read('catalog-ready.json'),[])
const rows=run([{...job,id:'aizo'},{...job,id:'520am',confirmed:false},{...job,id:'yuai',endBeat:119},
  {...job,id:'that-girl',file:'missing.wav'},job],['--install'],1)
assert.ok(rows.slice(0,4).every(r=>r.error&&!r.installed))
assert.deepEqual(read('catalog-ready.json'),['light-dance'])
const dir='public/audio/songs/light-dance/'
const m=read(dir+'manifest.json')
assert.equal(m.audioUrl,'/audio/songs/light-dance/light-dance.mp3')
assert.ok(existsSync(join(root,dir,'light-dance.mp3')))
assert.ok(Math.abs(m.shortEndSec-65)<.04 && Math.abs(m.mastering.measuredLUFS+14)<=.6 && m.mastering.measuredPeakDBTP<0)
assert.equal(m.hardStats.summary.onsets,m.hardStats.density.count)
assert.equal(m.hardStats.density.count,read(dir+'hard.json').short.length)
assert.equal(m.charts.easy.maxSimultaneousNotes,1)
assert.ok(m.charts.hard.maxSimultaneousNotes<=2)
assert.deepEqual(readFileSync(join(root,'原件.wav')),wav)
assert.match(run([job],['--install'],1)[0].error,/已启用/)
console.log(root,rows.at(-1),'INGEST_OK')
