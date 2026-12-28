import assert from 'node:assert/strict'
import {catalog} from '../song-catalog.js'
import {source} from '../tools/osu.mjs'
import {encode,decode,timing} from '../tools/osu-codec.mjs'

let tested=0
for(const {id,directory} of catalog) if(directory) for(const diff of ['easy','hard']){
  const base=source(id,diff)
  const text=encode(base)
  const back=decode(base,'\uFEFF'+text.replaceAll('\r\n','\n'))
  assert.equal(back.chart,base.chart)
  assert.equal(back.manifest,base.manifest)
  assert.equal(back.changes.length,0)
  const chart=JSON.parse(base.chart)
  const i=chart.short.findIndex((n,i,a)=>i>0 && n.at-a[i-1].at>.5 &&
    a[i+1]?.at-n.at>.5 && !a[i-1].duration && !n.duration)
  if (i>=0) {
    const [header,rows]=text.split('[HitObjects]\r\n')
    const items=rows.split('\r\n')
    items[i]=items[i].replace(/^(\d+,192,)(\d+)/,(_,p,v)=>p+(+v+2))
    assert.equal(decode(base,header+'[HitObjects]\r\n'+items.join('\r\n')).changes.length,1)
  }
  tested++
}
const base=source('aizo','hard')
// Keep slide codec coverage even when the current manual map has no slides.
const fixture=JSON.parse(base.chart)
const slider=fixture.short.find(n=>n.type==='hold' && n.duration>=1 && n.lane%2===0)
slider.type='slide'
slider.nodes=[{at:slider.at,lane:slider.lane},{at:slider.at+slider.duration,lane:slider.lane+1}]
base.chart=JSON.stringify(fixture)
const text=encode(base)
const orig=JSON.parse(base.chart)
const clock=timing(JSON.parse(base.manifest),'hard')
const [head,tail]=text.split('[HitObjects]\r\n')
const lines=tail.trim().split('\r\n')
function edit(i,patch) {
  const objects=lines.slice()
  const parts=objects[i].split(',')
  patch(parts)
  objects[i]=parts.join(',')
  return head+'[HitObjects]\r\n'+objects.filter(Boolean).join('\r\n')+'\r\n'
}
function changed(i,patch) {
  const edited=edit(i,patch)
  const out=decode(base,edited)
  const chart=JSON.parse(out.chart)
  assert.equal(out.changes.length,1)
  assert.equal(chart.short.length,orig.short.length)
  assert.deepEqual(chart.full,orig.full)
  assert.deepEqual(chart.short.filter((_,j)=>j!==i),orig.short.filter((_,j)=>j!==i))
  assert.equal(encode({...base,...out}),edited)
  return chart.short[i]
}
const first=changed(0,p=>{p[0]='192';p[2]=String(+p[2]+10)})
assert.equal(first.key,'F')
assert.equal(Math.round(clock.ms(first.at)),+lines[0].split(',')[2]+10)
for(const type of ['hold','slide']){
  const i=orig.short.findIndex(n=>n.type===type && n.duration>=1)
  const note=changed(i,p=>{p[5]=p[5].replace(/^\d+/,v=>String(+v-12))})
  assert.equal(note.type,type)
  assert.equal(note.at,orig.short[i].at)
  if(note.nodes)assert.equal(note.nodes.at(-1).at,note.at+note.duration)
}
const flick=orig.short.findIndex(n=>n.type==='flick')
assert.equal(changed(flick,p=>{p[2]=String(+p[2]+3)}).type,'flick')
assert.throws(()=>decode(base,edit(0,p=>p.splice(0))),/增删/)
assert.throws(()=>decode(base,text+lines[0]),/重叠/)
assert.throws(()=>decode(base,text.replace('Mode: 3','Mode: 0')),/4K/)
assert.throws(()=>decode(base,text.replace('[TimingPoints]','[TimingPoints]\r\n0,500,4,1,0,70,1,0')),/红线/)
assert.throws(()=>decode(base,edit(0,p=>{p[2]=String(+lines[1].split(',')[2]-10)})),/间距|冲突/)
const slide=orig.short.findIndex(n=>n.type==='slide')
assert.throws(()=>decode(base,edit(slide,p=>{p[0]=orig.short[slide].lane%2?'64':'448'})),/越界/)
console.log('OSU_OK',tested,'byte-identical round trips, manual edits and rejection paths')

