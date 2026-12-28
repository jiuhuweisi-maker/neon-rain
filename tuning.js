import { approachTimeMs } from './score.js'
import './tuning.css'

export function tuningPanel(change) {
  const panel = document.createElement('dialog')
  panel.id = 'tuning'
  panel.setAttribute('aria-labelledby','tune-title')
  const slider = (id, title, min, max, step=1) => `<label for="t-${id}">${title}
    <output for="t-${id}"></output>
    <input type="range" id="t-${id}" name="${id}" min="${min}" max="${max}" step="${step}"></label>`
  panel.innerHTML = `
    <header><div><b>NEON RAIN　/　SETTINGS</b><h2 id="tune-title">游戏设置</h2></div>
      <button aria-label="关闭设置" id="t-close">×</button></header>
    <section><h3>读谱 <span></span></h3>
      <div role="group" aria-label="下落曲线">
        <button data-curve="linear">视觉匀速</button><button data-curve="natural">3D 透视自然</button>
      </div>
      ${slider('scrollSpeed','音符流速',1,12,.1)}
      ${slider('distance','赛道可视长度',55,100)}
      ${slider('offsetMs','判定偏移',-150,150)}
      <div class="hint">负值提前判定，正值延后判定</div>
    </section>
    <section><h3>声音</h3>
      ${slider('bgm','背景音乐',0,100)}
      ${slider('sfx','打击音效',0,100)}
    </section>
    <section><h3>视觉舒适度</h3>
      <div role="group" aria-label="视觉舒适度">
        <button data-comfort="reduceShake">减弱震动</button>
        <button data-comfort="reduceFlash">减弱强闪</button>
      </div>
      <div class="hint" id="motion-hint" hidden>系统已开启减少动态效果，两项均已启用</div>
    </section>
    <section class="extras">
      <button id="quality"></button><button id="ks-toggle"></button>
      <button id="upload-song" disabled>上传歌曲</button><button id="restore-song" hidden>切回 AIZO</button>
      <input hidden id="local-song" type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg">
    </section>
    <div class="t-actions"><button id="t-reset">恢复默认</button><button id="t-done">完成</button></div>`
  document.body.append(panel)
  const find = selector => panel.querySelector(selector)
  for (const id of ['tune-home','tune-pause']) document.getElementById(id).onclick = () => {
    panel.showModal()
    panel.scrollTop = 0
  }
  function close(){
    if(document.body.classList.contains('reduce-motion'))return panel.close()
    panel.animate([{opacity:1,transform:'scale(1)'},{opacity:0,transform:'scale(.94)'}],{duration:140}).onfinish=()=>panel.close()
  }
  panel.oncancel=e=>{e.preventDefault();close()}
  find('#t-done').onclick = find('#t-close').onclick = close
  find('#t-reset').onclick = () => change('reset')
  const curves = panel.querySelectorAll('[data-curve]')
  for (const btn of curves) btn.onclick = () => change({curve:btn.dataset.curve})
  const comfort = panel.querySelectorAll('[data-comfort]')
  for (const btn of comfort) btn.onclick=()=>change({[btn.dataset.comfort]:btn.getAttribute('aria-pressed')!=='true'})
  const inputs = panel.querySelectorAll('input[type=range]')
  for (const input of inputs) input.oninput = () => change({[input.name]: input.valueAsNumber})
  return {
    get open() { return panel.open },
    sync(s, enabled, reduced) {
      find('#motion-hint').hidden=!reduced
      for (const btn of comfort) {
        btn.disabled=reduced
        btn.setAttribute('aria-pressed',String(reduced || s[btn.dataset.comfort]))
      }
      find('h3 span').textContent = s.difficulty === 'hard' ? 'HARD' : 'EASY'
      for (const btn of curves) btn.setAttribute('aria-pressed', String(btn.dataset.curve === s.curve))
      for (const el of inputs) {
        const v = el.name === 'sfx' && !enabled ? 0 : s[el.name]
        el.value = v
        el.style.setProperty('--level', 100*(v-el.min)/(el.max-el.min)+'%')
        const text = el.name === 'scrollSpeed' ? `${v.toFixed(1)}  /  ${approachTimeMs(v)} ms`
          : el.name === 'offsetMs' ? `${v>0?'+':''}${v} ms` : v+'%'
        el.previousElementSibling.textContent = text
        el.setAttribute('aria-valuetext',text)
      }
    }
  }
}
