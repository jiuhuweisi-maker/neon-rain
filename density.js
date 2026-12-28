import rules from './tools/chart_rules.json' with { type:'json' }

const {shortDensity:cfg,targetRatios} = rules.difficulties.hard
export function densityTarget(seconds, bpm, strongDrums=0) {
  if (!(seconds>0 && Number.isFinite(seconds) && bpm>0 && Number.isFinite(bpm)))
    throw Error('缺少有效时长或 BPM')
  const [start,end] = cfg.standardSeconds
  const standard = seconds>=start && seconds<=end
  const [low,high] = targetRatios.avgNpsRange
  const min = Math.max(Math.ceil(seconds*low),standard?cfg.standardOnsets[0]:0)
  const max = Math.min(Math.floor(seconds*high),standard?cfg.standardOnsets[1]:Infinity)
  const fast = bpm>=cfg.fastBpm && strongDrums/seconds>=cfg.strongDrumsPerSecond
  const gentle = seconds<start || bpm<=cfg.slowBpm
  const preferred = gentle ? min : fast ? max : Math.round((min+max)/2)
  const preferredMin = standard && fast ? Math.max(min,cfg.fastDrumMinOnsets) : min
  return {seconds,min,max,preferredMin,preferred}
}

export function densityReport(target,count) {
  const {min,max,seconds,preferredMin} = target
  return {...target,count,nps:count/seconds,shortfall:Math.max(0,min-count),
    excess:Math.max(0,count-max),preferredShortfall:Math.max(0,preferredMin-count),
    inRange:count>=min && count<=max}
}
