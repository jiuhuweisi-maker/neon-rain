// Sample only successful note heads, once per note. A dropped hold has
// success=false by the time results open. Miss detection time is frame-dependent.
export function hitTiming(notes) {
  let fast=0, late=0, exact=0, sum=0
  for (const note of notes) {
    if (!note.success || !Number.isFinite(note.headMs)) continue
    const ms=Math.round(note.headMs)
    if (ms<0) fast++
    else if (ms>0) late++
    else exact++
    sum+=note.headMs
  }
  const count=fast+late+exact
  return {count,fast,late,exact,mean:count?Math.round(sum/count*10)/10:null}
}
