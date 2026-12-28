import {stageCue} from './stage-cue.js'
import {createRainStage,palettes} from './rain-stage.js'
import {atmosphere} from './world.js'
import {mountCast,cast} from './cast.js'
let actors
import { hitTiming } from './hit-timing.js'
import { catalog, openSong } from './song-catalog.js'
import { prepareSong } from './custom-chart.js'
import { spawnDepth } from './approach.js'
import { tuningPanel } from './tuning.js'
import {bladeTrail} from './blade-trail.js'
import './run.css'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Vector3, AnimationMixer, HemisphereLight, DirectionalLight } from 'three'
import { rainBudget, makeLoop, camera, scene, renderer, ronin, oni, blade, load, weather, setFxState, setTheme, animateParts, grip } from './world.js'
import { audioBus, setMix, sound, strike, feedbackSound, keyClick, hitDetail, countdownBeep, isKeySoundEnabled, setKeySoundEnabled } from './audio.js'
import {
  KEYS, WINDOWS_BY_DIFF, gradeInput, loadCharts, getChart, preloadAizoBuffer, aizoClock, clock as fallbackClock,
  defaults, getSettings, setSettings, getBestRecord, saveBestRecord, slideLaneAt, approachTimeMs
} from './score.js'
import { track, LANE_X, LANE_COLORS } from './track.js'

const $ = s => document.querySelector(s)
const fx = $('#fx')
const ctx = fx.getContext('2d')
const mix = (a, b, t) => a + (b - a) * t
const clamp = x => Math.max(0, Math.min(x, 1))
const smooth = x => x * x * (3 - 2 * x)
const KEY_HEX = ['#38f2ff', '#9b5cff', '#ffae34', '#ff2456']
const query = new URLSearchParams(location.search)
const minimal = matchMedia('(prefers-reduced-motion: reduce)')

let settings = getSettings()
const reducedMotion = () => minimal.matches || settings.reduceShake
const reducedFlash = () => minimal.matches || settings.reduceFlash
let chartsMeta = { title: 'AIZO', bpm: 197.4, beatSec: 60 / 197.4, firstBeatSec: 0.2886, durationSec: 227.23, shortEndSec: 95 }
let aizoBuffer = null

let portrait, ratio, mouseX = 0, mouseY = 0, driftX = 0, driftY = 0
const drawStage=createRainStage(scene,ronin)
const trail=bladeTrail(scene,blade,grip)
let replaying=false, drive=0, milestone=0, chorus=0, breath=0
let mode = 'home', zoom = 0, time = 0, last = performance.now()
let combo = 0, maxCombo = 0, scorePoints = 0, muted = false, hue = '#38f2ff', side = 0
let burst = 0, impactType = '', lastGrade = '', lastHitMs = 0
let events = [], totalJudgements = 1, judgedCount = 0
const counts = {PERFECT:0, GREAT:0, GOOD:0, BAD:0, MISS:0}
let extraBad = 0
const lastPress = new Float64Array(5) // four lanes + Space, in song milliseconds
// Event timestamp recovery is bounded independently from scoring windows.
const MAX_INPUT_QUEUE_MS = 300
let inputEpoch = 0, previousScanBeat = 0
let lane = 1, rail = 1, lastRail = 1, b = 0, clockSource = null
let jump = 0, wasAir = false, landSquash = 0, slashT = 0, hitTime = 0, lastHitNote = null
let scroll, drawTrack, elapsed = 0, frames = 0, loading = false, held = false
let introHeyDone = false, heyTimer = null, countdownTimer = null, countdownVal = 0
let comboPending = false, hudDirty = true, lastScoreShown = -1, lastComboShown = -1, lastModeTag = '', lastAccShown = ''

// 企鹅主角资源
let penguinRoot = null, penguinMixer = null, penguinActions = {}, penguinActive = null, penguinKatanaSocket = null
let penguinHeadBone = null
const tmpWorldPos = new Vector3()

// 轨道实时视觉反馈 + 真多指并发追踪（zero-alloc）
const laneFeedback = Array.from({ length: 4 }, () => ({ press: 0, hit: 0, wrong: 0 }))
const laneHoldCount = [0, 0, 0, 0]
const activePointers = new Map() // pointerId -> { lane, startY, flicked }
const heldLanes = [false, false, false, false]

// 注入极简原创日英杂志风 UI（判定线正中判定字 + 赛道右侧外缘大号连击）
document.body.classList.add('four-lane')
document.body.insertAdjacentHTML('beforeend',
  '<div id="progress"></div>' +
  '<div id="hey-bubble">hey?</div>' +
  '<div id="combo-side"><strong id="combo-num">0</strong><small>COMBO</small></div>' +
  '<div id="judge-line-box"><div id="hit-fl"></div></div>' +
  '<div id="song-panel" role="region" aria-label="曲目与设置">' +
    '<div class="sp-row"><select class="sp-toggle" aria-label="正式曲库" id="catalog" disabled></select><button class="sp-toggle" id="upload-song" disabled>上传歌曲</button>' +
      '<input hidden id="local-song" type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg">' +
      '<small role="status" id="song-status">仅在本机分析</small><button class="sp-toggle" id="restore-song" hidden>切回 AIZO</button></div>' +
    '<div class="sp-row"><select id="actor" aria-label="角色" class="sp-toggle" disabled></select><a href="/models/credits.txt" target="_blank" rel="noopener">模型署名 · 仅非商业试玩</a><button class="sp-toggle" id="quality"></button><small role="status" id="actor-status"></small></div>' +
    '<div class="sp-head"><strong>AIZO</strong><small id="sp-bpm">197.4 BPM</small><span class="sp-best" id="sp-best"></span></div>' +
    '<div class="sp-row">' +
      '<div class="sp-seg" role="group" aria-label="难度"><button type="button" data-diff="simple">简单</button><button type="button" data-diff="hard">高难</button></div>' +
      '<span id="flick-tip" hidden>↑ 上滑 / 空格跳劈</span>' +
      '<span class="sp-duration">SHORT · 1:35</span>' +
    '</div>' +
    '<div class="sp-row">' +
      '<div class="sp-chip"><span>流速</span><button type="button" id="spd-dec">-</button><span id="spd-val">9.0</span><button type="button" id="spd-inc">+</button></div>' +
      '<button type="button" class="sp-toggle" id="tune-home">游戏设置</button>' +
      '<button type="button" class="sp-toggle" id="ks-toggle">打击音: 开</button>' +
    '</div>' +
  '</div>' +
  '<div id="lanes" role="group" aria-label="轨道按键">' +
    KEYS.map((k, i) => `<button type="button" data-key="${k}" data-lane="${i}" style="--lc:${KEY_HEX[i]}"><span class="lfx hit"></span><span class="lfx bad"></span><b>${k}</b><i></i></button>`).join('') +
  '</div>' +
  '<div id="countdown-overlay"><div id="countdown-num" role="status" aria-live="polite">3</div></div>' +
  '<div id="pause-modal"><div class="pause-card"><h2>PAUSED</h2>' +
    '<button type="button" class="primary" id="btn-resume">继续 (3-2-1)</button>' +
    '<button type="button" id="btn-restart">重新开始 (R)</button>' +
    '<button type="button" id="tune-pause">游戏设置</button>' +
    '<button type="button" id="btn-pause-ks">打击音效: 开</button>' +
    '<button type="button" id="btn-pause-home">返回标题</button>' +
  '</div></div>'
)

const hitEl = $('#hit')
const hitFlEl = $('#hit-fl')
$('#judge-line-box').insertBefore(hitEl, hitFlEl)

// 缓存 DOM 节点，热路径零 innerHTML 重建
const hpEl = $('#hp')
hpEl.innerHTML = '<strong id="score-val">0</strong><span id="mode-tag">SIMPLE · SHORT</span>'
const scoreValEl = $('#score-val')
const modeTagEl = $('#mode-tag')
const countEl = $('#count')
const comboSideEl = $('#combo-side')
const comboNumEl = $('#combo-num')
const progressEl = $('#progress')

$('.tools').insertAdjacentHTML('afterbegin',
  '<button id="pause-btn" aria-label="暂停" title="暂停 (Esc)"><svg viewBox="0 0 24 24"><path fill="currentColor" d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg></button>'
)
$('dialog #rank').insertAdjacentHTML('afterend', '<div id="res-badge"></div>')
$('#play em').textContent = 'START'
$('dialog small').textContent = 'RESULT'

const laneButtons = [...document.querySelectorAll('#lanes button')]
const heyBubble = $('#hey-bubble')

// 渲染预算控制：合理限制桌面与手机 pixelRatio 上限，避免高密度段发烫掉帧
const mobile=matchMedia('(pointer:coarse)')
let lowQuality=localStorage.getItem('nr-quality')?localStorage.getItem('nr-quality')==='low':mobile.matches
$('#quality').onclick=()=>{
  lowQuality=!lowQuality
  localStorage.setItem('nr-quality',lowQuality?'low':'high')
  resize()
}
function resize() {
  rainBudget(lowQuality)
  $('#quality').textContent=lowQuality?'画质 · 低':'画质 · 高'
  $('#quality').setAttribute('aria-pressed',String(lowQuality))
  const w = (fx.width = innerWidth)
  const h = (fx.height = innerHeight)
  portrait = w / h < 0.8
  const maxDpr = lowQuality ? 1 : portrait || mobile.matches ? 1.35 : 1.5
  const maxPixels = lowQuality ? 480000 : portrait || mobile.matches ? 900000 : 1600000
  ratio = Math.min(devicePixelRatio, maxDpr, Math.sqrt(maxPixels / Math.max(1, w * h)))
  renderer.setPixelRatio(ratio)
  renderer.setSize(w, h)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
}
resize()
window.onresize = resize

window.onpointermove = e => {
  mouseX = e.clientX / innerWidth - 0.5
  mouseY = e.clientY / innerHeight - 0.5
}
window.addEventListener('pointerleave', () => { mouseX = 0; mouseY = 0 })

function audio(on) {
  muted = !on
  sound('start')
  sound(on ? 'unmute' : 'mute')
  $('#audio').setAttribute('aria-pressed', String(on))
}
$('#audio').onclick = () => audio($('#audio').getAttribute('aria-pressed') !== 'true')
if (!document.fullscreenEnabled) $('#full').hidden = true
$('#full').onclick = () =>
  document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()

function popHey(ms = 1100) {
  heyBubble.classList.add('show')
  clearTimeout(heyTimer)
  heyTimer = setTimeout(() => heyBubble.classList.remove('show'), ms)
}

const tuning = tuningPanel(patch => {
  if (patch === 'reset') {
    const { curve, offsetMs, distance, bgm, sfx } = defaults
    patch = { curve, offsetMs, distance, bgm, sfx, reduceShake:false, reduceFlash:false, scrollSpeed: defaults[settings.difficulty] }
    setKeySoundEnabled(true)
  }
  if (patch.sfx > 0) setKeySoundEnabled(true)
  settings = setSettings(patch, settings)
  if (patch.offsetMs !== undefined && mode === 'paused') {
    clockSource?.setOffset?.(settings.offsetMs)
    if (clockSource) b = clockSource.now()
  }
  updateSettingsUI()
})
let selectedPack, defaultMeta
const upload = $('#upload-song'), restore = $('#restore-song'), fileInput = $('#local-song')
const songStatus = $('#song-status')
const picker = $('#catalog')
const localOption = new Option('本地', '')
localOption.disabled = localOption.hidden = true
picker.add(localOption)
for (const entry of catalog) {
  const option = new Option(entry.title + (entry.author ? ' · '+entry.author : '') +
    (entry.directory ? (entry.id==='aizo'?'':' · 私有试听') : ' · 未就绪'),entry.id)
  option.disabled = !entry.directory
  picker.add(option)
}
picker.value = 'aizo'
function selectSong(song) {
  selectedPack = song
  chartsMeta = song?.meta ?? defaultMeta
  const seconds = Math.floor(chartsMeta.shortEndSec)
  picker.value = song?.entry?.id ?? (song ? '' : 'aizo')
  $('.sp-head strong').textContent = chartsMeta.title
  $('.sp-duration').textContent = song
    ? Math.floor(seconds/60) + ':' + String(seconds%60).padStart(2,'0') : 'SHORT · 1:35'
  restore.hidden = !song
  songStatus.textContent = song?.entry ? '试听 · 副歌待核' : song ? '本地谱面就绪' : '仅在本机分析'
  songStatus.title=song?.entry?.author||''
  if(song?.entry && chartsMeta.gridStartBeat){
    const start=chartsMeta.firstBeatSec+chartsMeta.beatSec*chartsMeta.gridStartBeat
    songStatus.textContent+=' · 约'+Math.round(start)+'秒起谱'
  }
  updateSettingsUI()
}
upload.onclick = () => fileInput.click()
restore.onclick = () => selectSong()
fileInput.onchange = async () => {
  const file = fileInput.files[0]
  if (!file || mode !== 'home' || upload.disabled) return
  fileInput.value = ''
  await switchSong(() => prepareSong(file), '分析中…')
}
picker.onchange = () => switchSong(() => openSong(catalog.find(e=>e.id===picker.value)), '载入中…')
async function switchSong(load, message) {
  picker.disabled = upload.disabled = restore.disabled = $('#play').disabled = true
  songStatus.textContent = message
  try {
    selectSong(await load())
  } catch (error) {
    selectSong(selectedPack)
    songStatus.textContent = error.message
  } finally {
    picker.disabled = upload.disabled = restore.disabled = $('#play').disabled = false
  }
}

minimal.addEventListener('change',updateSettingsUI)
function updateSettingsUI() {
  document.querySelectorAll('#song-panel [data-diff]').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.diff === settings.difficulty))
  })
  $('#flick-tip').hidden = settings.difficulty !== 'hard'
  $('#spd-val').textContent = `${settings.scrollSpeed.toFixed(1)} (${approachTimeMs(settings.scrollSpeed)}ms)`
  setMix(settings)
  tuning.sync(settings, isKeySoundEnabled(),minimal.matches)
  document.body.classList.toggle('reduce-motion',reducedMotion())
  document.body.classList.toggle('reduce-flash',reducedFlash())
  const ks = isKeySoundEnabled()
  $('#ks-toggle').setAttribute('aria-pressed', String(ks))
  $('#ks-toggle').textContent = '打击音: ' + (ks ? '开' : '关')
  $('#btn-pause-ks').textContent = '打击音效: ' + (ks ? '开' : '关')
  $('#sp-bpm').textContent = `${chartsMeta.bpm.toFixed(1)} BPM`
  const best = getBestRecord(settings.difficulty, settings.lengthMode, selectedPack?.id)
  $('#sp-best').textContent = best ? `BEST ${best.score.toLocaleString()} (${best.rank})` : ''
}

document.querySelectorAll('#song-panel [data-diff]').forEach(btn => {
  btn.onclick = () => { settings = setSettings({ difficulty: btn.dataset.diff }); updateSettingsUI(); sound('cue') }
})
$('#spd-dec').onclick = () => { settings = setSettings({ scrollSpeed: settings.scrollSpeed - 0.5 }); updateSettingsUI() }
$('#spd-inc').onclick = () => { settings = setSettings({ scrollSpeed: settings.scrollSpeed + 0.5 }); updateSettingsUI() }
const toggleKS = () => { setKeySoundEnabled(!isKeySoundEnabled()); updateSettingsUI() }
$('#ks-toggle').onclick = $('#btn-pause-ks').onclick = toggleKS

function setPenguinAction(name) {
  if (!penguinActions[name] || penguinActive === penguinActions[name]) return
  const next = penguinActions[name]
  next.reset().fadeIn(0.2).play()
  if (penguinActive) penguinActive.fadeOut(0.2)
  penguinActive = next
}

function screen(next) {
  mode = document.body.dataset.mode = next
  $('dialog').close()
  if (next !== 'fight') {
    laneButtons.forEach(btn => btn.classList.remove('guide', 'pressed'))
    setFxState(0, 0x38f2ff)
    activePointers.clear()
    for (let i = 0; i < 4; i++) { laneHoldCount[i] = 0; heldLanes[i] = false }
  }
}

// 预分配速度线与火花数组（无 shadowBlur 软件模糊，避免帧耗时尖峰）
const rays = Array.from({ length: 56 }, () => [Math.random() * Math.PI * 2, Math.random(), Math.random()])
function effects() {
  const w = fx.width, h = fx.height
  ctx.clearRect(0, 0, w, h)
  if (mode !== 'fight' || reducedMotion() || reducedFlash()) return

  // 轻量鼓点速度线
  const beatFlash = Math.exp(-6 * (Math.max(0, b) % 1))
  ctx.strokeStyle = 'rgba(120,235,255,' + (0.04 + 0.14 * beatFlash).toFixed(3) + ')'
  ctx.lineWidth = 1.2
  ctx.beginPath()
  const cx = w * 0.5, cy = h * 0.34
  for (let i = 0; i < (lowQuality?20:rays.length); i++) {
    const r0 = rays[i]
    const radius = 0.28 + ((time * 1.85 + r0[1]) % 1) * 0.52
    const dx = w * Math.cos(r0[0]), dy = h * Math.sin(r0[0])
    ctx.moveTo(cx + dx * radius, cy + dy * radius)
    ctx.lineTo(cx + dx * (radius + 0.09 * r0[2]), cy + dy * (radius + 0.09 * r0[2]))
  }
  ctx.stroke()

  if (!burst) return

  if (impactType === 'damage') {
    ctx.fillStyle = `rgba(255,20,58,${(burst * 0.18).toFixed(3)})`
    ctx.fillRect(0, 0, w, h)
    return
  }

}

function getWindows() {
  return WINDOWS_BY_DIFF[settings.difficulty] || WINDOWS_BY_DIFF.simple
}

// One judgement per note, including holds. Extra off-chart presses add
// zero-weight judgements. No per-tick points, multipliers or running rounding.
const earned = () => 100*counts.PERFECT + 70*counts.GREAT + 30*counts.GOOD
const accuracy = () => judgedCount ? Math.round(earned()*10/judgedCount)/10 : 100
function recordGrade(grade, brokenHead=null) {
  if (brokenHead) counts[brokenHead]--
  else judgedCount++
  actors?.react(grade)
  counts[grade]++
  scorePoints = Math.round(10000*earned() / (totalJudgements+extraBad))
  combo = grade==='PERFECT' || grade==='GREAT' ? combo+1 : 0
  maxCombo = Math.max(maxCombo,combo)
  hudDirty = true
}

function rankFor(acc) {
  if (acc >= 98) return 'SSS'
  if (acc >= 95) return 'SS'
  if (acc >= 90) return 'S'
  if (acc >= 80) return 'A'
  if (acc >= 70) return 'B'
  return 'C'
}

// 零 innerHTML 热路径 HUD 更新
function status() {
  if (scorePoints !== lastScoreShown) {
    lastScoreShown = scorePoints
    scoreValEl.textContent = scorePoints.toLocaleString()
  }
  const tag = (settings.difficulty === 'hard' ? 'HARD' : 'SIMPLE') + (selectedPack && !selectedPack.entry ? ' · LOCAL' : ' · SHORT')
  if (tag !== lastModeTag) {
    lastModeTag = tag
    modeTagEl.textContent = tag
  }
  const accStr = `${chartsMeta.bpm.toFixed(1)} BPM　${judgedCount ? accuracy().toFixed(1) + '%' : '100.0%'}`
  if (accStr !== lastAccShown) {
    lastAccShown = accStr
    countEl.textContent = accStr
  }
  document.body.classList.toggle('chain', combo >= 20)
  if (combo !== lastComboShown) {
    lastComboShown = combo
    comboNumEl.textContent = String(combo)
    comboSideEl.classList.toggle('active', combo >= 2)
  }
  hudDirty = false
}

// Reuse GPU-composited opacity/transform timelines. Zero dynamic box-shadow blur.
const hitFlashes = laneButtons.map(btn => {
  const flash = btn.querySelector('.lfx.hit').animate([{opacity:.95},{opacity:0}], {duration:170,easing:'ease-out'})
  const missGlow = btn.querySelector('.lfx.bad').animate([{opacity:.92},{opacity:0}], {duration:220,easing:'ease-out'})
  const miss = btn.animate([{transform:'translateX(-3px)'},{transform:'translateX(3px)'},{transform:'translateX(0)'}], 220)
  flash.cancel(); missGlow.cancel(); miss.cancel()
  return {flash, miss, missGlow}
})
const comboPop = comboNumEl.animate([{transform:'scale(1.26)'},{transform:'scale(1)'}],
  {duration:160,easing:'cubic-bezier(.22,1.5,.36,1)'})
comboPop.cancel()
function flashLane(l, grade) {
  if (replaying) return
  const {flash, miss, missGlow} = hitFlashes[l]
  laneButtons[l].dataset.grade=grade
  if (reducedFlash()) {
    flash.cancel(); missGlow.cancel(); miss.cancel()
    return
  }
  if (grade!=='MISS' && grade!=='BAD') {
    miss.cancel(); missGlow.cancel()
    flash.currentTime = 0; flash.play()
  } else {
    flash.cancel()
    if (!reducedMotion()) { miss.currentTime = 0; miss.play() }
    missGlow.currentTime = 0; missGlow.play()
  }
}

function showJudge(label, colorHex, flTag = '', dur = 0.42) {
  hitEl.textContent = label
  hitEl.style.color = colorHex
  hitFlEl.textContent = flTag
  hitFlEl.className = flTag === 'FAST' ? 'fast' : flTag === 'LATE' ? 'late' : ''
  hitTime = dur
}

let runId=0
async function start(source = null) {
  if (loading) return
  const run=++runId
  clearInterval(countdownTimer)
  clockSource?.stop()

  inputEpoch = performance.now()
  previousScanBeat = 0
  activePointers.clear()
  laneHoldCount.fill(0)
  syncLaneButtons()
  screen('fight')
  audio(!muted)
  events = getChart(settings.difficulty, settings.lengthMode, selectedPack)
  totalJudgements = Math.max(1, events.length)
  for (const grade in counts) counts[grade] = 0
  judgedCount = extraBad = 0
  lastPress.fill(-Infinity)
  combo = maxCombo = scorePoints = 0
  lastScoreShown = lastComboShown = -1; lastModeTag = ''; lastAccShown = ''
  lane = rail = lastRail = 1
  burst = jump = slashT = landSquash = hitTime = 0
  comboPending = false
  drive = milestone = chorus = breath = 0
  wasAir = false; introHeyDone = false; lastHitNote = null
  for (let i = 0; i < 4; i++) { laneFeedback[i].press = laneFeedback[i].hit = laneFeedback[i].wrong = 0 }
  hitEl.textContent = ''
  hitFlEl.textContent = ''
  setPenguinAction('waddle')
  popHey(950)

  if (source?.now) {
    clockSource = source
  } else {
    try {
      if (!selectedPack && !aizoBuffer) aizoBuffer = await preloadAizoBuffer()
      if(run!==runId) return
      clockSource = aizoClock(selectedPack?.buffer ?? aizoBuffer, chartsMeta, settings.lengthMode, settings.offsetMs)
    } catch (err) {
      if(run!==runId) return
      console.warn('AIZO 音频解码失败，回退合成鼓点:', err)
      clockSource = fallbackClock()
    }
  }
  if(document.hidden && mode==='fight') pauseGame()
  else if(mode==='paused'||mode==='countdown') clockSource?.pause?.()
  status()
}

function finish() {
  clearInterval(countdownTimer)
  clockSource?.stop()
  screen('end')
  setPenguinAction('idle')
  const acc = accuracy()
  const rank = rankFor(acc)
  const fullCombo = judgedCount===totalJudgements && counts.PERFECT+counts.GREAT===totalJudgements
  const badge = fullCombo ? (counts.GREAT ? 'FULL COMBO' : 'ALL PERFECT') : ''

  const { isNewBest, best } = saveBestRecord(settings.difficulty, settings.lengthMode, {
    score: scorePoints, rank, accuracy: acc, maxCombo, badge
  }, selectedPack?.id)
  $('#rank').textContent = rank
  $('#res-badge').textContent = badge || (isNewBest ? 'NEW BEST' : '')
  const timing = hitTiming(events)
  const mean = timing.mean===null ? '—' : (timing.mean>0?'+':'')+timing.mean.toFixed(1)+' ms'
  $('dialog p').textContent =
    `总分 ${scorePoints.toLocaleString()}${isNewBest ? '  ★ NEW BEST' : ''}\n` +
    `历史最高 ${best.score.toLocaleString()} (${best.rank})\n` +
    `准确率 ${acc.toFixed(1)}%　Max Combo ${maxCombo}\n` +
    `PERFECT ${counts.PERFECT}　GREAT ${counts.GREAT}　GOOD ${counts.GOOD}　BAD ${counts.BAD}　MISS ${counts.MISS}\n` +
    `命中分布　FAST ${timing.fast}　正中 ${timing.exact}　LATE ${timing.late}\n` +
    `平均偏移 ${mean}　（负早 / 正晚）`
  updateSettingsUI()
  $('dialog').showModal()
}

function pauseGame() {
  if (mode !== 'fight') return
  clearInterval(countdownTimer)
  clockSource?.pause()
  screen('paused')
}

function resumeGame() {
  if (mode !== 'paused') return
  audioBus().context?.resume().catch(()=>{})
  screen('countdown')
  countdownVal = 3
  const numEl = $('#countdown-num')
  numEl.textContent = String(countdownVal)
  numEl.style.animation = 'none'; void numEl.offsetWidth; numEl.style.animation = ''
  countdownBeep(countdownVal)
  clearInterval(countdownTimer)
  countdownTimer = setInterval(() => {
    countdownVal--
    if (countdownVal > 0) {
      numEl.textContent = String(countdownVal)
      numEl.style.animation = 'none'; void numEl.offsetWidth; numEl.style.animation = ''
      countdownBeep(countdownVal)
    } else {
      clearInterval(countdownTimer)
      countdownBeep(0)
      screen('fight')
      inputEpoch = performance.now()
      clockSource?.resume()
    }
  }, 1000)
}

$('#play').onclick = () => start()
$('#retry').onclick = () => start()
$('#btn-restart').onclick = () => start()
$('#pause-btn').onclick = pauseGame
$('#btn-resume').onclick = resumeGame
$('#home').onclick = $('#btn-pause-home').onclick = () => {
  clearInterval(countdownTimer)
  clockSource?.stop()
  runId++
  screen('home')
  setPenguinAction('idle')
  zoom = 0; lane = rail = lastRail = 1
  burst = jump = slashT = landSquash = 0; wasAir = false
  updateSettingsUI()
}
$('dialog').oncancel = e => { e.preventDefault(); $('#home').click() }

function resolveHit(grade, n, ms) {
  // Queue audio before touching the HUD or triggering a combo milestone.
  if (!replaying) strike(n, grade)
  n.struck = n.at + ms / (1000 * chartsMeta.beatSec)
  n.headGrade = grade
  n.headMs = ms
  const isSlideOrHold = (n.type === 'hold' || n.type === 'slide') && n.duration > 0
  const isFlick = n.type === 'flick'
  if (isSlideOrHold) {
    n.holding = true
    n.holdBroken = false
    n.holdReleaseAt = -1
    n.lastTickBeat = n.at
  } else {
    n.done = true
    n.success = true
  }
  recordGrade(grade)

  let flTag = ''
  if (grade !== 'PERFECT') {
    flTag = ms < 0 ? 'FAST' : 'LATE'
  }

  if (combo === 25 || combo === 50 || combo === 100) popHey(900)
  lastGrade = grade
  lastHitMs = Math.round(ms)
  lastHitNote = n
  lane = n.lane
  slashT = .05
  if (isFlick) jump = 1

  laneFeedback[n.lane].hit = 1
  flashLane(n.lane,grade)
  hudDirty = true
  comboPending = combo >= 2
  const col = isFlick ? '#ffae34' : grade === 'PERFECT' ? '#38f2ff' : grade === 'GREAT' ? '#ffe066' : '#8ef7c8'
  showJudge(grade, col, flTag, 0.36)
  hue = isFlick ? '#ff7c2c' : isSlideOrHold ? '#ff3ba7' : '#38f2ff'
  side = n.lane
  impactType = isFlick ? 'flick' : 'slash'
  drive = Math.min(1, drive + (isFlick || n.chordCount===2 ? .48 : .27))
  if (combo && combo % 25 === 0) milestone = 1
  burst = isFlick ? 1.0 : grade === 'PERFECT' ? 0.82 : 0.56
}

function resolveMiss(n, ms=0, early=false, laneIndex=n?.lane, broken=false) {
  const grade = early ? 'BAD' : 'MISS'
  if (n) {
    n.struck = clockSource ? clockSource.now() : b
    n.success = n.holding = false
    n.done = true
    n.holdBroken = broken
  } else extraBad++
  recordGrade(grade, broken ? n.headGrade : null)
  if (laneIndex>=0 && laneIndex<4) {
    laneFeedback[laneIndex].wrong = .9
    flashLane(laneIndex,grade)
  }
  lastGrade = grade
  lastHitMs = Math.round(ms)
  showJudge(grade, early ? '#ff9952' : '#ff3562', !n ? '' : early || broken ? 'FAST' : 'LATE', .34)
  if (!replaying) feedbackSound('late')
  impactType = 'damage'
  burst = .32
}

// Repeated contacts on the same lane must never consume the next note.
// A real chord uses two independent lanes. Ignore warm-up and outro practice.
function bounced(l, beatMs) {
  if (beatMs-lastPress[l]<48) return true
  lastPress[l] = beatMs
  return false
}
function emptyPress(l, beatNow) {
  const sec = chartsMeta.beatSec
  if (events.length && (beatNow-events[0].at)*sec>=-.20 &&
      (beatNow-events.at(-1).at)*sec<=.15) {
    resolveMiss(null,0,true,l)
  } else keyClick(l===4 ? 2 : l)
}

// 低延迟按轨即时判定（直接读取当前高精度音频时钟，不等下一帧 rAF）
// The output clock already accounts for device latency. Only subtract the
// time this event spent waiting for the main thread, never a second offset.
function inputBeat(event) {
  const now = clockSource.now()
  const age = performance.now() - event.timeStamp
  if (!(event.timeStamp > 0 && age > 0)) return now
  // Do not reinterpret stale input as a new hit on a later beat.
  if (event.timeStamp < inputEpoch || age > MAX_INPUT_QUEUE_MS) return null
  return now - age / (1000 * chartsMeta.beatSec)
}

function pressLane(l, event) {
  if (mode !== 'fight' || document.hidden || !clockSource) return
  laneFeedback[l].press = 1

  const curBeat = inputBeat(event)
  if (curBeat===null) return
  const beatSec = chartsMeta.beatSec || (60 / chartsMeta.bpm)

  // Re-gripping a live hold is not a second tap.
  const brokenSlide = events.find(n => {
    if (n.done || !n.holding || curBeat>=n.at+n.duration || n.holdReleaseAt < 0) return false
    const targetLane = n.type === 'slide' ? slideLaneAt(n, curBeat) : n.lane
    return Math.abs(l - targetLane) <= 0.85
  })
  if (brokenSlide) {
    brokenSlide.holdReleaseAt = -1
    return
  }

  // A finger may follow a slide or re-grip a hold without creating a stray tap.
  if (events.some(n=>n.holding && curBeat<n.at+n.duration && Math.abs(l-slideLaneAt(n,curBeat))<=.72)) return
  const candidate = nearestInput(curBeat,l,false)
  if (event.pointerType==='touch' && candidate?.type==='flick') {
    const pointer=activePointers.get(event.pointerId)
    if(pointer) pointer.flickTarget=candidate
    return
  }
  if (bounced(l,curBeat*beatSec*1000)) return
  if (!candidate) {
    if (event.type!=='pointermove') emptyPress(l,curBeat)
    return
  }
  judgeCandidate(candidate,curBeat)
}

function nearestInput(curBeat, laneIndex, flickOnly) {
  const win = getWindows()
  let best = null, distance = Infinity
  for (const n of events) {
    if (n.done || n.holding || (laneIndex>=0 && n.lane!==laneIndex)) continue
    const flick = n.type==='flick'
    if (flickOnly && !flick) continue
    const ms = (curBeat-n.at)*chartsMeta.beatSec*1000
    if (ms < -win.earlyBad*1.15) break
    if (!gradeInput(ms,win,flick)) continue
    if (laneIndex>=0) return n
    if (Math.abs(ms)<distance) {
      best = n
      distance = Math.abs(ms)
    }
  }
  return best
}

function judgeCandidate(n, curBeat) {
  const ms = (curBeat-n.at)*chartsMeta.beatSec*1000
  const grade = gradeInput(ms,getWindows(),n.type==='flick')
  if (grade==='BAD') resolveMiss(n,ms,true)
  else resolveHit(grade,n,ms)
}

// Touch is judged on the stroke, not on initial contact. Space remains global.
function triggerFlickAny(event, preferredLane = -1) {
  if (mode !== 'fight' || document.hidden || !clockSource) return false
  const curBeat = inputBeat(event)
  if (curBeat===null) return false
  const n = nearestInput(curBeat,preferredLane,true)
  if (preferredLane<0 && bounced(4,curBeat*chartsMeta.beatSec*1000)) return true
  if (!n) {
    if (preferredLane<0) emptyPress(4,curBeat)
    return preferredLane<0
  }
  if (bounced(n.lane,curBeat*chartsMeta.beatSec*1000)) return false
  judgeCandidate(n,curBeat)
  return true
}

// 零数组分配更新键槽按下态
function syncLaneButtons() {
  for (let i = 0; i < 4; i++) {
    let down = laneHoldCount[i] > 0
    if (!down) {
      for (const st of activePointers.values()) {
        if (st.lane === i) { down = true; break }
      }
    }
    heldLanes[i] = down
    laneButtons[i].classList.toggle('pressed', down)
  }
}

// 键盘：D / F / J / K + Space (Flick 重斩) + Esc 暂停 + R 一键重开
const KEY_MAP = { KeyD: 0, KeyF: 1, KeyJ: 2, KeyK: 3 }
addEventListener('keydown', e => {
  if (tuning.open || e.repeat) return
  if (e.code === 'Escape') {
    if (mode === 'fight') { e.preventDefault(); pauseGame() }
    else if (mode === 'paused') { e.preventDefault(); resumeGame() }
    return
  }
  if (e.code === 'KeyR' && (mode === 'fight' || mode === 'paused' || mode === 'end')) {
    e.preventDefault(); start(); return
  }
  if (e.code === 'Enter' && mode === 'home' && !$('#play').disabled && document.activeElement.tagName !== 'BUTTON') {
    start(); return
  }
  if (mode !== 'fight') return
  if (e.code === 'Space') {
    e.preventDefault()
    if (!triggerFlickAny(e)) keyClick(2)
    return
  }
  const l = KEY_MAP[e.code]
  if (l === undefined) return
  e.preventDefault()
  laneHoldCount[l] = 1
  syncLaneButtons()
  pressLane(l, e)
})
addEventListener('keyup', e => {
  const l = KEY_MAP[e.code]
  if (l === undefined) return
  laneHoldCount[l] = Math.max(0, laneHoldCount[l] - 1)
  syncLaneButtons()
})

// 真多点触控：逐 pointerId 追踪跨轨折线 Slide 拖动 + 上划触发 Flick 重斩
const lanesEl = $('#lanes')
function laneFromClientX(clientX, rect) {
  return Math.max(0, Math.min(3, Math.floor(((clientX - rect.left) / Math.max(1, rect.width)) * 4)))
}
lanesEl.addEventListener('pointerdown', e => {
  if (mode !== 'fight') return
  e.preventDefault()
  const rect = lanesEl.getBoundingClientRect()
  const l = laneFromClientX(e.clientX, rect)
  activePointers.set(e.pointerId, { lane: l, startX:e.clientX, startY:e.clientY, rect, flicked:false })
  try { lanesEl.setPointerCapture(e.pointerId) } catch {}
  syncLaneButtons()
  pressLane(l, e)
})
function swipeUp(st, e) {
  const dy = st.startY - e.clientY
  if (st.flicked || dy < 16 || dy < Math.abs(e.clientX-st.startX)*.8) return false
  if (!triggerFlickAny(e, st.lane)) return false
  st.flicked = true
  return true
}
lanesEl.addEventListener('pointermove', e => {
  const st = activePointers.get(e.pointerId)
  if (!st || st.flicked || swipeUp(st,e)) return
  // Keep a pending flick on its original lane through small lateral drift.
  // The stroke itself still has to meet the normal direction and time windows.
  if(st.flickTarget && !st.flickTarget.done &&
      Math.abs(e.clientX-st.startX)<st.rect.width/4) return
  st.flickTarget=null
  const next = laneFromClientX(e.clientX, st.rect)
  if (next !== st.lane) {
    // Ignore small finger drift around a divider, without delaying a real slide.
    const middle = st.rect.left + (st.lane+.5)*st.rect.width/4
    if (Math.abs(e.clientX-middle) < st.rect.width/8+5) return
    st.lane = next
    st.startX = e.clientX
    st.startY = e.clientY
    syncLaneButtons()
    // 只有不在滑条跟随中才触发单点新音符判定
    const curBeat = clockSource?.now?.() ?? 0
    const onActiveSlide = events.some(n => !n.done && n.holding && Math.abs(next - slideLaneAt(n, curBeat)) <= 0.85)
    if (!onActiveSlide) pressLane(next, e)
  }
})
const endPointer = e => {
  const st = activePointers.get(e.pointerId)
  if (st && e.type==='pointerup' && e.pointerType==='touch') swipeUp(st,e)
  if (activePointers.delete(e.pointerId)) syncLaneButtons()
}
lanesEl.addEventListener('pointerup', endPointer)
lanesEl.addEventListener('pointercancel', endPointer)
lanesEl.addEventListener('lostpointercapture', endPointer)

function suspendPlay(){
  if(mode==='fight') pauseGame()
  else if(mode==='countdown'){
    clearInterval(countdownTimer)
    screen('paused')
  }
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)suspendPlay()})
window.addEventListener('pagehide',suspendPlay)

function isLaneNearHeld(targetLaneFloat) {
  for (let i = 0; i < 4; i++) {
    if (heldLanes[i] && Math.abs(i - targetLaneFloat) <= 0.72) return true
  }
  return false
}

function updateJudgementsAndHolds() {
  const win = getWindows()
  const beatSec = chartsMeta.beatSec || (60 / chartsMeta.bpm)
  const durBeats = clockSource?.totalBeats || 150
  const scanGapMs = (b-previousScanBeat)*beatSec*1000
  previousScanBeat = b

  const elapsedSec = clockSource?.elapsedSec?.() ?? 0
  if (!introHeyDone && elapsedSec >= 0.9 && elapsedSec <= 4.6) {
    introHeyDone = true
    popHey(1500)
  }

  for (let i = 0; i < events.length; i++) {
    const n = events[i]
    if (n.done) continue
    if (n.holding) {
      const endBeat = n.at + n.duration
      const curTarget = n.type === 'slide' ? slideLaneAt(n, b) : n.lane
      const nearHeld = isLaneNearHeld(curTarget)
      if (nearHeld) {
        n.holdReleaseAt = -1
        while (b - n.lastTickBeat >= 0.25 && n.lastTickBeat + 0.25 <= endBeat + 0.02) {
          n.lastTickBeat += 0.25
          if (n.lastTickBeat > b-.25 && n.lastTickBeat < endBeat &&
              Math.round((n.lastTickBeat-n.at)*4)%2===0) hitDetail('pulse', Math.round(curTarget))
          laneFeedback[Math.round(curTarget)].hit = 0.72
          hudDirty = true
        }
      } else {
        if (n.holdReleaseAt < 0) n.holdReleaseAt = b
        const grace = win.holdReleaseGraceMs + (n.type==='slide' ? 30 : 0)
        if ((b-n.holdReleaseAt)*beatSec*1000 > grace) {
          resolveMiss(n,(b-endBeat)*beatSec*1000,false,n.lane,true)
        }
      }
      if (!n.done && b >= endBeat) {
        n.holding = false
        n.done = true
        n.success = true
        hitDetail('release',Math.round(curTarget))
        laneFeedback[Math.round(curTarget)].hit = 1
        hudDirty = true
      }
    } else {
      const lateMs = (b - n.at) * beatSec * 1000
      const deadline = win.good*(n.type==='flick' ? 1.15 : 1)
      if (lateMs > deadline) {
        // A long frame can run before already queued input. Defer the first
        // expiry crossing for one scan; gradeInput still uses the original
        // timestamp and unchanged windows. Never defer at the song end.
        if (scanGapMs>40 && lateMs-scanGapMs<=deadline &&
            lateMs<=deadline+MAX_INPUT_QUEUE_MS && !clockSource?.isEnded?.()) continue
        resolveMiss(n, lateMs, false)
      }
    }
  }
  if (hudDirty) status()
  if (comboPending) {
    comboPending = false
    if (combo >= 2 && !reducedMotion()) {
      comboPop.currentTime = 0
      comboPop.play()
    }
  }

  for (let i = 0; i < 4; i++) {
    let next = null
    for (let j = 0; j < events.length; j++) {
      const n = events[j]
      if (!n.done && !n.holding && n.lane === i) { next = n; break }
    }
    const dist = next ? next.at - b : 99
    laneButtons[i].classList.toggle('guide', !!next && dist <= (next.tutorial ? 2.4 : 1.15) && dist >= -0.25)
  }
  progressEl.style.transform = 'scaleX(' + clamp(b / Math.max(1, durBeats)) + ')'
}

function frame(now) {
  const dt = held ? 0 : Math.min(0.075, (now - last) / 1000)
  last = now; time += dt; frames++; elapsed += dt
  if (elapsed > 2) {
    if (frames < 72 && ratio > 0.78) { ratio = Math.max(0.75, ratio * 0.86); renderer.setPixelRatio(ratio) }
    elapsed = frames = 0
  }
  if (held && mode === 'end') {
    renderer.info.reset()
    renderer.render(scene, camera)
    requestAnimationFrame(frame)
    return
  }

  const active = mode === 'fight' && !!clockSource
  const showTrack = active || mode === 'paused' || mode === 'countdown'
  if (active) {
    b = clockSource.now()
    updateJudgementsAndHolds()
    if (clockSource.isEnded?.()) finish()
  }

  const pulse = showTrack && b >= 0 ? Math.exp(-6 * (b % 1)) : 0
  const delta = (mode === 'paused' || mode === 'countdown') ? 0 : dt
  burst = Math.max(0, burst - delta * 4.2)

  // Fast attack, slower recovery. Avoid skipping the cut on a long frame.
  if (slashT > 0) {
    slashT += slashT < .2 ? Math.min(.15, delta*6.5) : delta*3.8
    if (slashT >= 1) slashT = 0
  }
  if (jump > 0) { jump = Math.max(0, jump - delta * 3.8); wasAir = true }
  else if (wasAir) { wasAir = false; landSquash = 1 }
  landSquash = Math.max(0, landSquash - dt * 5.2)

  for (let i = 0; i < 4; i++) {
    const fb = laneFeedback[i]
    fb.press = Math.max(0, fb.press - dt * 6.5)
    fb.hit = Math.max(0, fb.hit - dt * 3.8)
    fb.wrong = Math.max(0, fb.wrong - dt * 3.2)
  }

  hitTime -= dt
  if (hitTime <= 0 && hitEl.textContent !== '') { hitEl.textContent = ''; hitFlEl.textContent = '' }

  const songSec = clockSource?.elapsedSec?.() ?? 0
  const cue=stageCue(chartsMeta,songSec,showTrack,chartsMeta===defaultMeta)
  const section=chartsMeta.sections?.find(s=>songSec>=s.startSec && songSec<s.endSec)?.id || ''
  const hot=cue.hot
  chorus=cue.level
  const palette=palettes[actors?.info().id]||palettes['minato-penguin']
  const phase=cue.beat*2*Math.PI/palette[2]
  drive = Math.max(0,drive-dt*1.7)
  milestone = Math.max(0,milestone-dt*2.1)
  const fever = reducedFlash() || !showTrack ? 0 : chorus
  const strikePower = impactType === 'damage' ? 0 : burst
  const intensity = fever*(.54+.56*pulse+.36*strikePower+.14*milestone)
  breath = reducedMotion() ? 0 : fever*.009*(.5-.5*Math.cos(phase))
  atmosphere(palette,fever)
  const stage=drawStage(palette,phase,fever,lowQuality,reducedMotion(),showTrack)
  const kick = reducedMotion() ? 0 : (.12*chorus + .15*milestone)
  // Finish the dolly before the earliest spawn (5s intro minus 2.05s
  // approach and 150ms calibration). Keep the camera independent of speed.
  if (showTrack) zoom = .14 * clamp(songSec / .55) + .86 * clamp((songSec - 1.35) / 1.35)
  else zoom *= 1 - Math.min(1, dt * 4.5)
  const z = smooth(zoom), a = camera.aspect
  driftX += (mouseX - driftX) * dt * 3
  driftY += (mouseY - driftY) * dt * 3

  lastRail = rail
  rail += (lane - rail) * (1 - Math.exp(-32 * dt))
  if (Math.abs(lane - rail) < 0.002) rail = lane
  const railVel = dt > 0 ? (rail - lastRail) / dt : 0
  const bank = Math.max(-1, Math.min(1, -railVel * 0.15))

  // Ballistic jump and cut share a timer, so a following tap cannot cancel the landing.
  const leap = 4*jump*(1-jump) * (reducedMotion() ? .24 : 1)
  const cutPhase = 1-jump
  const windup = clamp(cutPhase/.35)
  const downstroke = clamp((cutPhase-.35)/.43)
  const recovery = clamp((cutPhase-.78)/.22)
  const lift = windup*(2-windup) - downstroke*downstroke
  const chop = downstroke*downstroke - recovery
  const railWorldX = mix(LANE_X[0], LANE_X[3], rail / 3)

  // 竖屏镜头更远，主角向镜头靠近，留出跳跃和判定环间距。
  ronin.position.set(
    mix(portrait ? Math.max(0.35, a * 0.72) : Math.min(1.38, a * 4.35 * 0.18), railWorldX, z),
    0.004 + z * (0.02 + leap * .34 - landSquash * 0.05),
    mix(0, portrait ? 2.78 + Math.max(0, 5.2 / a - 11.25) * .37 : 1.43, z) + z*leap*.53
  )
  ronin.rotation.set(
    z * (-.10 + .14*lift - .32*chop),
    mix(driftX * 0.35, Math.PI + bank * 0.24, z),
    z * (bank * .23 + Math.sin(slashT * Math.PI) * (side<2 ? .17 : -.17)*(1+kick)),
    'YXZ'
  )
  const baseSc = mix(1.0, 0.58, z)
  const sq = 1 - landSquash * 0.10
  ronin.scale.set(baseSc * (1 + landSquash * 0.07), baseSc * sq, baseSc * (1 + landSquash * 0.07))

  if (penguinMixer && mode !== 'paused') {
    penguinMixer.update(active ? (delta * (1.35+kick+intensity*.08)) : dt)
  }
  if (penguinHeadBone && !showTrack) {
    penguinHeadBone.rotation.z += driftX * 0.18
  }

  if (penguinKatanaSocket) {
    penguinKatanaSocket.getWorldPosition(tmpWorldPos)
    blade.position.copy(ronin.worldToLocal(tmpWorldPos))
    const swing = slashT > 0 && slashT <= 0.34
      ? Math.sin((slashT / 0.34) * Math.PI * 0.85) * 1.9
      : slashT > 0.34 ? (1 - (slashT - 0.34) / 0.66) * 0.42 : 0
    // Sweep in the foreground, toward the struck pair of lanes.
    const direction=side<2 ? -1 : 1
    const cut=swing*(1+kick*.48)
    const tilt = jump > 0 ? -.55 - 1.02*lift + .42*chop : -.55-cut*(direction<0 ? 1.28 : .54)
    blade.rotation.set(.28, -.35*z-.19*cut, tilt, 'YXZ')
    blade.scale.setScalar(0.82)
    blade.position.sub(tmpWorldPos.copy(grip).multiplyScalar(blade.scale.x).applyQuaternion(blade.quaternion))
    blade.visible = true
  } else {
    const swing = slashT > 0 ? Math.sin(slashT * Math.PI) * 1.4 : 0
    blade.rotation.set(0, -0.25 * z, -swing, 'YXZ')
    blade.position.copy(grip).applyQuaternion(blade.quaternion).negate().add(grip)
  }

  actors?.draw(delta,mode,cue.beat,hot,scorePoints,reducedMotion(),reducedFlash())
  if (heyBubble.classList.contains('show') && z > .65) {
    heyBubble.style.left = '50%'
    heyBubble.style.top = portrait ? '22%' : '17%'
  } else if (heyBubble.classList.contains('show')) {
    tmpWorldPos.set(ronin.position.x, ronin.position.y + 1.98, ronin.position.z).project(camera)
    heyBubble.style.left = `${(tmpWorldPos.x * 0.5 + 0.5) * innerWidth}px`
    heyBubble.style.top = `${(-tmpWorldPos.y * 0.5 + 0.5) * innerHeight}px`
  }

  animateParts(time, z, 0, 0, 1)
  const distance = Math.max(0, b) * 4
  trail(dt, active && !reducedFlash() && !reducedMotion() && (jump>0 || (impactType!=='damage' && slashT>0)),
    Math.min(1,burst*(.53+.36*drive+.35*chorus+.23*milestone)+.9*chop),
    jump>0 || milestone>.5 ? 0xffae34 : LANE_COLORS[side])
  // 抬高追尾机位，确保远近音符间距均匀且 D/F/J/K 四圈上方零遮挡
  const homeZ = portrait ? Math.max(5.8, 2.55 / a) : Math.max(4.05, 3.65 / a)
  const runZ = portrait ? Math.max(8.6, 5.2 / a) : 6.65
  const camZ = mix(homeZ, runZ, z)
  setFxState(reducedFlash() ? 0 : Math.min(1, 0.25 * pulse + 0.56 * burst), impactType === 'flick' ? 0xffae34 : showTrack && combo >= 20 ? 0xffde6a : burst > 0.1 ? LANE_COLORS[side] : 0x38f2ff)
  weather(dt, time, intensity)

  camera.position.set(
    driftX*.28*(1-z),
    mix(1.18, portrait ? 4.85 : 4.55, z) - driftY * 0.12 * (1 - z),
    camZ
  )
  camera.lookAt(
    0,
    mix(1.06, portrait ? 0.18 : 0.25, z),
    (portrait ? -6.2 : -5.15) * z
  )
  camera.fov = mix(40, portrait ? 62 : 58, z)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  scroll(distance, reducedFlash()?0:pulse, showTrack, intensity, breath)
  drawTrack(events, b, reducedFlash()?0:pulse, showTrack, combo, reducedFlash()?null:laneFeedback, settings.scrollSpeed, heldLanes, lastHitNote, chartsMeta.beatSec, camera.matrixWorldInverse.elements, settings, fever,palette,reducedMotion()?0:phase)

  renderer.info.reset()
  renderer.render(scene, camera)
  const { calls, triangles } = renderer.info.render
  window.__THREE_GAME_DIAGNOSTICS__ = {
    stage, palette, songSec, lowQuality, renderer: { calls, triangles, ...renderer.info.memory, dpr: renderer.getPixelRatio(), programs: renderer.info.programs.length },
    beat: b, section, chorus, fever, intensity, breath, reduceShake:reducedMotion(), reduceFlash:reducedFlash(), mode, combo, maxCombo, score: scorePoints, accuracy: accuracy(),
    judged: judgedCount, perfect: counts.PERFECT, great: counts.GREAT, good: counts.GOOD, bad: counts.BAD, miss: counts.MISS,
    difficulty: settings.difficulty, lengthMode: settings.lengthMode, scrollSpeed: settings.scrollSpeed,
    approachMs: approachTimeMs(settings.scrollSpeed), lastHitMs,
    rail, lane, jump, chop, slashT, actor: actors?.info().id, character: actors?.info(), sync: clockSource?.sync?.() ?? null
  }
  effects()
  requestAnimationFrame(frame)
}

async function loadMinatoPenguin() {
  const gltf = await new GLTFLoader().loadAsync(cast[0].path)
  const model = gltf.scene
  if (!model.getObjectByName('SOCKET_Katana') || !model.getObjectByName('Head') ||
      !['idle','waddle'].every(name => gltf.animations.some(clip => clip.name === name))) {
    throw new Error('Incomplete Minato character')
  }
  for (const child of ronin.children) child.visible = child === blade
  penguinRoot = model
  penguinRoot.scale.setScalar(1.02)
  actors=mountCast(ronin,penguinRoot,blade)
  // The alley uses unlit shaders. Give only the PBR character a cool sky
  // and a pink rim so the dark plumage separates from the wet pavement.
  const rim = new DirectionalLight(0xff77ac, 1.65)
  rim.position.set(-3, 4, -4)
  scene.add(new HemisphereLight(0xd8f5ff, 0x9895c2, 1.45), rim)

  penguinKatanaSocket = penguinRoot.getObjectByName('SOCKET_Katana')
  penguinHeadBone = penguinRoot.getObjectByName('Head')
  penguinMixer = new AnimationMixer(penguinRoot)
  for (const clip of gltf.animations) {
    penguinActions[clip.name] = penguinMixer.clipAction(clip)
  }
  if (penguinActions.idle) {
    penguinActive = penguinActions.idle
    penguinActive.play()
  }
}

// Exercise the first-hit shaders and upload their textures before the song clock starts.
function warmHitEffects() {
  const view = camera.clone()
  view.position.set(0, 4.55, 6.65)
  view.lookAt(0, .25, -5.15)
  view.fov = 58
  view.updateProjectionMatrix()
  view.updateMatrixWorld()
  const feedback = laneFeedback.map(f => ({ ...f, hit: 1 }))
  const warmEvents = [
    { at: 0.5, lane: 0, type: 'tap', duration: 0, chordId: 1, chordCount: 2, tutorial: true, done: false, holding: false },
    { at: 0.5, lane: 2, type: 'tap', duration: 0, chordId: 1, chordCount: 2, tutorial: false, done: false, holding: false },
    { at: 0.6, lane: 1, type: 'flick', duration: 0, chordId: 0, chordCount: 1, done: false, holding: false },
    {
      at: 0, lane: 0, type: 'slide', duration: 2,
      nodes: [{ at: 0, lane: 0 }, { at: 1, lane: 1 }, { at: 2, lane: 2 }],
      chordId: 0, chordCount: 1, done: false, holding: true, holdBroken: false
    }
  ]
  scroll(25, 1, true, 1, 0)
  drawTrack(warmEvents, 0.2, 1, true, 25, feedback, settings.scrollSpeed, [true, true, false, false], null, chartsMeta.beatSec, view.matrixWorldInverse.elements, settings, 1)
  for (let i = 0; i < 2; i++) trail(.01, true, 1, 0xffffff)
  renderer.render(scene, view)
  renderer.clear()
  trail(0, false)
  scroll(0, 0, false, 0, 0)
  drawTrack([], 0, 0, false)
}

async function warmCombatDom() {
  const judgeBox = $('#judge-line-box')
  const els = [lanesEl, comboSideEl, judgeBox]
  try {
    lanesEl.style.display = 'grid'
    comboSideEl.style.display = 'flex'
    judgeBox.style.display = 'flex'
    for (const el of els) {
      el.style.opacity = '0.01'
      el.style.pointerEvents = 'none'
    }
    comboSideEl.classList.add('active')
    comboNumEl.textContent = '2'
    hitEl.textContent = 'PERFECT'
    hitEl.style.color = '#38f2ff'
    hitFlEl.textContent = 'FAST'
    hitFlEl.className = 'fast'
    laneButtons[0].classList.add('pressed')
    laneButtons[1].classList.add('guide')
    hitFlashes[0].flash.currentTime = 0
    hitFlashes[0].flash.play()
    hitFlashes[1].miss.currentTime = 0
    hitFlashes[1].miss.play()
    hitFlashes[1].missGlow.currentTime = 0
    hitFlashes[1].missGlow.play()
    comboPop.currentTime = 0
    comboPop.play()
    ctx.fillStyle = 'rgba(255,20,58,0.01)'
    ctx.fillRect(0, 0, 4, 4)
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
  } finally {
    hitFlashes[0].flash.cancel()
    hitFlashes[1].miss.cancel()
    hitFlashes[1].missGlow.cancel()
    comboPop.cancel()
    laneButtons[0].classList.remove('pressed')
    laneButtons[1].classList.remove('guide')
    comboSideEl.classList.remove('active')
    comboNumEl.textContent = '0'
    hitEl.textContent = ''
    hitEl.style.color = ''
    hitFlEl.textContent = ''
    hitFlEl.className = ''
    for (const el of els) {
      el.style.display = ''
      el.style.opacity = ''
      el.style.pointerEvents = ''
    }
    ctx.clearRect(0, 0, fx.width, fx.height)
  }
}

async function boot() {
  loading = true
  await load({ classicActors: false })
  oni.visible = false
  scroll = makeLoop()
  drawTrack = track()
  setTheme('A')

  const [chartData] = await Promise.all([
    loadCharts(),
    loadMinatoPenguin()
  ])
  defaultMeta = chartsMeta = chartData.meta
  updateSettingsUI()
  if (!query.has('inspect')) {
    preloadAizoBuffer().then(buf => { aizoBuffer = buf }).catch(() => {})
  }
  warmHitEffects()
  await warmCombatDom()
  loading = false
  picker.disabled = upload.disabled = false
  $('#play').disabled = false
  requestAnimationFrame(frame)
}

renderer.info.autoReset = false
const ready = boot()
ready.catch(error => {
  console.error(error)
  $('#play strong').textContent = '加载失败'
  $('#play em').textContent = '请刷新重试'
})

if (query.has('inspect')) {
  window.__THREE_GAME_TEST_HOOKS__ = {
    finishInputTest: finish,
    setPausedForScreenshot(v) { held = v },
    setSpeed(v) { settings = setSettings({ scrollSpeed: v }); updateSettingsUI() },
    getEvents() { return events.map(n => ({ at: n.at, lane: n.lane, key: n.key, type: n.type, duration: n.duration, nodes: n.nodes })) },
    projectedLayout() {
      const xy = z => LANE_X.map(x=>{
        const p=tmpWorldPos.set(x,.105,z).project(camera)
        return [(p.x+1)*innerWidth/2,(1-p.y)*innerHeight/2]
      })
      return {start:xy(spawnDepth(camera.matrixWorldInverse.elements,settings.distance,-1.56)),end:xy(-1.56)}
    },
    clearance() {
      // Compare the projected skinned character and blade against the near
      // edge of both inner judgment rings. Only sampled explicitly by QA.
      let top = Infinity
      ronin.traverseVisible(mesh => {
        if (!mesh.isMesh) return
        for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
          mesh.getVertexPosition(i, tmpWorldPos)
          tmpWorldPos.applyMatrix4(mesh.matrixWorld).project(camera)
          top = Math.min(top, (1 - tmpWorldPos.y) * innerHeight / 2)
        }
      })
      const edge = Math.max(...LANE_X.slice(1,3).map(x =>
        (1 - tmpWorldPos.set(x, .052, -1.56 + .46).project(camera).y) * innerHeight / 2))
      return { gap: top - edge, action: penguinActive?.getClip().name, time: penguinActive?.time }
    },
    mobileSnapshot(){return {held:[...heldLanes],pointers:activePointers.size,audio:audioBus().context?.state}},
    hitSnapshot() {
      return { judged:judgedCount, perfect:counts.PERFECT, great:counts.GREAT, good:counts.GOOD, bad:counts.BAD, miss:counts.MISS, lastHitMs, combo, maxCombo, score:scorePoints, accuracy:accuracy(), extraBad }
    },
    getClockElapsedSec() { return clockSource?.elapsedSec?.() ?? 0 },
    noteTargetSec(n) { return chartsMeta.firstBeatSec + n.at * chartsMeta.beatSec + settings.offsetMs/1000 },
    // Drive the actual input handlers against a controllable song clock in QA.
    async startInputTest(difficulty) {
      await ready
      settings = {...settings,difficulty,offsetMs:0}
      let position = 0, advancingSince = null
      const now = () => position + (advancingSince===null ? 0 :
        (performance.now()-advancingSince)/(1000*chartsMeta.beatSec))
      await start({now, elapsedSec:()=>chartsMeta.firstBeatSec+now()*chartsMeta.beatSec,
        totalBeats:chartsMeta.totalBeatsShort, isEnded:()=>false, stop(){}})
      return (ms, live=false) => {
        // During a queue test audio keeps playing through the handler itself.
        advancingSince = live ? performance.now() : null
        b = position = ms/(chartsMeta.beatSec*1000)
        updateJudgementsAndHolds()
      }
    },
    async startRealSyncTest() {
      await ready
      settings = setSettings({ difficulty: 'simple', lengthMode: 'short', offsetMs: 0 })
      updateSettingsUI()
      if (!selectedPack && !aizoBuffer) aizoBuffer = await preloadAizoBuffer()
      await start(null)
    },
    async setState(state) {
      await ready
      const beatAt = {
        'intro-hey': -0.2,
        'gate': 24.4,
        'active-play': 84.5,
        'hard-burst': 101.82,
        'chorus': 101.82,
        'flick-impact': 94.05,
        'impact': 92.05,
        'late-run': 230.2,
        'miss': 29.0,
        'wrong-lane': 29.0,
        'result': 315.0
      }[state]
      if (beatAt === undefined) throw Error(state)
      if (state === 'hard-burst' || state === 'chorus' || state === 'flick-impact') {
        settings = setSettings({ difficulty: 'hard', lengthMode: 'short' })
        updateSettingsUI()
      }
      let position = 0
      const startWall = performance.now()
      const useLiveClock = false
      const mockSec = () => Math.max(0, chartsMeta.firstBeatSec + position * chartsMeta.beatSec)
      await start({
        durationSec: 95,
        totalBeats: 312,
        elapsedSec: () => useLiveClock ? (chartsMeta.firstBeatSec + beatAt * chartsMeta.beatSec + (performance.now() - startWall) / 1000) : mockSec(),
        now: () => useLiveClock ? (beatAt + (performance.now() - startWall) / (chartsMeta.beatSec * 1000)) : position,
        isEnded: () => state === 'result',
        duck() {}, stop() {}, pause() {}, resume() {}
      })
      if (state === 'intro-hey') {
        position = -0.2
        popHey(5000)
        zoom = 0.08
      } else {
        replaying=true
        for (const n of events) {
          if (n.at > beatAt) break
          position = n.at
          if ((state === 'miss' || state === 'wrong-lane') && Math.abs(n.at - 28.0) < 1.2) {
            resolveMiss(n, 240, false)
          } else {
            resolveHit('PERFECT', n, 0)
            if (n.type === 'hold' || n.type === 'slide') { n.holding = false; n.done = true; n.success = true }
          }
        }
        replaying=false
        comboPending=false
        status()
        clearTimeout(heyTimer); heyBubble.classList.remove("show")
        position = beatAt

        zoom = 1; rail = lane; lastRail = lane
        if (state === 'flick-impact') {
          impactType = 'flick'
          hue = '#ff7c2c'
          burst = 0.96
          slashT = 0.16
          jump = .78
          showJudge('PERFECT', '#ffae34', '', 2.0)
        } else {
          jump = 0
          slashT = state === 'impact' ? 0.16 : 0
          burst = state === 'impact' ? 0.85 : 0
        }
        if (state === 'result') finish()
      }
      time = Math.max(0, position * chartsMeta.beatSec)
      return { state }
    }
  }
}
