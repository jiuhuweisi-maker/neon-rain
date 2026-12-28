// Optional piecewise-linear phase correction (beat, cumulative milliseconds).
// Files keep musical subdivisions. Only the playback copy uses clock coordinates.
export function grid(meta){
  const {beatSec,firstBeatSec,phaseMs}=meta
  if(phaseMs){
    if(!Array.isArray(phaseMs)||phaseMs.length<2||phaseMs[0][0]!==0||phaseMs[0][1]!==0) throw Error('Invalid phase origin')
    for(const [i,[b,ms]] of phaseMs.entries()){
      if(!Number.isInteger(b)||!Number.isFinite(ms)||Math.abs(ms)>250) throw Error('Invalid phase point')
      if(i){
        const [a,prev]=phaseMs[i-1]
        if(b<=a||Math.abs(ms-prev)>(b-a)*beatSec*30) throw Error('Unsafe tempo drift')
      }
    }
  }
  function seconds(b){
    const base=firstBeatSec+b*beatSec
    if(!phaseMs||b<=0)return base
    for(let i=1;i<phaseMs.length;i++){
      const [end,ms]=phaseMs[i]
      if(b>end)continue
      const [a,prev]=phaseMs[i-1]
      return base+(prev+(ms-prev)*(b-a)/(end-a))/1000
    }
    return base+phaseMs.at(-1)[1]/1000
  }
  const clock=b=>(seconds(b)-firstBeatSec)/beatSec
  function project(notes){
    if(!phaseMs)return notes
    return notes.map(n=>{
      const at=clock(n.at)
      return {...n,at,duration:clock(n.at+n.duration)-at,
        nodes:n.nodes?.map(p=>({...p,at:clock(p.at)}))}
    })
  }
  return {seconds,project}
}
