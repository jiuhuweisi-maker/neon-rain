// Read-only audio timeline. A preview cut or an energy estimate isn't a cue.
const ease=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)}
export function stageCue(meta,sec,playing,original){
 const section=meta.sections?.find(s=>sec>=s.startSec && sec<s.endSec)
 const hot=!!(playing && section && (original || section.confirmed===true) &&
   /^(chorus|drop)/.test(section.id))
 const beat=(sec-meta.firstBeatSec)/meta.beatSec
 if(!hot)return {hot,beat,level:0}
 const i=Math.floor(sec),e=meta.energy1Hz
 const power=(e?.[i]||0)*(1-(sec-i))+(e?.[i+1]||0)*(sec-i)
 const edge=Math.min(sec-section.startSec,section.endSec-sec)
 return {hot,beat,level:ease(edge/(meta.beatSec*2))*(.62+.38*Math.min(1,power))}
}
