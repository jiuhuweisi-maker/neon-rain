import {summary} from './chart-summary.mjs'
import {grid} from '../beat-grid.js'
import {KEYS, validateNotes} from '../score.js'
import rules from './chart_rules.json' with {type:'json'}

function check(ok, msg) { if (!ok) throw Error(msg) }

export function timing(meta, diff) {
  const phaseMs = meta.charts[diff].shortPhaseMs ?? meta.phaseMs
  const {seconds,project} = grid({...meta,phaseMs})
  const ms = b => seconds(b)*1000
  const anchors = phaseMs?.map(([b])=>b) ?? [0]
  const points = anchors.map((b,i)=>{
    const next=anchors[i+1] ?? b+1
    return {b,time:ms(b),len:(ms(next)-ms(b))/(next-b)}
  })
  function beat(time) {
    const p=points.findLast(v=>v.time<=time) ?? points[0]
    const b=p.b+(time-p.time)/p.len
    // Recover an exact subdivision only when it serializes to this very millisecond.
    const q=Math.round(b*12)/12
    return Math.round(ms(q))===time ? q : b
  }
  return {ms,beat,points,project}
}

function objects(notes,clock) {
  const out=notes.map((n,id)=>({
    id,lane:n.lane,time:Math.round(clock.ms(n.at)),
    end:n.duration ? Math.round(clock.ms(n.at+n.duration)) : null
  }))
  check(new Set(out.map(key)).size===out.length,'整数毫秒无法区分同轨重叠起音')
  return out
}
const key = o=>o.time+'/'+o.lane
const clean = s=>String(s).replace(/[\r\n]/g,' ')

export function encode(base) {
  const {id,diff}=base, meta=JSON.parse(base.manifest)
  const clock=timing(meta,diff)
  const lines=objects(JSON.parse(base.chart).short,clock).map(({lane,time,end})=>
    [64+128*lane,192,time,end===null?1:128,0,(end===null?'':end+':')+'0:0:0:0:'].join(','))
  const red=clock.points.map(p=>[+p.time.toFixed(6),+p.len.toFixed(9),4,1,0,70,1,0].join(','))
  return [
    'osu file format v14','','[General]','AudioFilename: '+meta.audioUrl.split('/').at(-1),
    'AudioLeadIn: 0','PreviewTime: 25000','SampleSet: Normal','Mode: 3','',
    '[Editor]','BeatDivisor: 4','GridSize: 4','',
    '[Metadata]','Title:'+clean(meta.title),'Artist:Neon Rain','Creator:Neon Rain',
    'Version:'+id+'-'+diff+'-4K','Tags:neonrain_'+id+'_'+diff,'BeatmapID:0','BeatmapSetID:-1','',
    '[Difficulty]','HPDrainRate:5','CircleSize:4','OverallDifficulty:8','ApproachRate:5',
    'SliderMultiplier:1.4','SliderTickRate:1','','[Events]','','[TimingPoints]',...red,
    '','[HitObjects]',...lines,''
  ].join('\r\n')
}

function parse(text) {
  const info=new Map(), notes=[], red=[]
  let section=''
  check(/^osu file format v(?:14|128)\s/.test(text.trimStart()),'需要 osu! v14 或 lazer v128 文件')
  for (const [i,raw] of text.split(/\r?\n/).entries()) {
    const line=raw.trim()
    if (!line || line.startsWith('//')) continue
    if (line.startsWith('[')) { section=line; continue }
    if (['[General]','[Difficulty]','[Metadata]'].includes(section)) {
      const k=line.indexOf(':')
      if(k>=0) info.set(line.slice(0,k).trim(),line.slice(k+1).trim())
    } else if(section==='[TimingPoints]') {
      const a=line.split(',')
      if (a[6]?.trim()==='1') red.push([Number(a[0]),Number(a[1])])
    } else if(section==='[HitObjects]') {
      const a=line.split(','), x=Number(a[0]),time=Number(a[2]),type=Number(a[3])
      const err='第 '+(i+1)+' 行对象不合法或不支持'
      check(a.length>=5 && [a[0],a[2],a[3]].every(v=>v.trim()!=='') &&
        Number.isInteger(x) && x>=0 && x<=512 && Number.isSafeInteger(time) && time>=0 &&
        Number.isInteger(type) && type>=0 && type<=255 && [1,128].includes(type&139),err)
      const end=type&128 ? Number(a[5]?.split(':')[0]) : null
      check(end===null || (Number.isSafeInteger(end) && end>time),err)
      notes.push({time,lane:Math.min(3,Math.floor(x/128)),end})
    }
  }
  check(+info.get('Mode')===3 && +info.get('CircleSize')===4,'只接受 osu!mania 4K')
  check(new Set(notes.map(key)).size===notes.length,'有同轨同时起音，请先消除重叠')
  return {info,red,notes:notes.sort((a,b)=>a.time-b.time || a.lane-b.lane)}
}

// Never infer additions, deletions or the identity of an ambiguous special note.
function pair(original,edited) {
  check(original.length===edited.length,'原稿锁定：原有 '+original.length+' 键，收到 '+edited.length+' 键。请检查增删。')
  const left=new Map(original.map(o=>[key(o),o]))
  const right=new Map(edited.map(o=>[key(o),o]))
  const pairs=[]
  function link(a,b) {
    pairs.push([a,b])
    left.delete(key(a)); right.delete(key(b))
  }
  for(const [k,a] of left) if(right.has(k)) link(a,right.get(k))
  for(const a of left.values()){
    const at=o=>o.time===a.time
    const candidates=[...right.values()].filter(at)
    if(candidates.length===1 && [...left.values()].filter(at).length===1) link(a,candidates[0])
  }
  // A stretch of lane moves may replace both sides of a chord.
  for(const a of left.values()){
    const at=o=>o.time===a.time
    const aa=[...left.values()].filter(at), bb=[...right.values()].filter(at)
    if(aa.length===2 && bb.length===2) {
      for(const o of aa) {
        const other=bb.find(v=>(o.lane>>1)===(v.lane>>1))
        check(other && right.has(key(other)),'双押分手不明确：'+a.time+' ms')
        link(o,other)
      }
    }
  }
  for (const a of left.values()) {
    const occupied=original.filter(v=>v.lane===a.lane && !left.has(key(v)))
    const min=occupied.findLast(v=>v.time<a.time)?.time ?? -1
    const max=occupied.find(v=>v.time>a.time)?.time ?? Infinity
    const between=v=>v.lane===a.lane && v.time>min && v.time<max
    const aa=[...left.values()].filter(between),bb=[...right.values()].filter(between)
    if(aa.length===bb.length) aa.forEach((o,i)=>link(o,bb[i]))
  }
  if(left.size===1 && right.size===1) link([...left.values()][0],[...right.values()][0])
  check(!left.size,'无法唯一对应改动的按键，请分次调整时间和轨道。首处 '+left.keys().next().value)
  return pairs
}

export function decode(base,text) {
  const {diff,id}=base, meta=JSON.parse(base.manifest), pack=JSON.parse(base.chart)
  const clock=timing(meta,diff)
  const {info,red,notes}=parse(text)
  check(info.get('AudioFilename')===meta.audioUrl.split('/').at(-1),'音频文件名与原稿不一致')
  const tag=info.get('Tags')?.split(/\s+/).find(v=>v.startsWith('neonrain_'))
  check(!tag || tag==='neonrain_'+id+'_'+diff,'曲目或难度标记不一致')
  check(red.length===clock.points.length && clock.points.every(({time,len},i)=>
    Math.abs(red[i][0]-time)<=1.01 && Math.abs(red[i][1]-len)<.001),'BPM 或红线已修改。为保护原稿，请恢复导出时的红线。')
  const pairs=pair(objects(pack.short,clock),notes)
  const previous = Map.groupBy(pack.short,n=>n.at)
  const changes=[]
  for (const [old,edit] of pairs) {
    if (old.time===edit.time && old.lane===edit.lane && old.end===edit.end) continue
    const n=pack.short[old.id], from=n.at, length=n.duration||0
    const at=edit.time===old.time ? from : clock.beat(edit.time)
    const end=edit.end===null ? at : edit.end===old.end ? from+length : clock.beat(edit.end)
    check((old.end===null)===(edit.end===null),'原稿锁定：不能改变点按/长按类型，位置 '+old.time+' ms')
    check(end>=at,'长条结束时间错误')
    if (n.nodes) {
      const delta=edit.lane-n.lane
      for(const pt of n.nodes) {
        pt.lane+=delta
        check(pt.lane>=0 && pt.lane<4 && (pt.lane>>1)===(edit.lane>>1),'滑条平移后越界或跨手：'+edit.time+' ms')
        if(edit.time!==old.time || edit.end!==old.end)
          pt.at=at+(pt.at-from)/length*(end-at)
      }
    }
    if (n.gridAt!==undefined && edit.time!==old.time) n.gridAt=at
    if (n.key!==undefined) n.key=KEYS[edit.lane]
    n.lane=edit.lane
    n.at=at
    if (length && (old.end!==edit.end || old.time!==edit.time)) n.duration=end-at
    if(n.section && old.time!==edit.time) {
      const part=meta.sections?.find(s=>edit.time>=s.startSec*1000 && edit.time<s.endSec*1000)
      if(part) n.section=part.id
    }
    changes.push({index:old.id,from:old,to:edit})
  }
  if (!changes.length) return {chart:base.chart,manifest:base.manifest,changes}
  pack.short.sort((a,b)=>a.at-b.at || a.lane-b.lane)
  const byBeat=Map.groupBy(pack.short,n=>n.at)
  let nextId=Math.max(0,...pack.short.map(n=>n.chordId||0))
  for(const [at,group] of byBeat){
    const before=previous.get(at)
    if(before?.length===group.length && group.every(n=>before.includes(n))) continue
    const chord=group.length===2
    const cid=chord ? ++nextId : 0
    for(const n of group) {
      if(n.chordCount!==undefined || chord) n.chordCount=group.length
      if(n.chordId!==undefined || chord) n.chordId=cid
    }
  }
  const projected=clock.project(pack.short)
  validateNotes(pack.short,meta.beatSec)
  const peak=validateNotes(projected,meta.beatSec)
  audit(projected,meta,diff,id,clock.project(JSON.parse(base.chart).short))
  const spec=meta.charts[diff]
  spec.maxSimultaneousNotes=peak
  meta.maxSimultaneousNotes=Math.max(...Object.values(meta.charts).map(s=>s.maxSimultaneousNotes))
  if (pack.load) {
    pack.load=[0,0]
    for (const note of pack.short) pack.load[note.lane>>1]++
    if(diff==='hard' && meta.hardStats) {
      meta.hardStats.load=pack.load
      meta.hardStats.summary=summary(projected,meta)
    }
  }
  const back=objects(pack.short,clock)
  check(notes.every((n,i)=>key(n)===key(back[i]) && n.end===back[i].end),'毫秒回读不一致，已取消')
  return {chart:JSON.stringify(pack),manifest:JSON.stringify(meta,null,2)+'\n',changes}
}

function audit(notes,meta,diff,id,original) {
  // Preserve only existing, unchanged two-finger stair rolls. New or moved
  // objects must still satisfy the ordinary hand and lane limits.
  const unchanged=new Set(original.map(n=>[n.at,n.lane,n.duration].join('/')))
  const previous=[null,null]
  const r=rules.hardConstraints
  const released=[-Infinity,-Infinity,-Infinity,-Infinity],hands=[-Infinity,-Infinity]
  let last=-Infinity
  for(const n of notes) {
    const t=1000*(meta.firstBeatSec+n.at*meta.beatSec), end=t+n.duration*meta.beatSec*1000
    const hand=n.lane>>1
    const fail=why=>why+'，位置 '+Math.round(t)+' ms，'+KEYS[n.lane]
    check(t>=0 && end<=(meta.shortEndSec-r.outroMarginSec)*1000+1e-6,fail('超出短版时长'))
    check(!n.duration || end-t>=r.minHoldMs-1e-6,fail('长条太短'))
    check((t===last && diff==='hard') || t-last>=r.minNonChordGapMs-1e-6,fail('起音间距不足'))
    const signature=[n.at,n.lane,n.duration].join('/')
    const retained=id==='aizo' && diff==='hard' && unchanged.has(previous[hand]) && unchanged.has(signature)
    check(t>=hands[hand]-1e-6 || retained,fail('同手冲突'))
    previous[hand]=signature
    for(const l of new Set([n.lane,...(n.nodes||[]).map(p=>p.lane)])){
      check(t-released[l]>=r.minSameLaneReleaseGapMs-1e-6,fail('轨道释放间距不足'))
      released[l]=end
    }
    hands[hand]=Math.max(end,t+r.minSameHandStepMs)
    if(id==='aizo' && diff==='hard') hands[hand]=Math.max(hands[hand],end+r.minSameHandStepMs)
    last=t
  }
}

