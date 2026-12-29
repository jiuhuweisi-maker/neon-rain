import {catalog} from './song-catalog.js'
import stats from './song-stats.json'
import {getBestRecord, chartSignature} from './score.js'
import './lobby.css'

export function chartLevel(id,diff) {
  return stats[id]?.levels?.[diff] ?? null
}

export function chartBreakdown(id, diff) {
  const row = stats[id]?.[diff]
  if (!row) return ''
  const [total, holds, flicks, chords] = row
  const taps = Math.max(0, total - holds - flicks)
  const parts = [`单点 ${taps}`]
  if (holds > 0) parts.push(`长条 ${holds}`)
  if (flicks > 0) parts.push(`滑键 ${flicks}`)
  if (chords > 0) parts.push(`双押 ${chords}`)
  return parts.join(' · ')
}

export const lobbyMarkup=`
<section id="song-panel" aria-label="选曲和角色" inert>
  <div class="library">
    <div class="shelf-head">
      <button id="shelf-back" aria-label="返回首页" title="返回主页">←</button>
      <button id="watch" title="自动演奏（始终播放参考打击音，不计成绩）">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M4 2.8v10.4L13 8 4 2.8Z"/></svg>
        <span>观谱</span>
      </button>
      <div class="sp-seg" role="group" aria-label="难度">
        <button data-diff="simple">简单</button><button data-diff="hard">高难</button>
      </div>
    </div>
    <fieldset id="catalog" aria-label="歌曲" disabled></fieldset>
    <div class="launch">
      <div class="launch-meta">
        <div class="launch-title-row">
          <strong id="now-song">AIZO</strong>
          <span class="song-wave launch-wave" id="launch-wave" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
        </div>
        <small id="local-info"></small>
        <small id="song-status" role="status"></small>
      </div>
      <button id="launch" disabled><span>开始</span><em>START</em><svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M4.5 3.2v9.6L12.5 8 4.5 3.2Z"/></svg></button>
    </div>
  </div>
  <div class="roster">
    <div class="identity"><strong id="actor-name"></strong><span id="actor-status" role="status"></span></div>
    <fieldset id="actor" aria-label="角色" disabled></fieldset>
    <div class="roster-credits">
      <a href="https://space.bilibili.com/295034799" target="_blank" rel="noopener">音乐作者 · 司冯版 (B站) ↗</a>
      <a href="${(import.meta.env.BASE_URL || './')}models/credits.txt" target="_blank" rel="noopener">模型署名 · 仅非商业试玩 ↗</a>
    </div>
  </div>
</section>`

export function songList(picker,choose){
  const rows=catalog.filter(e=>stats[e.id]).map((entry,i)=>{
    const button=document.createElement('button')
    const {seconds,bpm}=stats[entry.id]
    button.dataset.song=entry.id
    button.className='song-card'
    button.innerHTML=`
      <span class="index">${String(i+1).padStart(2,'0')}</span>
      <span class="song-body">
        <span class="song-top">
          <span class="song-by"><strong></strong><small>司冯版</small></span>
          <span class="song-top-right">
            <span class="song-wave card-wave" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
            <span class="lv-pill"></span>
          </span>
        </span>
        <span class="song-info">
          <span class="meta-line">${Number(bpm.toFixed(1))} BPM · ${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')} · <em class="note-sum"></em></span>
          <span class="best-slot"></span>
        </span>
      </span>`
    button.querySelector('strong').textContent=entry.title
    button.onclick=()=>choose(entry)
    picker.append(button)
    return {button,entry}
  })
  return (id,diff)=>{
    for(const {button,entry} of rows){
      const active=entry.id===id
      const {seconds}=stats[entry.id]
      const [total]=stats[entry.id][diff]
      const sig=chartSignature(total,seconds)
      const best=getBestRecord(diff,'short',entry.id==='aizo'?undefined:'song_'+entry.id,sig)
      button.setAttribute('aria-pressed',String(active))
      const slot=button.querySelector('.best-slot')
      slot.classList.toggle('legacy',!!best?.isLegacy)
      if(!best){
        slot.textContent='—'
      }else{
        const tag=best.badge==='ALL PERFECT'?' AP':best.badge==='FULL COMBO'?' FC':best.rank?' '+best.rank:''
        slot.textContent=(best.isLegacy?'旧版 ':'')+best.score.toLocaleString()+tag
      }
      const lv=button.querySelector('.lv-pill')
      if(lv.dataset.level!==diff){
        lv.dataset.level=diff
        lv.textContent='Lv.'+chartLevel(entry.id,diff)
        button.querySelector('.note-sum').textContent=total+' 音符'
      }
    }
  }
}
