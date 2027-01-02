import { approachTimeMs } from './score.js'
import { audioBus, calibrationClick } from './audio.js'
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
      <button type="button" aria-label="关闭设置" id="t-close">×</button></header>
    <section class="t-card"><h3>读谱 <span></span></h3>
      <div role="group" aria-label="下落曲线">
        <button type="button" data-curve="linear">视觉匀速</button><button type="button" data-curve="natural">3D 透视自然</button>
      </div>
      ${slider('scrollSpeed','音符流速',1,12,.1)}
      ${slider('distance','赛道可视长度',55,100)}
      ${slider('offsetMs','判定偏移',-250,250)}
      <div class="cal-row">
        <span class="hint">负值提前判定，正值延后判定（结算页可按实测一键校准）</span>
        <button type="button" id="cal-btn">节拍校准</button>
      </div>
      <div class="hint" id="cal-status" hidden role="status"></div>
    </section>
    <section class="t-card"><h3>声音 <button type="button" id="mute-toggle" class="mini-pill" hidden>已静音 · 点此开启</button></h3>
      ${slider('bgm','背景音乐',0,100)}
      ${slider('sfx','打击音效',0,100)}
      <div class="fps-row">
        <span class="fps-label">打击音模式</span>
        <div role="group" aria-label="打击音模式" class="fps-group sfx-mode-group">
          <button type="button" data-sfx-mode="locked">锁拍节拍</button>
          <button type="button" data-sfx-mode="live">即按瞬态</button>
        </div>
      </div>
      <div class="sound-row">
        <span class="hint" id="sound-hint">锁拍节拍与BGM零延迟对齐（漏打断音）；即按瞬态按下即响，双押单音去重</span>
        <button type="button" id="ks-toggle"></button>
      </div>
    </section>
    <section class="t-card"><h3>画质与视觉舒适度</h3>
      <div class="visual-row">
        <button type="button" id="quality"></button>
        <div role="group" aria-label="视觉舒适度" class="comfort-group">
          <button type="button" data-comfort="reduceShake">减弱震动</button>
          <button type="button" data-comfort="reduceFlash">减弱强闪</button>
        </div>
      </div>
      <div class="fps-row">
        <span class="fps-label">帧率上限</span>
        <div role="group" aria-label="帧率上限" class="fps-group">
          <button type="button" data-fps="60">60Hz</button>
          <button type="button" data-fps="120">120Hz</button>
        </div>
      </div>
      <div class="hint" id="quality-hint">中画质兼顾高清与流畅（手机推荐）；高画质开启实时镜面倒影</div>
      <div class="hint" id="motion-hint" hidden>系统已开启减少动态效果，两项舒适度均已启用</div>
    </section>
    <section class="t-card extras custom-song-box">
      <h3>自选歌曲 · 自动写谱 <span class="badge">AUTO CHART</span></h3>
      <div class="custom-desc">上传本地 MP3 / WAV / M4A / OGG，自动分析 BPM、鼓点与段落结构，一键生成「简单 / 高难」双档谱面。</div>
      <div class="custom-active" id="custom-song-tag" hidden></div>
      <div class="custom-actions">
        <button type="button" id="upload-song" disabled>上传本地音频 · 自动写谱</button>
        <button type="button" id="restore-song" hidden>返回内置曲库</button>
      </div>
      <input hidden id="local-song" type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg">
    </section>
    <div class="t-actions"><button type="button" id="t-reset">恢复默认</button><button type="button" id="t-done">完成</button></div>`
  document.body.append(panel)
  const find = selector => panel.querySelector(selector)

  // 10-second audio latency calibration wizard (120 BPM, 2 lead-in + 8 taps)
  const calBtn = find('#cal-btn')
  const calStatus = find('#cal-status')
  let calActive = false, calTimer = null, calBeats = [], calDiffs = []

  function stopCalibration(message = '') {
    if (calTimer) { clearTimeout(calTimer); calTimer = null }
    if (!calActive) return
    calActive = false
    window.removeEventListener('keydown', onCalKey, true)
    calBtn.textContent = '节拍校准'
    calBtn.removeAttribute('aria-pressed')
    if (message) {
      calStatus.hidden = false
      calStatus.textContent = message
    } else {
      calStatus.hidden = true
    }
  }

  function recordCalTap() {
    if (!calActive || !calBeats.length) return
    const { context: c } = audioBus()
    if (!c) return
    const lat = Math.min(0.35, (c.outputLatency || 0) + (c.baseLatency || 0))
    const audibleNow = c.currentTime - lat
    // Find nearest scheduled calibration beat (skip the first 2 lead-in beats)
    let bestErr = Infinity
    for (let i = 2; i < calBeats.length; i++) {
      const err = (audibleNow - calBeats[i]) * 1000
      if (Math.abs(err) < Math.abs(bestErr)) bestErr = err
    }
    if (Math.abs(bestErr) > 220) return
    calDiffs.push(bestErr)
    calStatus.textContent = `已采集 ${calDiffs.length}/8 拍（当前 ${bestErr > 0 ? '+' : ''}${Math.round(bestErr)} ms）`
    if (calDiffs.length >= 8) {
      const sorted = [...calDiffs].sort((a, b) => a - b)
      const trimmed = sorted.slice(1, -1)
      const mean = Math.round(trimmed.reduce((s, x) => s + x, 0) / trimmed.length)
      const clamped = Math.max(-250, Math.min(250, mean))
      change({ offsetMs: clamped })
      stopCalibration(`校准完成：建议判定偏移 ${clamped > 0 ? '+' : ''}${clamped} ms（已自动应用）`)
    }
  }

  function onCalKey(e) {
    if (!calActive) return
    if (e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); stopCalibration('已取消校准'); return }
    if (['Space', 'KeyD', 'KeyF', 'KeyJ', 'KeyK'].includes(e.code) && !e.repeat) {
      e.preventDefault(); e.stopPropagation()
      recordCalTap()
    }
  }

  calBtn.onclick = () => {
    if (calActive) { recordCalTap(); return }
    const { context: c } = audioBus()
    if (!c) return
    c.resume().catch(() => {})
    change({ unmute: true })
    calActive = true
    calDiffs = []
    calBeats = []
    const t0 = c.currentTime + 0.35
    for (let i = 0; i < 12; i++) {
      const t = t0 + i * 0.5
      calBeats.push(t)
      calibrationClick(t, i % 4 === 0)
    }
    calBtn.textContent = '跟着节拍点这里 / 空格'
    calBtn.setAttribute('aria-pressed', 'true')
    calStatus.hidden = false
    calStatus.textContent = '预备 2 拍后，跟着滴答声按空格或点上方按钮 8 下…'
    window.addEventListener('keydown', onCalKey, true)
    calTimer = setTimeout(() => {
      if (calDiffs.length >= 4) {
        const sorted = [...calDiffs].sort((a, b) => a - b)
        const trimmed = sorted.length > 4 ? sorted.slice(1, -1) : sorted
        const mean = Math.max(-250, Math.min(250, Math.round(trimmed.reduce((s, x) => s + x, 0) / trimmed.length)))
        change({ offsetMs: mean })
        stopCalibration(`校准完成（${calDiffs.length}拍）：已应用 ${mean > 0 ? '+' : ''}${mean} ms`)
      } else {
        stopCalibration('采集不足 4 拍，请重试')
      }
    }, 6600)
  }

  for (const id of ['tune-home','tune-pause']) document.getElementById(id).onclick = () => {
    panel.showModal()
    panel.scrollTop = 0
  }
  function close(){
    stopCalibration()
    if(document.body.classList.contains('reduce-motion'))return panel.close()
    panel.animate([{opacity:1,transform:'scale(1)'},{opacity:0,transform:'scale(.94)'}],{duration:140}).onfinish=()=>panel.close()
  }
  panel.oncancel=e=>{e.preventDefault();close()}
  find('#t-done').onclick = find('#t-close').onclick = close
  find('#t-reset').onclick = () => { stopCalibration(); change('reset') }
  find('#mute-toggle').onclick = () => change({ unmute: true })
  const curves = panel.querySelectorAll('[data-curve]')
  for (const btn of curves) btn.onclick = () => change({curve:btn.dataset.curve})
  const fpsBtns = panel.querySelectorAll('[data-fps]')
  for (const btn of fpsBtns) btn.onclick = () => change({targetFps:Number(btn.dataset.fps)})
  const sfxModeBtns = panel.querySelectorAll('[data-sfx-mode]')
  for (const btn of sfxModeBtns) btn.onclick = () => change({sfxMode:btn.dataset.sfxMode})
  const comfort = panel.querySelectorAll('[data-comfort]')
  for (const btn of comfort) btn.onclick=()=>change({[btn.dataset.comfort]:btn.getAttribute('aria-pressed')!=='true'})
  const inputs = panel.querySelectorAll('input[type=range]')
  for (const input of inputs) input.oninput = () => change({[input.name]: input.valueAsNumber})
  return {
    get open() { return panel.open },
    sync(s, enabled, reduced, muted = false, sfxMode = 'live') {
      find('#motion-hint').hidden=!reduced
      find('#mute-toggle').hidden=!muted
      for (const btn of comfort) {
        btn.disabled=reduced
        btn.setAttribute('aria-pressed',String(reduced || s[btn.dataset.comfort]))
      }
      find('h3 span').textContent = s.difficulty === 'hard' ? 'HARD' : 'EASY'
      for (const btn of curves) btn.setAttribute('aria-pressed', String(btn.dataset.curve === s.curve))
      for (const btn of fpsBtns) btn.setAttribute('aria-pressed', String(Number(btn.dataset.fps) === s.targetFps))
      for (const btn of sfxModeBtns) btn.setAttribute('aria-pressed', String(enabled && btn.dataset.sfxMode === sfxMode))
      for (const el of inputs) {
        const v = s[el.name]
        const sfxMuted = el.name === 'sfx' && !enabled
        el.value = v
        el.classList.toggle('muted-slider', sfxMuted)
        el.style.setProperty('--level', 100*(v-el.min)/(el.max-el.min)+'%')
        const text = el.name === 'scrollSpeed' ? `${v.toFixed(1)}  /  ${approachTimeMs(v)} ms`
          : el.name === 'offsetMs' ? `${v>0?'+':''}${v} ms`
          : sfxMuted ? `${v}% (游玩已关)` : v+'%'
        el.previousElementSibling.textContent = text
        el.setAttribute('aria-valuetext',text)
      }
    }
  }
}
