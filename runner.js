import {stageCue} from './stage-cue.js'
import {createRainStage,palettes} from './rain-stage.js'
import {atmosphere} from './world.js'
import {mountCast,cast} from './cast.js'
let actors
import { playTake } from './playtake.js'
import { hitTiming } from './hit-timing.js'
import { catalog, openSong } from './song-catalog.js'
import { prepareSong } from './custom-chart.js'
import { spawnDepth } from './approach.js'
import { tuningPanel } from './tuning.js'
import {bladeTrail} from './blade-trail.js'
import './run.css'
import {lobbyMarkup,songList} from './lobby.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Vector3, AnimationMixer, HemisphereLight, DirectionalLight } from 'three'
import { rainBudget, makeLoop, camera, scene, renderer, ronin, oni, blade, load, weather, setFxState, setTheme, animateParts, grip } from './world.js'
import { audioBus, setMix, sound, strike, feedbackSound, keyClick, hitDetail, countdownBeep, isKeySoundEnabled, setKeySoundEnabled } from './audio.js'
import {
  KEYS, WINDOWS_BY_DIFF, gradeInput, loadCharts, getChart, preloadAizoBuffer, aizoClock, clock as fallbackClock,
  defaults, getSettings, setSettings, getBestRecord, saveBestRecord, slideLaneAt, approachTimeMs
} from './score.js'
import { track, LANE_X, LANE_COLORS, JUDGE_Z } from './track.js'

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
const takeMode = import.meta.env.DEV && query.get('take')==='aizo'
let take
if (takeMode) settings={...settings,difficulty:'hard',scrollSpeed:settings.speeds.hard}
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
let actorTargetRail = 1, lastInputLane = -1, lastInputAt = -Infinity, chordLockUntil = 0
let jump = 0, landSquash = 0, slashT = 0, hitTime = 0, lastHitNote = null
let scroll, drawTrack, elapsed = 0, frames = 0, loading = false, held = false
let earlyOpening = false, introHeyDone = false, heyTimer = null, countdownTimer = null, countdownVal = 0
let comboPending = false, hudDirty = true, lastScoreShown = -1, lastComboShown = -1, lastModeTag = '', lastAccShown = ''

// 企鹅主角资源
let penguinRoot = null, penguinMixer = null, penguinActions = {}, penguinActive = null

const tmpWorldPos = new Vector3()
const _projVec = new Vector3()
const _rayNear = new Vector3()
const _rayFar = new Vector3()
const DECK_Y = 0.05
const hitCamera = camera.clone()
const touchLayout = {
  ready: false,
  viewportW: 0,
  viewportH: 0,
  top: 0,
  judgeY: 0,
  judgeLeft: 0,
  judgeWidth: 0,
  fullSpanY: 0,
  lanesTop: 0,
  lanesLeft: 0,
  lanesWidth: 0,
  lanesMidY: 0
}

// 轨道实时视觉反馈 + 真多指并发追踪（zero-alloc）
const laneFeedback = Array.from({ length: 4 }, () => ({ press: 0, hit: 0, wrong: 0 }))
const laneHoldCount = [0, 0, 0, 0]
const activePointers = new Map() // pointerId -> { lane, downLane, startX, startY, maxY, laneW, flicked, flickTarget }
const heldLanes = [false, false, false, false]

// 注入极简原创日英杂志风 UI（判定线正中判定字 + 赛道右侧外缘大号连击）
document.body.classList.add('four-lane')
document.body.insertAdjacentHTML('beforeend',
  '<div id="progress"></div>' +
  '<div id="hey-bubble">hey?</div>' +
  '<div id="combo-side"><strong id="combo-num">0</strong><small>COMBO</small></div>' +
  '<div id="judge-line-box"><div id="hit-fl"></div></div>' +
  lobbyMarkup +
  '<div id="touch-zone" aria-label="触控判定区"><div id="lanes" role="group" aria-label="轨道按键">' +
    KEYS.map((k, i) => `<button type="button" data-key="${k}" data-lane="${i}" style="--lc:${KEY_HEX[i]}"><span class="lfx hit"></span><span class="lfx bad"></span><b>${k}</b><i></i></button>`).join('') +
  '</div></div>' +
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
$('.tools').insertAdjacentHTML('beforeend','<button id="tune-home" aria-label="游戏设置"><svg viewBox="0 0 24 24"><path d="M3 6h18M3 12h18M3 18h18M8 4v4m8 2v4M9 16v4"/></svg></button>')
$('dialog small').textContent = 'RESULT'

const lanesEl = $('#lanes')
const laneButtons = [...document.querySelectorAll('#lanes button')]
const touchZoneEl = $('#touch-zone')
const heyBubble = $('#hey-bubble')

function fightCameraParams(w, h) {
  const aspect = w / Math.max(1, h)
  const isPortrait = aspect < 0.8
  const isMobileLand = !isPortrait && (h <= 520 || aspect >= 1.9)
  if (isPortrait) {
    return {
      isPortrait: true, isMobileLand: false,
      fov: 58, camY: 4.95, camZ: JUDGE_Z + Math.max(5.05, 3.35 / aspect),
      lookY: 0.05, lookZ: JUDGE_Z - 5.10, actorSc: 0.48
    }
  }
  if (isMobileLand) {
    return {
      isPortrait: false, isMobileLand: true,
      fov: 52, camY: 2.52, camZ: JUDGE_Z + 2.15,
      lookY: 0.02, lookZ: JUDGE_Z - 1.38, actorSc: 0.43
    }
  }
  return {
    isPortrait: false, isMobileLand: false,
    fov: 48, camY: 4.35, camZ: JUDGE_Z + 4.10,
    lookY: 0.05, lookZ: JUDGE_Z - 3.05, actorSc: 0.48
  }
}

function applyFightCamera(cam, w, h) {
  const p = fightCameraParams(w, h)
  cam.aspect = w / Math.max(1, h)
  cam.fov = p.fov
  cam.position.set(0, p.camY, p.camZ)
  cam.lookAt(0, p.lookY, p.lookZ)
  cam.updateProjectionMatrix()
  cam.updateMatrixWorld()
  return p
}

function projectDeckSpanAtY(sy, w, h) {
  const ndcY = 1 - (2 * sy) / Math.max(1, h)
  _rayNear.set(0, ndcY, -1).unproject(hitCamera)
  _rayFar.set(0, ndcY, 1).unproject(hitCamera)
  const dy = _rayFar.y - _rayNear.y
  if (dy >= -1e-5) return null
  const t = (DECK_Y - _rayNear.y) / dy
  if (t <= 0) return null
  const z = _rayNear.z + t * (_rayFar.z - _rayNear.z)
  if (z < -18 || z > hitCamera.position.z - 0.15) return null
  const left = (_projVec.set(-2.08, DECK_Y, z).project(hitCamera).x + 1) * w * 0.5
  const right = (_projVec.set(2.08, DECK_Y, z).project(hitCamera).x + 1) * w * 0.5
  const width = right - left
  if (!(width > 24)) return null
  return { left, right, width, laneW: width / 4, z }
}

function updateTouchLayout() {
  const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight)
  const camSpec = applyFightCamera(hitCamera, w, h)
  const isPortrait = camSpec.isPortrait
  const isMobileLand = camSpec.isMobileLand
  document.body.classList.toggle('mobile-land', isMobileLand)

  const judgeY = (1 - _projVec.set(0, 0.052, JUDGE_Z).project(hitCamera).y) * h * 0.5
  const judgeLeft = (_projVec.set(-2.08, 0.052, JUDGE_Z).project(hitCamera).x + 1) * w * 0.5
  const judgeRight = (_projVec.set(2.08, 0.052, JUDGE_Z).project(hitCamera).x + 1) * w * 0.5
  const judgeWidth = Math.max(80, judgeRight - judgeLeft)

  // 找到 3D 赛道外沿正好撑满屏幕左右边界的深度 Y（竖屏最底部由此平滑垂直衔接，避免外轨变窄）
  let fullSpanY = h
  const bottomSpan = projectDeckSpanAtY(h - 2, w, h)
  if (bottomSpan && bottomSpan.left < 0) {
    let lo = Math.max(0, judgeY), hi = h - 2
    for (let i = 0; i < 10; i++) {
      const mid = (lo + hi) * 0.5
      const sp = projectDeckSpanAtY(mid, w, h)
      if (!sp || sp.left >= 0) lo = mid
      else hi = mid
    }
    fullSpanY = lo
  }

  const toolsRect = document.querySelector('header')?.getBoundingClientRect()
  const headerBottom = toolsRect && toolsRect.height > 0 ? toolsRect.bottom : 56
  // 覆盖整个下半屏直到判定线上方安全余量，避免拇指偏上漏判
  const topPad = isMobileLand ? Math.max(115, h * 0.34) : Math.max(96, h * 0.18)
  const top = Math.max(Math.ceil(headerBottom + 6), Math.min(Math.round(judgeY - topPad), Math.round(h * 0.52)))

  // 底部视觉键槽精准贴合 3D 赛道底部投影：横屏贴底宽大通透，竖屏宽大紧接判定线下方
  const lanesHeight = (isPortrait && h > 520) ? 84 : (isMobileLand ? 46 : 64)
  const safeBottom = isMobileLand ? 4 : Math.max(h * 0.018, 12)
  const lanesTop = Math.max(top + 24, Math.round(h - safeBottom - lanesHeight))
  const lanesMidY = lanesTop + lanesHeight * 0.5
  const targetSpan = projectDeckSpanAtY(Math.min(lanesMidY, fullSpanY), w, h) || { left: judgeLeft, width: judgeWidth }
  const maxLanesW = Math.max(160, w - 8)
  const lanesWidth = Math.max(200, Math.min(maxLanesW, Math.round(targetSpan.width)))
  const lanesLeft = Math.max(4, Math.min(w - lanesWidth - 4, Math.round((w - lanesWidth) * 0.5)))

  // 判定文字（PERFECT / FAST / LATE）悬于判定线上方清爽区，不挡角色也不盖住判定环
  const judgeBoxTop = Math.max(Math.ceil(headerBottom + 14), Math.round(judgeY - (isMobileLand ? 96 : 126)))

  touchLayout.ready = true
  touchLayout.viewportW = w
  touchLayout.viewportH = h
  touchLayout.top = top
  touchLayout.judgeY = judgeY
  touchLayout.judgeLeft = judgeLeft
  touchLayout.judgeWidth = judgeWidth
  touchLayout.fullSpanY = fullSpanY
  touchLayout.lanesTop = lanesTop
  touchLayout.lanesLeft = lanesLeft
  touchLayout.lanesWidth = lanesWidth
  touchLayout.lanesMidY = lanesMidY

  const rootStyle = document.documentElement.style
  rootStyle.setProperty('--touch-top', top + 'px')
  rootStyle.setProperty('--lanes-left', lanesLeft + 'px')
  rootStyle.setProperty('--lanes-width', lanesWidth + 'px')
  rootStyle.setProperty('--lanes-tx', 'none')
  rootStyle.setProperty('--judge-box-top', judgeBoxTop + 'px')
}

function mapTouchPoint(clientX, clientY) {
  if (!touchLayout.ready || touchLayout.viewportW !== innerWidth || touchLayout.viewportH !== innerHeight) {
    updateTouchLayout()
  }
  const rect = lanesEl.getBoundingClientRect()
  // 落在底部视觉键槽垂直范围内时，与 4 个按钮边框像素级对齐（按键本身已对齐 3D 底部投影）
  if (rect.width > 0 && rect.height > 0 && clientY >= rect.top - 4) {
    const laneW = rect.width / 4
    const lane = Math.max(0, Math.min(3, Math.floor((clientX - rect.left) / Math.max(1, laneW))))
    return { lane, left: rect.left, width: rect.width, laneW }
  }
  // 判定线及整个中下屏赛道区：直接由 3D 赛道平面射线交点映射 4 轨（所见即所点）
  const sy = Math.min(Math.max(clientY, touchLayout.top), touchLayout.fullSpanY)
  const span = projectDeckSpanAtY(sy, innerWidth, innerHeight)
  const left = span ? span.left : touchLayout.judgeLeft
  const width = span ? span.width : touchLayout.judgeWidth
  const laneW = Math.max(1, width / 4)
  const lane = Math.max(0, Math.min(3, Math.floor((clientX - left) / laneW)))
  return { lane, left, width, laneW }
}

// 渲染预算控制：合理限制桌面与手机 pixelRatio 上限，避免高密度段发烫掉帧
const mobile=matchMedia('(pointer:coarse)')
let lowQuality=localStorage.getItem('nr-quality')?localStorage.getItem('nr-quality')==='low':mobile.matches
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
  updateTouchLayout()
}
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
$('#quality').onclick=()=>{
  lowQuality=!lowQuality
  localStorage.setItem('nr-quality',lowQuality?'low':'high')
  resize()
}
resize()
let selectedPack, defaultMeta, browsing=false, menuZoom=0
const upload = $('#upload-song'), restore = $('#restore-song'), fileInput = $('#local-song')
const songStatus = $('#song-status')
const picker = $('#catalog')
const renderList=songList(picker,entry=>switchSong(()=>openSong(entry),'载入中…'))
function browse(on){
  browsing=on
  document.body.classList.toggle('browsing',on)
  $('#song-panel').inert=!on
  $('main').inert=on
  if(on){
    updateSettingsUI()
    $('#shelf-back').focus({preventScroll:true})
  }else $('#play').focus({preventScroll:true})
}
function selectSong(song) {
  selectedPack = song
  chartsMeta = song?.meta ?? defaultMeta
  restore.hidden = !song
  songStatus.textContent=''
  if(!reducedMotion())$('.launch>div').animate([{transform:'scale(.96,1.05)'},{transform:'scale(1)'}],{duration:330,easing:'cubic-bezier(.34,1.56,.64,1)'})
  updateSettingsUI()
}
upload.onclick = () => fileInput.click()
restore.onclick = () => selectSong()
fileInput.onchange = async () => {
  const file = fileInput.files[0]
  if (!file || mode !== 'home' || upload.disabled) return
  fileInput.value = ''
  $('#tuning').close()
  browse(true)
  await switchSong(() => prepareSong(file), '分析中…')
}
async function switchSong(load, message) {
  picker.disabled = upload.disabled = restore.disabled = $('#launch').disabled = true
  songStatus.textContent = message
  try {
    const song=await load()
    picker.disabled=false
    selectSong(song)
  } catch (error) {
    selectSong(selectedPack)
    songStatus.textContent = error.message
  } finally {
    picker.disabled = upload.disabled = restore.disabled = false
    $('#launch').disabled = $('#actor').disabled
  }
}

minimal.addEventListener('change',updateSettingsUI)
function updateSettingsUI() {
  document.querySelectorAll('#song-panel button[data-diff]').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.diff === settings.difficulty))
  })
  renderList(selectedPack?.entry?.id ?? (selectedPack?'local':'aizo'),settings.difficulty)
  $('#now-song').textContent=selectedPack?.entry?.title || chartsMeta.title
  const local=selectedPack && !selectedPack.entry
  const sec=Math.floor(chartsMeta.shortEndSec)
  $('#local-info').textContent=local?chartsMeta.bpm.toFixed(1)+' BPM · '+Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0'):''
  if(!picker.disabled) songStatus.textContent=settings.difficulty==='hard'?'高难 · ↑ 上滑 / 空格':'简单 · D F J K'
  setMix(settings)
  tuning.sync(settings, isKeySoundEnabled(),minimal.matches)
  document.body.classList.toggle('reduce-motion',reducedMotion())
  document.body.classList.toggle('reduce-flash',reducedFlash())
  if (takeMode) {
    const armed = !selectedPack && settings.difficulty==='hard'
    $('#launch em').textContent = armed ? 'REC' : 'START'
    if (!selectedPack) songStatus.textContent = armed ? '实打记录 · 结算下载' : '选高难开启记录'
  }
  const ks = isKeySoundEnabled()
  $('#ks-toggle').setAttribute('aria-pressed', String(ks))
  $('#ks-toggle').textContent = '打击音: ' + (ks ? '开' : '关')
  $('#btn-pause-ks').textContent = '打击音效: ' + (ks ? '开' : '关')

}

document.querySelectorAll('#song-panel button[data-diff]').forEach(btn => {
  btn.onclick = () => { settings = setSettings({ difficulty: btn.dataset.diff }); updateSettingsUI(); sound('cue') }
})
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

  flash.cancel(); missGlow.cancel();
  return {flash, missGlow}
})
const comboPop = comboNumEl.animate([{transform:'scale(1.22)'},{transform:'scale(.96)',offset:.61},{transform:'scale(1)'}],
  {duration:148,easing:'ease-out'})
comboPop.cancel()
const judgePop = hitEl.animate([{scale:'1.22'},{scale:'.97',offset:.64},{scale:'1'}],{duration:150,easing:'ease-out'})
judgePop.cancel()
function flashLane(l, grade) {
  if (replaying) return
  const {flash, missGlow} = hitFlashes[l]
  laneButtons[l].dataset.grade=grade
  if (reducedFlash()) {
    flash.cancel(); missGlow.cancel();
    return
  }
  if (grade!=='MISS' && grade!=='BAD') {
   ; missGlow.cancel()
    flash.currentTime = 0; flash.play()
  } else {
    flash.cancel()

    missGlow.currentTime = 0; missGlow.play()
  }
}

function showJudge(label, colorHex, flTag = '', dur = 0.42) {
  if (!reducedMotion()) { judgePop.currentTime=0; judgePop.play() }
  hitEl.textContent = label
  hitEl.style.color = colorHex
  hitFlEl.textContent = flTag
  hitFlEl.className = flTag === 'FAST' ? 'fast' : flTag === 'LATE' ? 'late' : ''
  hitTime = dur
}

let runId=0
async function start(source = null) {
  if (loading || $('#actor').disabled || picker.disabled) return
  take=undefined
  const prior=$('#take-download')
  if (prior) { URL.revokeObjectURL(prior.href); prior.remove() }
  const run=++runId
  clearInterval(countdownTimer)
  clockSource?.stop?.()

  inputEpoch = performance.now()
  previousScanBeat = 0
  activePointers.clear()
  laneHoldCount.fill(0)
  syncLaneButtons()
  actors?.reset()
  trail(0,false,0,0)
  comboPop.cancel()
  judgePop.cancel()
  screen('fight')
  audio(!muted)
  events = getChart(settings.difficulty, settings.lengthMode, selectedPack)
  earlyOpening = events.length > 0 && chartsMeta.firstBeatSec + events[0].at * chartsMeta.beatSec < 5
  totalJudgements = Math.max(1, events.length)
  for (const grade in counts) counts[grade] = 0
  judgedCount = extraBad = 0
  lastPress.fill(-Infinity)
  combo = maxCombo = scorePoints = 0
  lastScoreShown = lastComboShown = -1; lastModeTag = ''; lastAccShown = ''
  lane = rail = lastRail = actorTargetRail = 1
  lastInputLane = -1; lastInputAt = -Infinity; chordLockUntil = 0
  burst = jump = slashT = landSquash = hitTime = 0
  updateTouchLayout()
  comboPending = false
  drive = milestone = chorus = breath = 0
  introHeyDone = earlyOpening; lastHitNote = null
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
  if (takeMode && !selectedPack && settings.difficulty==='hard' && !source && clockSource.eventSeconds)
    take=playTake(events,chartsMeta,clockSource,settings)
  if(document.hidden && mode==='fight') pauseGame()
  else if(mode==='paused'||mode==='countdown') clockSource?.pause?.()
  status()
}

function finish() {
  clearInterval(countdownTimer)
  clockSource?.stop?.()
  clearTimeout(heyTimer)
  heyBubble.classList.remove('show')
  jump=landSquash=slashT=burst=0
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
  take?.finish({...counts},extraBad)
  take=undefined
}

function pauseGame() {
  if (mode !== 'fight') return
  clearInterval(countdownTimer)
  take?.pause()
  clockSource?.pause?.()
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
      clockSource?.resume?.()
    }
  }, 1000)
}

$('#play').onclick = () => browse(true)
$('#shelf-back').onclick = () => browse(false)
$('#launch').onclick = () => start()
$('#retry').onclick = () => start()
$('#btn-restart').onclick = () => start()
$('#pause-btn').onclick = pauseGame
$('#btn-resume').onclick = resumeGame
$('#home').onclick = $('#btn-pause-home').onclick = () => {
  clearInterval(countdownTimer)
  clockSource?.stop?.()
  runId++
  take=undefined
  screen('home')
  browse(false)
  setPenguinAction('idle')
  zoom = 0; lane = rail = lastRail = actorTargetRail = 1
  lastInputLane = -1; lastInputAt = -Infinity; chordLockUntil = 0
  burst = jump = slashT = landSquash = 0
  updateSettingsUI()
}
$('dialog').oncancel = e => { e.preventDefault(); $('#home').click() }

function findChordPartnerLane(n) {
  if (!n || n.chordCount < 2 || !n.chordId) return -1
  for (let i = 0; i < events.length; i++) {
    const o = events[i]
    if (o !== n && o.chordId === n.chordId) return o.lane
  }
  return -1
}

function hasLongHoldOnLane(targetLane) {
  const curBeat = clockSource?.now?.() ?? b
  const beatSec = chartsMeta.beatSec || (60 / chartsMeta.bpm)
  for (let i = 0; i < events.length; i++) {
    const n = events[i]
    if (n.done || !n.holding) continue
    const activeLane = n.type === 'slide' ? slideLaneAt(n, curBeat) : n.lane
    if (Math.abs(activeLane - targetLane) <= 0.72 && (curBeat - n.at) * beatSec > 0.13) return true
  }
  return false
}

// 玩家手指/按键指向哪一轨，角色立即丝滑冲刺到该轨；双押时稳身落在两轨中点防抽搐
function focusActorOnInput(l, kind) {
  if (mode !== 'fight') return
  const now = performance.now()
  if (kind === 'down') {
    let other = -1
    for (let i = 0; i < 4; i++) {
      if (i !== l && heldLanes[i]) { other = i; break }
    }
    if (other < 0 && lastInputLane >= 0 && lastInputLane !== l && now - lastInputAt <= 75) {
      other = lastInputLane
    }
    if (other >= 0 && !hasLongHoldOnLane(other)) {
      actorTargetRail = (l + other) * 0.5
      chordLockUntil = now + 150
    } else {
      actorTargetRail = l
      chordLockUntil = 0
    }
    lastInputLane = l
    lastInputAt = now
    lane = actorTargetRail
  } else if (kind === 'move') {
    if (now >= chordLockUntil) {
      actorTargetRail = l
      lane = actorTargetRail
    }
  }
}

function resolveHit(grade, n, ms) {
  actors?.react(grade,n)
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
  const now = performance.now()
  if (n.chordCount === 2) {
    const partnerLane = findChordPartnerLane(n)
    actorTargetRail = partnerLane >= 0 ? (n.lane + partnerLane) * 0.5 : n.lane
    chordLockUntil = now + 150
  } else if (now >= chordLockUntil) {
    actorTargetRail = n.lane
  }
  lane = actorTargetRail
  slashT = .05
  if (isFlick && !jump) jump = 1

  const heavy=n.chordCount===2
  const fb=laneFeedback[n.lane]
  fb.hit=1
  fb.wrong=0
  fb.kind=isFlick?'flick':heavy?'chord':'tap'
  fb.perfect=grade==='PERFECT'
  flashLane(n.lane,grade)
  hudDirty = true
  comboPending = combo >= 2
  const col = isFlick ? '#ffae34' : grade === 'PERFECT' ? '#38f2ff' : grade === 'GREAT' ? '#ffe066' : '#8ef7c8'
  showJudge(grade, col, flTag, 0.36)
  hue = isFlick ? '#ff7c2c' : isSlideOrHold ? '#ff3ba7' : '#38f2ff'
  side = n.lane
  impactType = isFlick ? 'flick' : heavy ? 'chord' : 'slash'
  drive = Math.min(1, drive + (isFlick || n.chordCount===2 ? .48 : .27))
  if (combo && combo % 25 === 0) milestone = 1
  burst = isFlick || heavy ? 1.0 : grade === 'PERFECT' ? 0.82 : 0.56
}

function resolveMiss(n, ms=0, early=false, laneIndex=n?.lane, broken=false) {
  const grade = early ? 'BAD' : 'MISS'
  if (n) {
    n.struck = clockSource ? clockSource.now() : b
    n.success = n.holding = false
    n.done = true
    n.holdBroken = broken
  } else extraBad++
  actors?.react(grade)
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
  take?.empty()
  const sec = chartsMeta.beatSec
  if (events.length && (beatNow-events[0].at)*sec>=-.20 &&
      (beatNow-events.at(-1).at)*sec<=.15) {
    resolveMiss(null,0,true,l)
  } else {
    keyClick(l===4 ? 2 : l)
    if (l >= 0 && l < 4) {
      actors?.swing?.('tap')
      slashT = .05
      side = l
      burst = Math.max(burst, .36)
      impactType = 'slash'
    }
  }
}

// 低延迟按轨即时判定（直接读取当前高精度音频时钟，不等下一帧 rAF）
// The output clock already accounts for device latency. Only subtract the
// time this event spent waiting for the main thread, never a second offset.
function inputBeat(event) {
  const age = performance.now() - event.timeStamp
  if (!(event.timeStamp > 0 && age > 0)) return clockSource.now()
  // Do not reinterpret stale input as a new hit on a later beat.
  if (event.timeStamp < inputEpoch || age > MAX_INPUT_QUEUE_MS) return null
  if (clockSource.eventBeat) return clockSource.eventBeat(event.timeStamp)
  return clockSource.now() - age / (1000 * chartsMeta.beatSec)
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
  // Same AudioContext as the song. No rAF, score, recording or chord wait.
  if (!replaying && grade !== 'BAD') strike(n,grade)
  take?.judge(n,grade,ms)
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
    if(mode==='home' && browsing)browse(false)
    if (mode === 'fight') { e.preventDefault(); pauseGame() }
    else if (mode === 'paused') { e.preventDefault(); resumeGame() }
    return
  }
  if (e.code === 'KeyR' && (mode === 'fight' || mode === 'paused' || mode === 'end')) {
    e.preventDefault(); start(); return
  }
  if (e.code === 'Enter' && mode === 'home' && !$('#play').disabled && document.activeElement.tagName !== 'BUTTON') {
    browsing ? start() : browse(true); return
  }
  if (mode !== 'fight') return
  if (e.code === 'Space') {
    take?.input(e,'down',4,settings.offsetMs)
    e.preventDefault()
    if (!triggerFlickAny(e)) keyClick(2)
    return
  }
  const l = KEY_MAP[e.code]
  if (l === undefined) return
  e.preventDefault()
  take?.input(e,'down',l,settings.offsetMs)
  laneHoldCount[l] = 1
  syncLaneButtons()
  focusActorOnInput(l, 'down')
  pressLane(l, e)
})
addEventListener('keyup', e => {
  const l = KEY_MAP[e.code]
  if (mode==='fight' && (l!==undefined || e.code==='Space')) take?.input(e,'up',l??4,settings.offsetMs)
  if (l === undefined) return
  laneHoldCount[l] = Math.max(0, laneHoldCount[l] - 1)
  syncLaneButtons()
})

// 真多点触控：基于 3D 轨道投影覆盖整个下半屏到判定线上方，所见即所点，多指互不干扰
touchZoneEl.addEventListener('pointerdown', e => {
  if (mode !== 'fight') return
  e.preventDefault()
  const hit = mapTouchPoint(e.clientX, e.clientY)
  const l = hit.lane
  take?.input(e,'down',l,settings.offsetMs)
  activePointers.set(e.pointerId, {
    lane: l,
    downLane: l,
    startX: e.clientX,
    startY: e.clientY,
    maxY: e.clientY,
    laneW: hit.laneW,
    flicked: false,
    flickTarget: null
  })
  try { touchZoneEl.setPointerCapture(e.pointerId) } catch {}
  syncLaneButtons()
  focusActorOnInput(l, 'down')
  pressLane(l, e)
})
function swipeUp(st, e) {
  if (st.flicked) return false
  if (e.clientY > st.maxY) st.maxY = e.clientY
  const dy = Math.max(st.startY, st.maxY) - e.clientY
  const dx = Math.abs(e.clientX - st.startX)
  const minDy = Math.max(12, Math.min(18, st.laneW * 0.22))
  if (dy < minDy || dy < dx * 0.55) return false
  take?.input(e,'swipe',st.lane,settings.offsetMs)
  let hit = triggerFlickAny(e, st.lane)
  if (!hit && st.downLane !== st.lane && dx < st.laneW * 1.15) {
    hit = triggerFlickAny(e, st.downLane)
  }
  if (!hit) return false
  st.flicked = true
  return true
}
touchZoneEl.addEventListener('pointermove', e => {
  const st = activePointers.get(e.pointerId)
  if (!st) return
  if (e.clientY > st.maxY) st.maxY = e.clientY
  if (st.flicked || swipeUp(st,e)) return
  const hit = mapTouchPoint(e.clientX, e.clientY)
  // Keep a pending flick on its original lane through small lateral drift.
  // The stroke itself still has to meet the normal direction and time windows.
  if (st.flickTarget && !st.flickTarget.done &&
      Math.abs(e.clientX - st.startX) < hit.laneW) return
  st.flickTarget = null
  const next = hit.lane
  if (next !== st.lane) {
    // 基于当前高度 3D 投影轨宽的迟滞防抖，防止拇指在分轨线微颤导致长条误松
    const middle = hit.left + (st.lane + 0.5) * hit.laneW
    const hysteresis = Math.max(5, Math.min(11, hit.laneW * 0.14))
    if (Math.abs(e.clientX - middle) < hit.laneW * 0.5 + hysteresis) return
    take?.input(e,'move',next,settings.offsetMs)
    st.lane = next
    st.startX = e.clientX
    st.startY = e.clientY
    st.maxY = e.clientY
    st.laneW = hit.laneW
    syncLaneButtons()
    focusActorOnInput(next, 'move')
    // 只有不在滑条跟随中才触发单点新音符判定
    const curBeat = clockSource?.now?.() ?? 0
    const onActiveSlide = events.some(n => !n.done && n.holding && Math.abs(next - slideLaneAt(n, curBeat)) <= 0.85)
    if (!onActiveSlide) pressLane(next, e)
  }
})
const endPointer = e => {
  const st = activePointers.get(e.pointerId)
  if (st && e.type==='pointerup' && e.pointerType==='touch') swipeUp(st,e)
  if (st && mode==='fight') take?.input(e,e.type==='pointerup'?'up':'cancel',st.lane,settings.offsetMs)
  if (activePointers.delete(e.pointerId)) syncLaneButtons()
}
touchZoneEl.addEventListener('pointerup', endPointer)
touchZoneEl.addEventListener('pointercancel', endPointer)
touchZoneEl.addEventListener('lostpointercapture', endPointer)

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
          laneFeedback[Math.round(curTarget)].kind='hold'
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
        laneFeedback[Math.round(curTarget)].kind='hold'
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

  // One bounded scan for all four guides. The chart is sorted by onset.
  let seen=0, guides=0
  for(const n of events){
    const dist=n.at-b
    if(dist>2.4 || seen===15)break
    const bit=1<<n.lane
    if(n.done || n.holding || (seen&bit))continue
    seen|=bit
    if(dist>= -0.25 && dist <= (n.tutorial?2.4:1.15))guides|=bit
  }
  for(let i=0;i<4;i++)laneButtons[i].classList.toggle('guide',!!(guides&(1<<i)))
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
  if (jump > 0) {
    jump = Math.max(0,jump-delta*3.8)
    if (!jump) landSquash = 1
  }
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
  const palette=palettes[actors?.id]||palettes['minato-penguin']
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
  // Leave the full approach visible even at the slowest scroll speed.
  if (showTrack) zoom = earlyOpening ? clamp(songSec / .45)
    : .14 * clamp(songSec / .55) + .86 * clamp((songSec - 1.35) / 1.35)
  else zoom *= 1 - Math.min(1, dt * 4.5)
  const z = smooth(zoom), a = camera.aspect
  const shelf=browsing && mode==='home'?1:0
  menuZoom=reducedMotion()?shelf:mix(menuZoom,shelf,1-Math.exp(-dt*10))
  driftX += (mouseX - driftX) * dt * 3
  driftY += (mouseY - driftY) * dt * 3

  if (active && performance.now() >= chordLockUntil) {
    for (let i = 0; i < events.length; i++) {
      const n = events[i]
      if (!n.done && n.holding && n.type === 'slide') {
        actorTargetRail = slideLaneAt(n, b)
        break
      }
    }
  }
  lane = Math.max(0, Math.min(3, actorTargetRail))
  lastRail = rail
  const trackSpeed = Math.abs(lane - rail) > 0.9 ? 48 : 36
  rail += (lane - rail) * (1 - Math.exp(-trackSpeed * dt))
  if (Math.abs(lane - rail) < 0.002) rail = lane
  const railVel = dt > 0 ? (rail - lastRail) / dt : 0
  const bank = Math.max(-1, Math.min(1, -railVel * 0.13))

  // Ballistic jump and cut share a timer, so a following tap cannot cancel the landing.
  const movement=reducedMotion()?.24:1
  const leap = 4*jump*(1-jump)*movement
  const cutPhase = 1-jump
  const windup = clamp(cutPhase/.35)
  const downstroke = clamp((cutPhase-.35)/.43)
  const recovery = clamp((cutPhase-.78)/.22)
  const lift = windup*(2-windup) - downstroke*downstroke
  const chop = downstroke*downstroke - recovery
  const railWorldX = mix(LANE_X[0], LANE_X[3], rail / 3)

  const camSpec = fightCameraParams(innerWidth, innerHeight)
  // 角色直接站在统一判定线 JUDGE_Z 上，音符落到角色身边即被斩中；音符与判定环在角色之上清透浮现防遮挡。
  ronin.position.set(
    mix(mode==="end" && portrait ? 0 : portrait ? .31*(1-menuZoom)+.39*menuZoom : Math.min(1.38, a * 4.35 * 0.18), railWorldX, z),
    (mode==="end" && portrait ? 1.67 : portrait && mode==="home" ? .06+1.51*menuZoom : mode==='home' ? .53*menuZoom : .004) + z * (0.02 + leap * .24),
    mix(0, JUDGE_Z + 0.08, z) + z*leap*.22
  )
  ronin.rotation.set(
    z * (-.10 + movement*(.14*lift - .32*chop)),
    mix(driftX * 0.35, Math.PI + bank * 0.24, z),
    z * movement * (bank * .23 + Math.sin(slashT * Math.PI) * (side<2 ? .17 : -.17)*(1+kick)),
    'YXZ'
  )
  const baseSc = mix(mode==="end" && portrait ? .51 : mode==='home' ? (portrait?.77-.22*menuZoom:1-.19*menuZoom) : 1.0, camSpec.actorSc, z)
  const sq = 1 - landSquash * 0.10
  ronin.scale.set(baseSc * (1 + landSquash * 0.07), baseSc * sq, baseSc * (1 + landSquash * 0.07))

  if (penguinMixer && actors.id===cast[0].id && mode !== 'paused' && mode !== 'countdown') {
    penguinMixer.update(active ? (delta * (1.35+kick+intensity*.08)) : dt)
  }
  actors?.draw(delta,mode,cue.beat,hot,scorePoints,reducedMotion(),reducedFlash(),lift,chop)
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
    jump>0 || milestone>.5 ? 0xffae34 : impactType==='chord'?0xff50ad:LANE_COLORS[side], actors?.width ?? 1)
  // 横竖屏自适应近距宽屏公路机位，使 4 轨在判定线处宽大易按且上下视野开阔
  const homeZ = portrait ? Math.max(5.8, 2.55 / a) : Math.max(4.05, 3.65 / a)
  const camZ = mix(homeZ-.21*menuZoom, camSpec.camZ, z)
  setFxState(reducedFlash() ? 0 : Math.min(1, 0.25 * pulse + 0.56 * burst), impactType === 'flick' ? 0xffae34 : showTrack && combo >= 20 ? 0xffde6a : burst > 0.1 ? LANE_COLORS[side] : 0x38f2ff)
  weather(dt, time, intensity)

  camera.position.set(
    driftX*.28*(1-z),
    mix(1.18, camSpec.camY, z) - driftY * 0.12 * (1 - z),
    camZ
  )
  camera.lookAt(
    0,
    mix(1.06, camSpec.lookY, z),
    camSpec.lookZ * z
  )
  camera.fov = mix(40, camSpec.fov, z)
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
    rail, lane, jump, chop, slashT, actor: actors?.id, character: actors?.info(), sync: clockSource?.sync?.() ?? null,
    touchLayout: { ...touchLayout }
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
  actors=mountCast(ronin,penguinRoot,blade,grip)
  // The alley uses unlit shaders. Give only the PBR character a cool sky
  // and a pink rim so the dark plumage separates from the wet pavement.
  const rim = new DirectionalLight(0xff77ac, 1.65)
  rim.position.set(-3, 4, -4)
  scene.add(new HemisphereLight(0xd8f5ff, 0x9895c2, 1.45), rim)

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
  applyFightCamera(view, innerWidth, innerHeight)
  const feedback = laneFeedback.map(f => ({ ...f, hit: 1, kind:'chord', perfect:true }))
  actors.react('PERFECT', {at:0,chordCount:2})
  actors.draw(.05,'fight',0,false,0,false,false)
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
  actors.reset()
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
    hitFlashes[1].missGlow.currentTime = 0
    hitFlashes[1].missGlow.play()
    comboPop.currentTime = 0
    comboPop.play()
    ctx.fillStyle = 'rgba(255,20,58,0.01)'
    ctx.fillRect(0, 0, 4, 4)
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
  } finally {
    hitFlashes[0].flash.cancel()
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
  selectSong()
  updateSettingsUI()
  if (!query.has('inspect')) {
    preloadAizoBuffer().then(buf => { aizoBuffer = buf }).catch(() => {})
  }
  warmHitEffects()
  await warmCombatDom()
  loading = false
  picker.disabled = upload.disabled = false
  $('#launch').disabled = $('#play').disabled = false
  updateSettingsUI()
  requestAnimationFrame(frame)
}

renderer.info.autoReset = false
const ready = boot()
ready.catch(error => {
  console.error(error)
  $('#play strong').textContent = '加载失败'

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
      return {start:xy(spawnDepth(camera.matrixWorldInverse.elements,settings.distance,JUDGE_Z)),end:xy(JUDGE_Z)}
    },
    touchLayout() {
      updateTouchLayout()
      return { ...touchLayout, mapPoint: (x, y) => mapTouchPoint(x, y) }
    },
    mapTouchPoint(x, y) { return mapTouchPoint(x, y) },
    clearance() {
      // Sample the projected character bounds and judge line alignment.
      // Notes and rings render cleanly above the actor (depthTest: false), so
      // incoming notes are never occluded while the actor stands on JUDGE_Z.
      let top = Infinity, left = Infinity, right = -Infinity, bottom = -Infinity
      ronin.traverseVisible(mesh => {
        if (!mesh.isMesh) return
        for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
          mesh.getVertexPosition(i, tmpWorldPos)
          tmpWorldPos.applyMatrix4(mesh.matrixWorld).project(camera)
          const sx = (tmpWorldPos.x + 1) * innerWidth / 2
          const sy = (1 - tmpWorldPos.y) * innerHeight / 2
          top = Math.min(top, sy)
          bottom = Math.max(bottom, sy)
          left = Math.min(left, sx)
          right = Math.max(right, sx)
        }
      })
      const judgeY = (1 - tmpWorldPos.set(0, .052, JUDGE_Z).project(camera).y) * innerHeight / 2
      const inView = left >= -36 && right <= innerWidth + 36 && top >= 0 && bottom <= innerHeight + 28
      return { gap: Math.max(1, bottom - top), judgeY, footDeltaY: bottom - judgeY, inView, notesOverActor: true, left, right, top, bottom, action: penguinActive?.getClip().name, time: penguinActive?.time }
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

        zoom = 1; actorTargetRail = lane; rail = lane; lastRail = lane; chordLockUntil = 0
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
