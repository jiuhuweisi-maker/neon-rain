// Aggregate only our own generated / bundled 4K short charts.
// Do not emit timing, lane sequences or individual note data.
export function summary(notes,meta){
  const types={tap:0,hold:0,slide:0,flick:0}, hands=[0,0]
  const times=new Map(), patterns=new Set()
  const blocks=Array.from({length:Math.floor(meta.shortEndSec/7)},()=>0)
  for(const n of notes){
    if(!Object.hasOwn(types,n.type??'tap')) throw Error('Unsupported note type')
    types[n.type??'tap']++
    hands[n.lane>>1]++
    times.set(n.at,(times.get(n.at)||0)+1)
    const block=Math.floor((meta.firstBeatSec+n.at*meta.beatSec)/7)
    if(block<blocks.length) blocks[block]++
    if(n.pattern) patterns.add(n.pattern)
  }
  const pct=(n,total)=>Number((100*n/total).toFixed(2))
  return {onsets:notes.length,onsetsPerSecond:Number((notes.length/meta.shortEndSec).toFixed(2)),
    handPct:hands.map(n=>pct(n,notes.length)),
    typePct:Object.fromEntries(Object.entries(types).map(([k,v])=>[k,pct(v,notes.length)])),
    chordMomentPct:pct([...times.values()].filter(n=>n===2).length,times.size),
    patternCategories:patterns.size||null,
    complete7sBlocks:blocks.length?{count:blocks.length,min:Math.min(...blocks),max:Math.max(...blocks)}:null}
}
