// Dev-only. No global listeners, audio capture, storage or network requests.
export function playTake(notes, meta, clock, settings) {
  const inputs = [], pauses = []
  const index = new Map(notes.map((n,i)=>[n,i]))
  const results = notes.map(n=>({
    targetMs: (meta.firstBeatSec + n.at*meta.beatSec)*1000,
    key:n.key, type:n.type, section:n.section, chordId:n.chordId,
    durationMs:n.duration*meta.beatSec*1000, endLane:n.nodes?.at(-1)?.lane
  }))
  const take = {version:1, song:'aizo', difficulty:'hard', started:new Date().toISOString(),
    timeBase:'audible song ms before calibration', offsetMs:settings.offsetMs,
    speed:settings.scrollSpeed, inputs, results, pauses}
  let active
  return {
    input(e,action,lane,offsetMs) {
      const timeMs=1000*(clock.eventSeconds?.(e.timeStamp) ?? clock.elapsedSec())
      active={timeMs,action,lane,key:e.code || undefined,pointer:e.pointerId,offsetMs}
      inputs.push(active)
    },
    judge(note,grade,errorMs) {
      if (!active) return
      const id=index.get(note)
      Object.assign(active,{note:id,grade,errorMs})
      Object.assign(results[id],{input:inputs.length-1,grade,errorMs})
    },
    empty() { if(active) active.empty=true },
    pause() { pauses.push({timeMs:clock.elapsedSec()*1000,afterInputs:inputs.length}) },
    finish(counts,extraBad) {
      for(const [n,i] of index){
        const row=results[i]
        if(n.holdBroken) row.broken=true
        row.result=n.success ? row.grade : row.grade==='BAD' ? 'BAD' : 'MISS'
      }
      Object.assign(take,{counts,extraBad,sync:clock.sync?.()})
      const a=document.createElement('a')
      a.id='take-download'
      a.download='aizo-play-'+Date.now()+'.json'
      a.href=URL.createObjectURL(new Blob([JSON.stringify(take)],{type:'application/json'}))
      a.textContent='重新下载实打记录'
      a.style.cssText='display:block;color:#65e9ff;font:14px system-ui;margin:6px auto'
      document.querySelector('dialog p').after(a)
      a.click()
    }
  }
}
