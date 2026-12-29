import weights from './attack-weights.json' with { type:'json' }
import {evidence, track} from './music-track.js'
import rules from './tools/chart_rules.json' with {type:'json'}

const limits=rules.hardConstraints
const fps=100
const maxIn=(a,i,w)=>Math.max(0,...a.subarray(Math.max(0,i-w),i+w+1))

// Tiny 72 -> 16 -> 2 regressor. Targets are onset strengths from separated
// voice / accompaniment, not pitches or timestamps. Context is +/- 50 ms.
function estimate(bands,i,hidden){
  const [input,bias,output,offset]=weights
  for(let j=0;j<hidden.length;j++){
    const w=input[j]
    let sum=bias[j]
    for(let k=0;k<24;k++){
      const a=bands[k]
      sum+=w[k]*(a[i-5]||0)+w[k+24]*a[i]+w[k+48]*(a[i+5]||0)
    }
    hidden[j]=Math.max(0,sum)
  }
  let voice=offset[0],drum=offset[1]
  for(let k=0;k<hidden.length;k++){
    voice+=output[0][k]*hidden[k]
    drum+=output[1][k]*hidden[k]
  }
  return [voice,drum]
}

// Beats are search windows, never a reason to insert a note. Refine each
// attack separately and store its actual clock position for both game modes.
function candidates(features,frames,period){
  const {drum,voice,flux,tone,pitch}=features
  const hits=new Map(),hidden=new Float32Array(16)
  let floor=.3
  for(let q=0;q<frames.length*4;q++){
    const b=q>>2, f=(q%4)/4
    const expected=frames[b]+f*((frames[b+1]??frames[b]+period)-frames[b])
    const radius=Math.min(5,Math.floor(period*.112))
    let pos=-1,best=0
    for(let i=Math.max(1,Math.round(expected)-radius);i<=Math.min(flux.length-2,Math.round(expected)+radius);i++){
      const rise=flux[i]-.5*(flux[i-2]||0)-.5*(flux[i+2]||0)
      const strength=.7*flux[i]+.3*Math.max(drum[i],voice[i])+.48*rise
      const score=strength*(1-.05*Math.abs(i-expected))
      if(score>best && flux[i]>=flux[i-1] && flux[i]>=flux[i+1]){pos=i;best=score}
    }
    if(pos<0)continue
    const [sing,beat]=estimate(features.bands,pos,hidden)
    const d=1.45*beat+.30*maxIn(drum,pos,1), v=2.6*sing+.32*maxIn(voice,pos,2)
    const percussion=d>=.72 && (d>v*.83 || d>1.22)
    const vocal=!percussion && v>.59 && sing>.11 && tone[pos+5]>.28
    const level=Math.max(d,flux[pos],v*.78)
    const threshold=Math.max(.35,Math.min(1.1,floor))
    floor+=.08*(Math.min(level,2)-floor)
    if(flux[pos]<.15 || (flux[pos]<.84 && Math.max(beat,sing)<.32 && flux[pos]-.5*((flux[pos-2]||0)+(flux[pos+2]||0))<.21) || level<threshold*(q%2?1.12:q%4 ? .66 : .45))continue
    if(!percussion && !vocal && flux[pos]<.6)continue
    const sustained=vocal && [5,10,15,20].every(dt=>tone[pos+dt]>.44)
    hits.set(q,{q,time:pos/fps,d,level,sustained,pitch:pitch[pos+4],
      source:percussion?'drums':vocal?'vocals':'other'})
  }
  return hits
}

// Permit only short runs with consecutive independent drum attacks.
// A quiet gap, a lone sixteenth or a sustained vowel cannot start a roll.
function rolls(hits,period){
  const allowed=new Set()
  if(period/4<.082)return allowed
  let next=0
  for(const [q,h] of hits){
    if(q%2 || q<next || h.source!=='drums')continue
    const seq=Array.from({length:5},(_,j)=>hits.get(q+j))
    if(!seq.every((x,j)=>x?.source==='drums' && x.d>.88 &&
        (!j || Math.abs(x.time-seq[j-1].time-period/4)<.035)))continue
    if(seq[1].d+seq[3].d<2.1)continue
    for(const x of seq)allowed.add(x.q)
    next=q+16
  }
  return allowed
}

function write(hits,meta,hard){
  const {beatSec,firstBeatSec,durationSec}=meta
  const bursts=hard?rolls(hits,beatSec):new Set()
  const notes=[],load=[0,0],free=[0,0]
  let last=-1,hand=1,prevPitch=0,lastHeavy=-2,lastHold=-2,chords=0
  const inner=[0,1]
  for(const [q,h] of hits){
    const t=h.time, gap=t-last, roll=bursts.has(q)
    if(t<limits.introSilenceSec || t>durationSec-limits.outroMarginSec)continue
    if((!hard && q%4) || (q%2 && !roll))continue
    if(gap<(hard?(roll ? .078 : .135):.255))continue
    if(!hard && t<Math.max(...free))continue
    if(hard && !roll && q%4 && h.source==='other' && h.level<1.05)continue
    const at=(t-firstBeatSec)/beatSec
    const ready=side=>free[side]<=t
    const heavy=hard && !roll && q%4===0 && t-lastHeavy>.92 && gap>.15 &&
      h.source==='drums' && h.d>1.01 && (chords+1)*8<=notes.length+8 && !bursts.has(q+2)
    if(heavy && ready(0) && ready(1)){
      const left=chords++%2
      for(const lane of [left,3-left]){
        notes.push({at,lane,type:'tap',duration:0,source:h.source,chordId:chords,chordCount:2,pattern:'chord'})
        load[lane>>1]++
      }
      free.fill(t+.12)
      lastHeavy=last=t
      inner.fill(1-left)
      continue
    }
    let side=1-hand
    if(!roll && gap>.23 && Math.abs(load[0]-load[1])>2)side=Number(load[0]>load[1])
    if(!ready(side))side=1-side
    if(!ready(side) || (roll && side===hand && gap<.15))continue
    if(h.pitch && prevPitch && !roll && gap>.2 && h.source==='vocals')
      inner[side]=Number((h.pitch>prevPitch)!==Boolean(side))
    let lane=side?3-inner[1]:inner[0]
    if(notes.at(-1)?.lane===lane)lane^=1
    inner[side]^=1
    const note={at,lane,type:'tap',duration:0,source:h.source,pattern:roll?'roll':h.source}
    if(!roll && h.sustained && t-lastHold>1.45 && q%4===0 && t+beatSec<durationSec-.35 &&
       ![1,2,3,4].some(j=>bursts.has(q+j))){
      note.type='hold'
      note.duration=.75
      lastHold=t
    }else if(hard && !roll && !heavy && t-lastHeavy>1.14 && h.level>1.12 &&
        gap>.17 && !bursts.has(q+2) && (q%4===2 || !hits.has(q+2))){
      note.type='flick'
      lastHeavy=t
    }
    free[side]=t+note.duration*beatSec+.12
    hand=side
    prevPitch=h.pitch
    load[side]++
    last=t
    notes.push(note)
  }
  if(notes.length<4)throw Error('可识别的节拍太少，请换一段节奏更清晰的音频')
  return {short:notes,load}
}

export function transcribe(pcm,rate,energy1Hz){
  const f=evidence(pcm,rate)
  const {frames,...clock}=track(f.pulse)
  const hits=candidates(f,frames,clock.beatSec*fps)
  const durationSec=pcm.length/rate
  const meta={...clock,version:1,durationSec,shortEndSec:durationSec,energy1Hz,
    totalBeatsShort:(durationSec-clock.firstBeatSec)/clock.beatSec,
    maxSimultaneousNotes:2,sections:[]}
  const blocks=new Float32Array(Math.ceil(durationSec/4))
  for(const h of hits.values())if(!(h.q%2))blocks[Math.floor(h.time/4)]+=Math.min(2,h.d)
  const avg=blocks.reduce((a,b)=>a+b,0)/blocks.length
  blocks.forEach((s,i)=>meta.sections.push({startSec:4*i,endSec:Math.min(4*i+4,durationSec),
    id:i>=2 && s>avg*1.12?'chorus':'verse'}))
  return {meta,charts:{simple:write(hits,meta,false),hard:write(hits,meta,true)}}
}
