import {catalog} from './song-catalog.js'
import stats from './song-stats.json'
import {getBestRecord} from './score.js'
import './lobby.css'

export const lobbyMarkup=`
<section id="song-panel" aria-label="选曲和角色" inert>
  <div class="library">
    <div class="shelf-head">
      <button id="shelf-back" aria-label="返回首页">←</button>
      <h2>选歌</h2>
      <div class="sp-seg" role="group" aria-label="难度">
        <button data-diff="simple">简单</button><button data-diff="hard">高难</button>
      </div>
    </div>
    <fieldset id="catalog" aria-label="歌曲" disabled></fieldset>
    <div class="launch">
      <div><strong id="now-song">AIZO</strong><small id="local-info"></small><small id="song-status" role="status"></small></div>
      <button id="launch" disabled>开始 <em>START</em><span>▶</span></button>
    </div>
  </div>
  <div class="roster">
    <div class="identity"><strong id="actor-name"></strong><span id="actor-status" role="status"></span></div>
    <fieldset id="actor" aria-label="角色" disabled></fieldset>
    <a href="/models/credits.txt" target="_blank" rel="noopener">模型署名 · 仅非商业试玩 ↗</a>
  </div>
</section>`

export function songList(picker,choose){
  const rows=catalog.filter(e=>stats[e.id]).map((entry,i)=>{
    const button=document.createElement('button')
    const {seconds,bpm}=stats[entry.id]
    button.dataset.song=entry.id
    button.className='song-card'
    button.innerHTML=`<span class="index">${String(i+1).padStart(2,'0')}</span>
      <span class="song-body"><span class="song-by"><strong></strong><small></small></span>
      <span class="song-info">${Number(bpm.toFixed(1))} BPM　${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}<span></span></span>
      <span class="tags"></span></span>`
    button.querySelector('strong').textContent=entry.title
    button.querySelector('small').textContent=entry.author||'司凤'
    button.onclick=()=>choose(entry)
    picker.append(button)
    return {button,entry}
  })
  return (id,diff)=>{
    for(const {button,entry} of rows){
      const active=entry.id===id
      const [total,holds,flicks,chords]=stats[entry.id][diff]
      const best=getBestRecord(diff,'short',entry.id==='aizo'?undefined:'song_'+entry.id)
      button.setAttribute('aria-pressed',String(active))
      button.querySelector('.song-info span').textContent='BEST '+(best?.score.toLocaleString()??'—')
      const tags=button.querySelector('.tags')
      if(tags.dataset.level===diff)continue
      tags.dataset.level=diff
      tags.replaceChildren(...[diff==='hard'?'高难':'简单','点 '+(total-holds-flicks),'长 '+holds,'滑 '+flicks,'双 '+chords].map(text=>{
        const tag=document.createElement('span')
        tag.textContent=text
        return tag
      }))
    }
  }
}
