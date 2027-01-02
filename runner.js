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
import {lobbyMarkup,songList,chartLevel,chartBreakdown} from './lobby.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Vector3, AnimationMixer, HemisphereLight, DirectionalLight } from 'three'
import { rainBudget, makeLoop, camera, scene, renderer, ronin, blade, load, weather, setFxState, setTheme, grip, setMirrorEnabled } from './world.js'
import {
  audioBus, startTrackAudition, stopTrackAudition, unlockAudition, getAuditionWave, isAuditionPlaying,
  preloadHeyVoice, playHeyVoice, setMix, sound, strike, feedbackSound, keyClick, hitDetail,
  countdownBeep, isKeySoundEnabled, setKeySoundEnabled, getSfxMode, setSfxMode, defaultSfxMode, resetHitDedupe, haptic
} from './audio.js'
import {
  KEYS, WINDOWS_BY_DIFF, WINDOWS_TOUCH_BY_DIFF, TOUCH_INPUT_LAG_MS, clampOffset, gradeInput, loadCharts, getChart, preloadAizoBuffer, aizoClock, clock as fallbackClock,
  defaults, getSettings, setSettings, getBestRecord, saveBestRecord, chartSignature, slideLaneAt, approachTimeMs
} from './score.js'
import { track, LANE_X, LANE_COLORS, JUDGE_Z } from './track.js'

const $ = s => document.querySelector(s)
const fx = $('#fx')
const ctx = fx.getContext('2d')
const mix = (a, b, t) => a + (b - a) * t
const clamp = x => Math.max(0, Math.min(x, 1))
const smooth = x => x * x * (3 - 2 * x)
const KEY_HEX = ['#38bdf8', '#818cf8', '#f5b961', '#f43f5e']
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

let portrait, ratio, mouseX = 0, mouseY = 0, driftX = 0, driftY = 0, inspectCam = null
// 结算一镜到底运镜状态 + 实时试听波形复用缓存（主循环零 GC）
let endShot = null
const _camCurLook = new Vector3(0, 1.06, 0)
const _waveRaw = [0, 0, 0, 0]
const _waveSmooth = [0.22, 0.22, 0.22, 0.22]
const drawStage=createRainStage(scene,ronin)
const trail=bladeTrail(scene,blade,grip)
const PREP_SECONDS = 5
const ENTRANCE_SECONDS = 3
let watching=false
let replaying=false, drive=0, milestone=0, chorus=0, breath=0
let mode = 'home', zoom = 0, time = 0, last = performance.now()
let combo = 0, maxCombo = 0, scorePoints = 0, muted = false, hue = '#38f2ff', side = 0
let burst = 0, impactType = '', lastGrade = '', lastHitMs = 0
let events = [], totalJudgements = 1, judgedCount = 0
const counts = {PERFECT:0, GREAT:0, GOOD:0, BAD:0, MISS:0}
let extraBad = 0
const lastPress = new Float64Array(5) // four lanes + Space, in song milliseconds
const lastLaneHitAt = [-99999, -99999, -99999, -99999]
let simulateRealTouchLag = false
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

// 高精度输入延迟采样（供真机延迟实测与诊断面板读取）
const inputPerf = {
  eventToHandlerMs: 0,
  handlerToStrikeMs: 0,
  handlerToPaintMs: 0,
  lastTouchLane: -1,
  lastTouchX: 0,
  lastTouchY: 0,
  sampleCount: 0,
  samples: []
}
let pendingPaintPerf = null
let lastRenderNow = 0, fpsFrames = 0, fpsWindowStart = performance.now(), measuredFps = 60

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
  '<div id="prepare" hidden></div>' +
  '<div id="intro-banner" aria-hidden="true"><b id="ib-tag"></b><strong id="ib-title"></strong><span id="ib-meta"></span></div>' +
  '<div id="countdown-overlay"><div id="countdown-num" role="status" aria-live="polite">3</div></div>' +
  '<div id="pause-modal"><div class="pause-card"><h2>PAUSED</h2>' +
    '<button type="button" class="primary" id="btn-resume">继续 (3-2-1)</button>' +
    '<button type="button" id="btn-restart">重新开始 (R)</button>' +
    '<button type="button" id="tune-pause">游戏设置</button>' +
    '<button type="button" id="btn-pause-ks">打击音效: 开</button>' +
    '<button type="button" id="btn-pause-full">切全屏</button>' +
    '<button type="button" id="btn-pause-home">返回选歌</button>' +
  '</div></div>'
)

const readyLabel = $('#prepare')
const introBanner = $('#intro-banner')
const ibTag = $('#ib-tag')
const ibTitle = $('#ib-title')
const ibMeta = $('#ib-meta')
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
  '<button id="leave-watch" aria-label="退出观谱，返回选歌" title="返回选歌" hidden>←</button>' +
  '<button id="pause-btn" aria-label="暂停" title="暂停 (Esc)"><svg viewBox="0 0 24 24"><path fill="currentColor" d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg></button>'
)
$('dialog #rank').insertAdjacentHTML('afterend', '<div id="res-badge"></div>')
$('dialog #retry').insertAdjacentHTML('beforebegin', '<button type="button" id="cal-apply" hidden></button>')
const calApplyBtn = $('#cal-apply')
$('.tools').insertAdjacentHTML('beforeend','<button id="tune-home" aria-label="游戏设置"><svg viewBox="0 0 24 24"><path d="M3 6h18M3 12h18M3 18h18M8 4v4m8 2v4M9 16v4"/></svg></button>')
$('dialog small').textContent = 'RESULT'
$('#home').textContent = '返回选歌'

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
      fov: 50, camY: 3.22, camZ: JUDGE_Z + 3.05,
      lookY: 0.04, lookZ: JUDGE_Z - 2.35, actorSc: 0.44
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
  // 扩大下半屏触控热区：手机横屏覆盖下半屏 ~48% 高度与外扩左右宽裕范围，避免大拇指漏触
  const topPad = isMobileLand ? Math.max(150, h * 0.48) : Math.max(145, h * 0.25)
  const top = Math.max(Math.ceil(headerBottom + 6), Math.min(Math.round(judgeY - topPad), Math.round(h * (isMobileLand ? 0.42 : 0.44))))

  // 透明 4 轨触控槽从判定圆圈上方直延至屏幕底边，与 3D 赛道投影精确对齐
  const lanesTop = Math.max(top + 8, Math.min(Math.round(judgeY - (isMobileLand ? 58 : 44)), isMobileLand ? Math.round(h * 0.50) : h - 96))
  const lanesHeight = Math.max(isMobileLand ? Math.round(h * 0.48) : 96, Math.round(h - lanesTop))
  const lanesMidY = Math.min(h - 4, Math.max(judgeY, lanesTop + lanesHeight * 0.45))
  const targetSpan = projectDeckSpanAtY(Math.min(lanesMidY, fullSpanY), w, h) || { left: judgeLeft, width: judgeWidth }
  const maxLanesW = Math.max(180, w - 4)
  const lanesWidth = Math.max(220, Math.min(maxLanesW, Math.round(targetSpan.width * (isMobileLand ? 1.14 : 1))))
  const lanesLeft = Math.max(2, Math.min(w - lanesWidth - 2, Math.round((w - lanesWidth) * 0.5)))

  // 判定文字（PERFECT / FAST / LATE）悬于判定线上方清爽区，不挡角色也不盖住判定环
  const judgeBoxTop = Math.max(Math.ceil(headerBottom + 14), Math.round(judgeY - (isMobileLand ? 104 : 126)))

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
  rootStyle.setProperty('--lanes-height', lanesHeight + 'px')
  rootStyle.setProperty('--lanes-tx', 'none')
  rootStyle.setProperty('--judge-box-top', judgeBoxTop + 'px')
}

function mapTouchPoint(clientX, clientY) {
  if (!touchLayout.ready || touchLayout.viewportW !== innerWidth || touchLayout.viewportH !== innerHeight) {
    updateTouchLayout()
  }
  const rect = lanesEl.getBoundingClientRect()
  // 落在底部透明触控槽垂直范围内时，与 4 轨水平投影像素级对齐
  if (rect.width > 0 && rect.height > 0 && clientY >= rect.top - 4) {
    const laneW = Math.max(1, rect.width / 4)
    const raw = (clientX - rect.left) / laneW
    const lane = Math.max(0, Math.min(3, Math.floor(raw)))
    const relInLane = Math.max(0, Math.min(1, raw - lane))
    return { lane, left: rect.left, width: rect.width, laneW, relInLane }
  }
  // 判定线上方中下屏热区：直接由 3D 赛道平面射线交点映射 4 轨（所见即所点）
  const sy = Math.min(Math.max(clientY, touchLayout.top), touchLayout.fullSpanY)
  const span = projectDeckSpanAtY(sy, innerWidth, innerHeight)
  const left = span ? span.left : touchLayout.judgeLeft
  const width = span ? span.width : touchLayout.judgeWidth
  const laneW = Math.max(1, width / 4)
  const raw = (clientX - left) / laneW
  const lane = Math.max(0, Math.min(3, Math.floor(raw)))
  const relInLane = Math.max(0, Math.min(1, raw - lane))
  return { lane, left, width, laneW, relInLane }
}

// 边界防邻轨误触：仅当落点贴近两轨交界线（<16% 轨宽）且本轨无音符、邻轨有待判音符时，智能吸附到邻轨
function resolveTouchDownLane(hit, event) {
  const l = hit.lane
  let neighbor = -1
  if (hit.relInLane < 0.16 && l > 0) neighbor = l - 1
  else if (hit.relInLane > 0.84 && l < 3) neighbor = l + 1
  if (neighbor < 0 || !clockSource || !events.length) return l
  const curBeat = inputBeat(event)
  if (curBeat === null) return l
  const beatSec = chartsMeta.beatSec || (60 / chartsMeta.bpm)
  const hasRelevant = targetLane => {
    for (let i = 0; i < events.length; i++) {
      const n = events[i]
      if (n.done) continue
      if (n.holding) {
        const activeLane = n.type === 'slide' ? slideLaneAt(n, curBeat) : n.lane
        if (Math.abs(activeLane - targetLane) <= 0.72) return true
        continue
      }
      const ms = (curBeat - n.at) * beatSec * 1000
      if (ms < -190) break
      if (n.lane === targetLane && Math.abs(ms) <= 185) return true
    }
    return false
  }
  if (!hasRelevant(l) && hasRelevant(neighbor)) return neighbor
  return l
}

// 三档渲染预算控制（低 / 中 / 高）：手机默认甜点「中画质」兼顾清晰度与稳帧，桌面默认「高画质」
const mobile = matchMedia('(pointer:coarse)')
const QUALITY_ORDER = ['high', 'medium', 'low']
const QUALITY_LABEL = { high: '画质 · 高', medium: '画质 · 中', low: '画质 · 低' }
const savedQ = localStorage.getItem('nr-quality')
let qualityTier = QUALITY_ORDER.includes(savedQ) ? savedQ : (mobile.matches ? 'medium' : 'high')
function qualityBudget() {
  if (qualityTier === 'low') return { maxDpr: 1.0, maxPixels: 520000 }
  if (qualityTier === 'medium') return { maxDpr: 1.45, maxPixels: 1050000 }
  return portrait || mobile.matches
    ? { maxDpr: 1.65, maxPixels: 1280000 }
    : { maxDpr: 1.7, maxPixels: 1880000 }
}
function resize() {
  rainBudget(qualityTier)
  const qBtn = $('#quality')
  qBtn.textContent = QUALITY_LABEL[qualityTier]
  qBtn.dataset.tier = qualityTier
  qBtn.setAttribute('aria-pressed', String(qualityTier !== 'low'))
  const w = (fx.width = innerWidth)
  const h = (fx.height = innerHeight)
  portrait = w / h < 0.8
  const { maxDpr, maxPixels } = qualityBudget()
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
  if (on && mode === 'home') unlockAudition()
  tuning?.sync?.(settings, isKeySoundEnabled(), minimal.matches, muted, getSfxMode())
}
$('#audio').onclick = () => audio($('#audio').getAttribute('aria-pressed') !== 'true')
const fullBtn = $('#full')
const pauseFullBtn = $('#btn-pause-full')
const isEmbedded = (() => { try { return window.parent && window.parent !== window } catch { return false } })()
let parentFsActive = false
function getNativeFsEl() {
  return document.fullscreenElement || document.webkitFullscreenElement || document.webkitCurrentFullScreenElement || null
}
function hasNativeFsApi() {
  const root = document.documentElement
  return !!(root && (typeof root.requestFullscreen === 'function' || typeof root.webkitRequestFullscreen === 'function'))
}
const fsSupported = () => isEmbedded || hasNativeFsApi()
const fsActive = () => parentFsActive || !!getNativeFsEl()
const FS_ICON_ENTER = '<svg viewBox="0 0 24 24"><path d="M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6"/></svg>'
const FS_ICON_EXIT = '<svg viewBox="0 0 24 24"><path d="M9 3v6H3m18 0h-6V3m0 18v-6h6M3 15h6v6"/></svg>'
function lockLandscapeSafe() {
  try {
    if ((mobile.matches || innerWidth <= 1024) && screen.orientation?.lock) {
      screen.orientation.lock('landscape').catch(() => {})
    }
  } catch {}
}
function unlockLandscapeSafe() {
  try { screen.orientation?.unlock?.() } catch {}
}
function syncFullscreenUI() {
  const on = fsActive()
  if (fullBtn) {
    fullBtn.hidden = !fsSupported()
    fullBtn.setAttribute('aria-pressed', String(on))
    fullBtn.title = on ? '退出全屏' : '切全屏'
    fullBtn.setAttribute('aria-label', on ? '退出全屏' : '切全屏')
    fullBtn.innerHTML = on ? FS_ICON_EXIT : FS_ICON_ENTER
  }
  if (pauseFullBtn) {
    pauseFullBtn.hidden = !fsSupported()
    pauseFullBtn.textContent = on ? '退出全屏' : '切全屏'
  }
}
async function toggleFullscreen() {
  const root = document.documentElement
  // 退出全屏：优先退出原生全屏，同时若父页处于沉浸覆层则通知父页退出
  if (fsActive()) {
    unlockLandscapeSafe()
    if (getNativeFsEl()) {
      try {
        if (document.exitFullscreen) await document.exitFullscreen()
        else if (document.webkitExitFullscreen) await document.webkitExitFullscreen()
      } catch {}
    }
    if (parentFsActive && isEmbedded) {
      try { window.parent.postMessage({ type: 'nr:exit-immersive' }, '*') } catch {}
    }
    syncFullscreenUI()
    return
  }

  // 进入全屏：对齐赛车游戏，必须在用户点击的同步手势栈内直接调用原生全屏 API（避免 Safari/WebKit 经 postMessage 丢失用户手势）
  let entered = false
  try {
    if (typeof root.requestFullscreen === 'function') {
      try {
        await root.requestFullscreen({ navigationUI: 'hide' })
      } catch {
        await root.requestFullscreen()
      }
      entered = true
    } else if (typeof root.webkitRequestFullscreen === 'function') {
      // Safari/WebKit 的 webkitRequestFullscreen 可能是同步 void 函数，不依赖其立即返回值
      root.webkitRequestFullscreen()
      entered = true
    }
  } catch {
    entered = false
  }

  if (entered) {
    lockLandscapeSafe()
    syncFullscreenUI()
    return
  }

  // 仅当浏览器不支持或拒绝原生全屏（如 iPhone Safari）时，无缝通知外层切入原地沉浸全屏覆层
  if (isEmbedded) {
    try {
      window.parent.postMessage({ type: 'nr:enter-immersive' }, '*')
      return
    } catch {}
  }
  try { window.scrollTo(0, 1) } catch {}
  lockLandscapeSafe()
}
if (fullBtn) fullBtn.onclick = toggleFullscreen
if (pauseFullBtn) pauseFullBtn.onclick = toggleFullscreen
for (const evName of ['fullscreenchange', 'webkitfullscreenchange']) {
  document.addEventListener(evName, () => {
    if (getNativeFsEl()) lockLandscapeSafe()
    else unlockLandscapeSafe()
    syncFullscreenUI()
    resize()
    updateTouchLayout()
  })
}
window.addEventListener('message', e => {
  if (!e?.data || e.data.type !== 'nr:fullscreen-state') return
  parentFsActive = Boolean(e.data.active)
  syncFullscreenUI()
  requestAnimationFrame(() => { resize(); updateTouchLayout() })
})
syncFullscreenUI()

function popHey(ms = 1100, withVoice = false) {
  heyBubble.classList.add('show')
  if (withVoice && !replaying && !query.has('inspect')) playHeyVoice()
  clearTimeout(heyTimer)
  heyTimer = setTimeout(() => heyBubble.classList.remove('show'), ms)
}

const tuning = tuningPanel(patch => {
  if (patch === 'reset') {
    const { curve, offsetMs, distance, bgm, sfx, targetFps } = defaults
    patch = { curve, offsetMs, distance, bgm, sfx, targetFps, reduceShake:false, reduceFlash:false, scrollSpeed: defaults[settings.difficulty] }
    setSfxMode(defaultSfxMode())
    if (muted) audio(true)
  }
  if (patch.unmute) {
    if (muted) audio(true)
    updateSettingsUI()
    return
  }
  if (patch.sfxMode !== undefined) {
    setSfxMode(patch.sfxMode)
    if (patch.sfxMode !== 'off' && muted) audio(true)
    if (!watching && clockSource?.setSfxGate) clockSource.setSfxGate(patch.sfxMode === 'locked')
    updateSettingsUI()
    return
  }
  if ((patch.bgm > 0 || patch.sfx > 0) && muted) audio(true)
  if (patch.sfx > 0 && !isKeySoundEnabled()) setKeySoundEnabled(true)
  settings = setSettings(patch, settings)
  if (!watching && patch.offsetMs !== undefined && mode === 'paused') {
    clockSource?.setOffset?.(settings.offsetMs)
    if (clockSource) b = clockSource.now()
  }
  updateSettingsUI()
})
$('#quality').onclick=()=>{
  const nextIdx = (QUALITY_ORDER.indexOf(qualityTier) + 1) % QUALITY_ORDER.length
  qualityTier = QUALITY_ORDER[nextIdx]
  localStorage.setItem('nr-quality', qualityTier)
  resize()
}
resize()
let selectedPack, defaultMeta, browsing=false, menuZoom=0
const upload = $('#upload-song'), restore = $('#restore-song'), fileInput = $('#local-song'), customTag = $('#custom-song-tag')
const songStatus = $('#song-status')
const picker = $('#catalog')
const renderList=songList(picker,entry=>switchSong(()=>openSong(entry),'载入中…'))
$('#watch').onclick = () => {
  if (muted || !settings.sfx) {
    songStatus.textContent = '请先开启声音并调高打击音量'
    return
  }
  start(null, true)
}
$('#leave-watch').onclick = () => $('#btn-pause-home').click()

// 统一当前选中曲无缝交叉淡入淡出试听逻辑（主页默认播第 1 首 AIZO，选哪首平滑切哪首）
let auditionSeq = 0
function currentSongId() {
  return selectedPack ? (selectedPack.entry?.id || selectedPack.id || 'custom') : 'aizo'
}
function syncAudition(fadeSec = 0.36) {
  const want = mode === 'home' && !watching && !document.hidden && !query.has('inspect')
  if (!want) {
    auditionSeq++
    stopTrackAudition(0.20)
    return
  }
  const seq = ++auditionSeq
  const id = currentSongId()
  const readyBuf = selectedPack?.buffer ?? aizoBuffer
  if (readyBuf) {
    startTrackAudition(readyBuf, { id, fadeSec })
    return
  }
  preloadAizoBuffer().then(buf => {
    if (!aizoBuffer) aizoBuffer = buf
    if (seq !== auditionSeq || mode !== 'home' || watching || document.hidden) return
    if (!selectedPack) startTrackAudition(buf, { id: 'aizo', fadeSec })
  }).catch(() => {})
}
const tryUnlockAudition = () => {
  if (mode === 'home' && !muted && !document.hidden) {
    if (selectedPack?.buffer || aizoBuffer) unlockAudition()
  }
}
window.addEventListener('pointerdown', tryUnlockAudition, { passive: true })
window.addEventListener('keydown', tryUnlockAudition, { passive: true })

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
  const isCustom = !!(song && !song.entry)
  restore.hidden = !isCustom
  if (customTag) {
    customTag.hidden = !isCustom
    if (isCustom) customTag.textContent = `当前自选曲：${chartsMeta.title}（${chartsMeta.bpm.toFixed(1)} BPM · 已自动生成简单/高难谱面）`
  }
  songStatus.textContent=''
  updateSettingsUI()
  syncAudition(0.36)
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
  const diffBtns = document.querySelectorAll('#song-panel button[data-diff]')
  const watchBtn = $('#watch')
  watchBtn.disabled = picker.disabled = upload.disabled = restore.disabled = $('#launch').disabled = true
  diffBtns.forEach(btn => { btn.disabled = true })
  songStatus.textContent = message
  try {
    const song = await load()
    picker.disabled = false
    selectSong(song)
  } catch (error) {
    selectSong(selectedPack)
    songStatus.textContent = error.message
  } finally {
    picker.disabled = upload.disabled = restore.disabled = false
    diffBtns.forEach(btn => { btn.disabled = false })
    const actorBusy = $('#actor').disabled
    $('#launch').disabled = watchBtn.disabled = actorBusy
  }
}

minimal.addEventListener('change',updateSettingsUI)
function selectedLevel() {
  const id = selectedPack ? selectedPack.entry?.id : 'aizo'
  const level = chartLevel(id,settings.difficulty)
  return level ? ' Lv.'+level : ''
}
function updateSettingsUI() {
  document.querySelectorAll('#song-panel button[data-diff]').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.diff === settings.difficulty))
  })
  renderList(selectedPack?.entry?.id ?? (selectedPack?'local':'aizo'),settings.difficulty)
  $('#now-song').textContent=selectedPack?.entry?.title || chartsMeta.title
  const local=selectedPack && !selectedPack.entry
  const sec=Math.floor(chartsMeta.shortEndSec)
  $('#local-info').textContent=local?chartsMeta.bpm.toFixed(1)+' BPM · '+Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0'):''
  const id = selectedPack ? selectedPack.entry?.id : 'aizo'
  const detail = chartBreakdown(id, settings.difficulty)
  if(!picker.disabled) songStatus.textContent = detail
    ? (settings.difficulty==='hard' ? '高难' : '简单') + selectedLevel() + ' · ' + detail
    : (settings.difficulty==='hard' ? '高难'+selectedLevel()+' · ↑ 上滑 / 空格' : '简单'+selectedLevel()+' · D F J K')
  setMix(settings)
  const sfxMode = getSfxMode()
  tuning.sync(settings, isKeySoundEnabled(), minimal.matches, muted, sfxMode)
  document.body.classList.toggle('reduce-motion',reducedMotion())
  document.body.classList.toggle('reduce-flash',reducedFlash())
  if (takeMode) {
    const armed = !selectedPack && settings.difficulty==='hard'
    $('#launch em').textContent = armed ? 'REC' : 'START'
    if (!selectedPack) songStatus.textContent = armed ? '实打记录 · 结算下载' : '选高难开启记录'
  }
  const ks = isKeySoundEnabled()
  const modeLabel = sfxMode === 'locked' ? '锁拍节拍' : sfxMode === 'live' ? '即按瞬态' : '关'
  $('#ks-toggle').setAttribute('aria-pressed', String(ks))
  $('#ks-toggle').textContent = '打击音: ' + (ks ? '开' : '关')
  $('#btn-pause-ks').textContent = '打击音效: ' + modeLabel

}

document.querySelectorAll('#song-panel button[data-diff]').forEach(btn => {
  btn.onclick = () => { settings = setSettings({ difficulty: btn.dataset.diff }); updateSettingsUI(); sound('cue') }
})
const toggleKS = () => {
  const next = setKeySoundEnabled(!isKeySoundEnabled())
  if (!watching && clockSource?.setSfxGate) clockSource.setSfxGate(next && getSfxMode() === 'locked')
  updateSettingsUI()
}
const cyclePauseSfx = () => {
  const cur = getSfxMode()
  const next = cur === 'locked' ? 'live' : cur === 'live' ? 'off' : 'locked'
  setSfxMode(next)
  if (!watching && clockSource?.setSfxGate) clockSource.setSfxGate(next === 'locked')
  updateSettingsUI()
}
$('#ks-toggle').onclick = toggleKS
$('#btn-pause-ks').onclick = cyclePauseSfx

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

  // 中/低画质在对局期间跳过 2D Canvas 速度线重绘，仅保留失误淡红警示，降低移动端合成负载
  if (qualityTier === 'high') {
    const beatFlash = Math.exp(-6 * (Math.max(0, b) % 1))
    ctx.strokeStyle = 'rgba(120,235,255,' + (0.04 + 0.14 * beatFlash).toFixed(3) + ')'
    ctx.lineWidth = 1.2
    ctx.beginPath()
    const cx = w * 0.5, cy = h * 0.34
    for (let i = 0; i < rays.length; i++) {
      const r0 = rays[i]
      const radius = 0.28 + ((time * 1.85 + r0[1]) % 1) * 0.52
      const dx = w * Math.cos(r0[0]), dy = h * Math.sin(r0[0])
      ctx.moveTo(cx + dx * radius, cy + dy * radius)
      ctx.lineTo(cx + dx * (radius + 0.09 * r0[2]), cy + dy * (radius + 0.09 * r0[2]))
    }
    ctx.stroke()
  }

  if (!burst) return

  if (impactType === 'damage') {
    ctx.fillStyle = `rgba(255,20,58,${(burst * 0.18).toFixed(3)})`
    ctx.fillRect(0, 0, w, h)
    return
  }

}

function isTouchEvent(event) {
  return !!(event && event.pointerType === 'touch')
}
function isRealTouchEvent(event) {
  return !!(event && event.pointerType === 'touch' && (event.isTrusted || simulateRealTouchLag))
}
function getWindows(isTouch = false) {
  const table = isTouch ? WINDOWS_TOUCH_BY_DIFF : WINDOWS_BY_DIFF
  return table[settings.difficulty] || table.simple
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
  const tag = (watching ? 'AUTO · 观谱' : settings.difficulty === 'hard' ? 'HARD' : 'SIMPLE') + (selectedLevel() || ' · LOCAL')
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
  // .lfx DOM layers are hidden in four-lane mode; feedback renders directly on the 3D canvas rings & beams.
  if (replaying) return
  if (reducedFlash()) return
  void l; void grade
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
async function start(source = null, auto = false) {
  if (loading || $('#actor').disabled || picker.disabled) return
  auditionSeq++
  stopTrackAudition(0.18)
  endShot = null
  document.body.classList.remove('instant-result')
  watching = auto
  $('#leave-watch').hidden = !auto
  $('#btn-pause-home').textContent = '返回选歌'
  $('#btn-pause-ks').hidden = auto
  take=undefined
  const prior=$('#take-download')
  if (prior) { URL.revokeObjectURL(prior.href); prior.remove() }
  const run=++runId
  clearInterval(countdownTimer)
  clockSource?.stop?.()
  clockSource = null

  inputEpoch = performance.now()
  previousScanBeat = 0
  resetHitDedupe()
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
  lastLaneHitAt.fill(-99999)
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
  popHey(1150, true)
  // Prepare sleek opening track banner (shown during first 2.5s of 5s prep, gone before 2s quiet read window)
  ibTag.textContent = (auto ? 'AUTO · 观谱' : settings.difficulty === 'hard' ? 'HARD' : 'SIMPLE') + (selectedLevel() || '')
  ibTitle.textContent = selectedPack?.entry?.title || chartsMeta.title
  ibMeta.textContent = `司冯版　·　${chartsMeta.bpm.toFixed(1)} BPM　·　${events.length} NOTES`
  introBanner.classList.remove('show')
  status()

  if (source?.now) {
    clockSource = source
  } else {
    try {
      if (!selectedPack && !aizoBuffer) {
        readyLabel.hidden = false
        readyLabel.textContent = '载入音频…'
        aizoBuffer = await preloadAizoBuffer()
      }
      if(run!==runId) return
      const useLockedSfx = !auto && !muted && getSfxMode() === 'locked'
      clockSource = aizoClock(selectedPack?.buffer ?? aizoBuffer, chartsMeta, settings.lengthMode, auto ? 0 : settings.offsetMs, auto ? events : null, PREP_SECONDS, useLockedSfx ? events : null)
    } catch (err) {
      if(run!==runId) return
      if (auto) {
        $('#btn-pause-home').click()
        songStatus.textContent = '观谱音频加载失败'
        return
      }
      console.warn('AIZO 音频解码失败，回退合成鼓点:', err)
      clockSource = fallbackClock()
    }
  }
  if (!auto && takeMode && !selectedPack && settings.difficulty==='hard' && !source && clockSource.eventSeconds)
    take=playTake(events,chartsMeta,clockSource,settings)
  if(document.hidden && mode==='fight') pauseGame()
  else if(mode==='paused'||mode==='countdown') clockSource?.pause?.()
  status()
}

function finish() {
  if (watching) return $('#btn-pause-home').click()
  clearInterval(countdownTimer)
  clockSource?.stop?.()
  clearTimeout(heyTimer)
  heyBubble.classList.remove('show')
  introBanner.classList.remove('show')
  jump=landSquash=slashT=burst=0
  // 结算一镜到底运镜：记录此刻镜头与主角真实位置，平滑弧线拉回低机位英雄结算特写
  const instantEnd = query.has('inspect') || reducedMotion()
  document.body.classList.toggle('instant-result', instantEnd)
  endShot = {
    t: instantEnd ? 1 : 0,
    dur: 0.94,
    fromCamPos: camera.position.clone(),
    fromLook: _camCurLook.clone(),
    fromFov: camera.fov,
    fromRoninPos: ronin.position.clone(),
    fromRoninRotY: ronin.rotation.y,
    fromRoninScale: ronin.scale.y || 0.48
  }
  screen('end')
  setPenguinAction('idle')
  const acc = judgedCount ? accuracy() : 0
  const rank = rankFor(acc)
  const fullCombo = judgedCount===totalJudgements && counts.PERFECT+counts.GREAT===totalJudgements
  const badge = fullCombo ? (counts.GREAT ? 'FULL COMBO' : 'ALL PERFECT') : ''
  const sig = chartSignature(events.length, Math.floor(chartsMeta.shortEndSec))

  const { isNewBest, best } = saveBestRecord(settings.difficulty, settings.lengthMode, {
    score: scorePoints, rank, accuracy: acc, maxCombo, badge
  }, selectedPack?.id, sig)
  $('#rank').textContent = rank
  $('#res-badge').textContent = badge || (isNewBest ? 'NEW BEST' : '')
  $('#res-badge').dataset.tier = badge === 'ALL PERFECT' ? 'ap' : badge === 'FULL COMBO' ? 'fc' : isNewBest ? 'best' : ''
  const timing = hitTiming(events)
  const mean = timing.mean===null ? '—' : (timing.mean>0?'+':'')+timing.mean.toFixed(1)+' ms'
  const lines = [
    `总分 ${scorePoints.toLocaleString()}${isNewBest ? '  ★ NEW BEST' : ''}`,
    `历史最高 ${best.score.toLocaleString()} (${best.rank})`,
    [`准确率 ${acc.toFixed(1)}%`, `Max Combo ${maxCombo}`],
    [`PERFECT ${counts.PERFECT}`, `GREAT ${counts.GREAT}`, `GOOD ${counts.GOOD}`, `BAD ${counts.BAD}`, `MISS ${counts.MISS}`],
    [`命中分布`, `FAST ${timing.fast}`, `正中 ${timing.exact}`, `LATE ${timing.late}`],
    [`平均偏移 ${mean}`, `（负早 / 正晚）`]
  ]
  const p = $('dialog p')
  p.replaceChildren()
  lines.forEach((line, idx) => {
    if (idx) p.append(document.createTextNode('\n'))
    if (typeof line === 'string') {
      p.append(document.createTextNode(line))
    } else {
      line.forEach((chunk, ci) => {
        if (ci) p.append(document.createTextNode('　'))
        const span = document.createElement('span')
        span.className = 'res-chip'
        span.textContent = chunk
        p.append(span)
      })
    }
  })
  // 结算页一键偏移校准：本局命中样本足够且平均偏移 >= 10ms 时，一键将 offsetMs 累加 mean 归零
  const canCal = !watching && timing.count >= 15 && timing.mean !== null && Math.abs(timing.mean) >= 10
  const suggestedOffset = canCal ? clampOffset(settings.offsetMs + Math.round(timing.mean)) : settings.offsetMs
  if (canCal && suggestedOffset !== settings.offsetMs) {
    const meanStr = (timing.mean > 0 ? '+' : '') + Math.round(timing.mean) + 'ms'
    const nextStr = (suggestedOffset > 0 ? '+' : '') + suggestedOffset + 'ms'
    calApplyBtn.hidden = false
    calApplyBtn.disabled = false
    calApplyBtn.dataset.applied = 'false'
    calApplyBtn.textContent = `一键校准偏移（均偏 ${meanStr} → 设为 ${nextStr}）`
    calApplyBtn.onclick = () => {
      settings = setSettings({ offsetMs: suggestedOffset }, settings)
      updateSettingsUI()
      calApplyBtn.disabled = true
      calApplyBtn.dataset.applied = 'true'
      calApplyBtn.textContent = `已校准：判定偏移 ${nextStr}（下次开局生效）`
    }
  } else {
    calApplyBtn.hidden = true
    calApplyBtn.onclick = null
  }
  updateSettingsUI()
  const dlg = $('dialog')
  dlg.showModal()
  // 避免模态框刚弹出时浏览器默认给主按钮套上生硬表单聚焦环（键盘 Tab 仍正常触发 :focus-visible）
  try { document.activeElement?.blur?.() } catch {}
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
$('#btn-restart').onclick = () => start(null, watching)
$('#pause-btn').onclick = pauseGame
$('#btn-resume').onclick = resumeGame
$('#home').onclick = () => {
  clearInterval(countdownTimer)
  clockSource?.stop?.()
  runId++
  take=undefined
  introBanner.classList.remove('show')
  screen('home')
  $('#leave-watch').hidden = true
  watching = false
  browse(true)
  setPenguinAction('idle')
  zoom = 0; endShot = null; lane = rail = lastRail = actorTargetRail = 1
  lastInputLane = -1; lastInputAt = -Infinity; chordLockUntil = 0
  burst = jump = slashT = landSquash = 0
  updateSettingsUI()
  syncAudition(0.42)
}
$('#btn-pause-home').onclick = () => {
  clearInterval(countdownTimer)
  clockSource?.stop?.()
  runId++
  take=undefined
  introBanner.classList.remove('show')
  screen('home')
  $('#leave-watch').hidden = true
  browse(true)
  watching = false
  setPenguinAction('idle')
  zoom = 0; endShot = null; lane = rail = lastRail = actorTargetRail = 1
  lastInputLane = -1; lastInputAt = -Infinity; chordLockUntil = 0
  burst = jump = slashT = landSquash = 0
  updateSettingsUI()
  syncAudition(0.42)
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
  if (n && !watching && getSfxMode() === 'locked') clockSource?.setSfxGate?.(false)
  if (!replaying && getSfxMode() !== 'off') feedbackSound('late')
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
// The output clock accounts for audio latency; real mobile touch events also
// compensate display+touch pipeline lag without shifting the visual note clock.
function inputBeat(event) {
  const realTouch = isRealTouchEvent(event)
  const touchLagMs = realTouch ? TOUCH_INPUT_LAG_MS : 0
  const age = event && event.timeStamp > 0 ? performance.now() - event.timeStamp : 0
  if (event && event.timeStamp > 0 && age > 0) {
    // Do not reinterpret stale input as a new hit on a later beat.
    if (event.timeStamp < inputEpoch || age > MAX_INPUT_QUEUE_MS) return null
    if (clockSource.eventBeat) return clockSource.eventBeat(event.timeStamp, touchLagMs)
    return clockSource.now() - (age + touchLagMs) / (1000 * chartsMeta.beatSec)
  }
  if (touchLagMs > 0) {
    if (clockSource.eventBeat) return clockSource.eventBeat(0, touchLagMs)
    return clockSource.now() - touchLagMs / (1000 * chartsMeta.beatSec)
  }
  return clockSource.now()
}

function pressLane(l, event) {
  if (mode !== 'fight' || document.hidden || !clockSource) return
  laneFeedback[l].press = 1

  const curBeat = inputBeat(event)
  if (curBeat===null) return
  const beatSec = chartsMeta.beatSec || (60 / chartsMeta.bpm)

  // Re-gripping a live hold is not a second tap — UNLESS the hold is already
  // within release grace near its tail AND a fresh same-lane note is already
  // inside the GREAT hit window (prevents swallowing tight hold-to-tap notes).
  const isTouch = isTouchEvent(event)
  const win = getWindows(isTouch)
  const candidate = nearestInput(curBeat, l, false, !isTouch, isTouch)
  const slideSnap = isTouch ? 0.88 : 0.72
  const brokenSlide = events.find(n => {
    if (n.done || !n.holding || curBeat>=n.at+n.duration || n.holdReleaseAt < 0) return false
    const targetLane = n.type === 'slide' ? slideLaneAt(n, curBeat) : n.lane
    return Math.abs(l - targetLane) <= (isTouch ? 0.92 : 0.85)
  })
  if (brokenSlide) {
    const tailRemainMs = (brokenSlide.at + brokenSlide.duration - curBeat) * beatSec * 1000
    const candMs = candidate ? Math.abs((curBeat - candidate.at) * beatSec * 1000) : Infinity
    if (candidate && tailRemainMs <= win.holdReleaseGraceMs && candMs <= win.great) {
      // Cleanly complete the ending hold and let the new note register!
      brokenSlide.holding = false
      brokenSlide.done = true
      brokenSlide.success = true
    } else {
      brokenSlide.holdReleaseAt = -1
      return
    }
  }

  // A finger may follow a slide or re-grip a hold without creating a stray tap.
  if (events.some(n=>n.holding && curBeat<n.at+n.duration && Math.abs(l-slideLaneAt(n,curBeat))<=slideSnap)) return
  if (isTouch && candidate?.type==='flick') {
    const pointer=activePointers.get(event.pointerId)
    if(pointer) pointer.flickTarget=candidate
    return
  }
  // On desktop keyboard, pressing a lane key while a Flick is in window on that
  // lane should neither auto-hit the Flick nor penalize/block an accompanying Space press.
  if (!isTouch && !candidate && nearestInput(curBeat, l, true, false, false)) {
    keyClick(l)
    return
  }
  if (bounced(l,curBeat*beatSec*1000)) return
  if (!candidate) {
    // 刚命中同轨 115ms 内的触屏手指回弹/连触，不误判空按 BAD
    if (isTouch && performance.now() - lastLaneHitAt[l] < 115) return
    if (event.type!=='pointermove') emptyPress(l,curBeat)
    return
  }
  judgeCandidate(candidate,curBeat,isTouch)
}

function nearestInput(curBeat, laneIndex, flickOnly, excludeFlick = false, isTouch = false) {
  const win = getWindows(isTouch)
  let best = null, distance = Infinity
  for (const n of events) {
    if (n.done || n.holding || (laneIndex>=0 && n.lane!==laneIndex)) continue
    const flick = n.type==='flick'
    if (flickOnly && !flick) continue
    if (excludeFlick && flick) continue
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

function judgeCandidate(n, curBeat, isTouch = false) {
  const ms = (curBeat-n.at)*chartsMeta.beatSec*1000
  const grade = gradeInput(ms,getWindows(isTouch),n.type==='flick')
  // 锁拍模式下由硬件音频时钟 0ms 对齐 BGM 发声，命中立即保持/恢复开闸；即按模式发超短瞬态去重单音
  if (!replaying && grade !== 'BAD') {
    const sfxMode = getSfxMode()
    if (sfxMode === 'locked') clockSource?.setSfxGate?.(true)
    else if (sfxMode === 'live') strike(n, grade)
    if (isTouch && !watching) haptic(n.type === 'flick' || n.chordCount === 2 ? 'heavy' : 'tap')
  }
  take?.judge(n,grade,ms)
  if (grade==='BAD') resolveMiss(n,ms,true)
  else {
    lastLaneHitAt[n.lane] = performance.now()
    resolveHit(grade,n,ms)
  }
}

// Touch is judged on the stroke, not on initial contact; downBeat bridges swipe travel lag. Space remains global.
function triggerFlickAny(event, preferredLane = -1, downBeat = null) {
  if (mode !== 'fight' || document.hidden || !clockSource) return false
  const curBeat = inputBeat(event)
  if (curBeat===null) return false
  const isTouch = isTouchEvent(event)
  const beatSec = chartsMeta.beatSec || (60 / chartsMeta.bpm)
  const validDown = isTouch && downBeat !== null && Number.isFinite(downBeat) &&
    curBeat >= downBeat && (curBeat - downBeat) * beatSec <= 0.18
  let n = nearestInput(curBeat,preferredLane,true,false,isTouch)
  if (!n && validDown) n = nearestInput(downBeat,preferredLane,true,false,isTouch)
  if (preferredLane<0 && bounced(4,curBeat*beatSec*1000)) return true
  if (!n) {
    if (preferredLane<0) emptyPress(4,curBeat)
    return preferredLane<0
  }
  if (preferredLane>=0 && bounced(n.lane,curBeat*beatSec*1000)) return false
  // 触屏划动过程中只要按下到划出跨越了音符拍点，即精准取最贴近拍点的接触时刻，消除划动距离造成的 +35~50ms 偏晚
  const judgeBeat = validDown ? Math.max(downBeat, Math.min(curBeat, n.at)) : curBeat
  judgeCandidate(n,judgeBeat,isTouch)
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
    else if (mode === 'countdown') { e.preventDefault(); clearInterval(countdownTimer); screen('paused') }
    return
  }
  if (e.code === 'KeyR' && (mode === 'fight' || mode === 'paused' || mode === 'end')) {
    e.preventDefault(); start(null, watching); return
  }
  if (e.code === 'Enter' && mode === 'home' && !$('#play').disabled && document.activeElement.tagName !== 'BUTTON') {
    browsing ? start() : browse(true); return
  }
  // 选歌页键盘快捷操作：↑/↓ 顺滑切歌并切换试听，←/→ 切简单/高难
  if (mode === 'home' && browsing && !picker.disabled) {
    if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
      e.preventDefault()
      const btns = [...picker.querySelectorAll('.song-card')]
      const curIdx = btns.findIndex(btn => btn.getAttribute('aria-pressed') === 'true')
      const nextIdx = curIdx < 0 ? 0 : (curIdx + (e.code === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length
      btns[nextIdx]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      btns[nextIdx]?.click()
      return
    }
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      e.preventDefault()
      const targetDiff = e.code === 'ArrowLeft' ? 'simple' : 'hard'
      if (settings.difficulty !== targetDiff) {
        settings = setSettings({ difficulty: targetDiff })
        updateSettingsUI()
        sound('cue')
      }
      return
    }
  }
  if (watching || mode !== 'fight') return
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
  pressLane(l, e)
  laneHoldCount[l] = 1
  focusActorOnInput(l, 'down')
  syncLaneButtons()
})
addEventListener('keyup', e => {
  const l = KEY_MAP[e.code]
  if (mode==='fight' && (l!==undefined || e.code==='Space')) take?.input(e,'up',l??4,settings.offsetMs)
  if (l === undefined) return
  laneHoldCount[l] = Math.max(0, laneHoldCount[l] - 1)
  syncLaneButtons()
})

// 真多点触控：覆盖宽大下半屏 + 轨缝智能吸附 + 高迟滞跨轨防邻轨误触
touchZoneEl.addEventListener('pointerdown', e => {
  if (watching || mode !== 'fight') return
  e.preventDefault()
  const handlerNow = performance.now()
  const hit = mapTouchPoint(e.clientX, e.clientY)
  const l = resolveTouchDownLane(hit, e)
  take?.input(e,'down',l,settings.offsetMs)
  const downBeat = clockSource ? inputBeat(e) : null
  activePointers.set(e.pointerId, {
    lane: l,
    downLane: l,
    downBeat,
    startX: e.clientX,
    startY: e.clientY,
    maxY: e.clientY,
    laneW: hit.laneW,
    flicked: false,
    flickTarget: null
  })
  pressLane(l, e)
  const strikeDone = performance.now()
  const evAge = e.timeStamp > 0 ? Math.max(0, handlerNow - e.timeStamp) : 0
  inputPerf.eventToHandlerMs = Math.round(evAge * 100) / 100
  inputPerf.handlerToStrikeMs = Math.round((strikeDone - handlerNow) * 100) / 100
  inputPerf.lastTouchLane = l
  inputPerf.lastTouchX = Math.round(e.clientX)
  inputPerf.lastTouchY = Math.round(e.clientY)
  pendingPaintPerf = { handlerNow, lane: l, x: inputPerf.lastTouchX, y: inputPerf.lastTouchY, evAge: inputPerf.eventToHandlerMs, strikeMs: inputPerf.handlerToStrikeMs }
  try { touchZoneEl.setPointerCapture(e.pointerId) } catch {}
  focusActorOnInput(l, 'down')
  syncLaneButtons()
})
function swipeUp(st, e) {
  if (st.flicked) return false
  if (e.clientY > st.maxY) st.maxY = e.clientY
  const dy = Math.max(st.startY, st.maxY) - e.clientY
  const dx = Math.abs(e.clientX - st.startX)
  const minDy = Math.max(8, Math.min(12, st.laneW * 0.16))
  if (dy < minDy || dy < dx * 0.45) return false
  take?.input(e,'swipe',st.lane,settings.offsetMs)
  let hit = triggerFlickAny(e, st.lane, st.downBeat)
  if (!hit && st.downLane !== st.lane && dx < st.laneW * 1.15) {
    hit = triggerFlickAny(e, st.downLane, st.downBeat)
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
    // 提高基于当前 3D 轨宽的跨轨迟滞（20% 轨宽），彻底抑制手指边缘微颤误触邻轨
    const middle = hit.left + (st.lane + 0.5) * hit.laneW
    const hysteresis = Math.max(8, Math.min(18, hit.laneW * 0.20))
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
document.addEventListener('visibilitychange',()=>{
  if (document.hidden) {
    auditionSeq++
    stopTrackAudition(0.12)
    if (browsing) updateSettingsUI()
    suspendPlay()
  } else {
    syncAudition(0.32)
  }
})
window.addEventListener('pagehide',suspendPlay)

function isLaneNearHeld(targetLaneFloat) {
  for (let i = 0; i < 4; i++) {
    if (heldLanes[i] && Math.abs(i - targetLaneFloat) <= 0.85) return true
  }
  return false
}

function updateJudgementsAndHolds() {
  const useTouchMode = !watching && (mobile.matches || simulateRealTouchLag)
  const win = getWindows(useTouchMode)
  const missLagGraceMs = useTouchMode ? TOUCH_INPUT_LAG_MS : 0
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
    if (watching && !n.holding && b >= n.at) {
      // The sample is already on the audio clock. Only drive visuals here.
      resolveHit('PERFECT', n, 0)
      if (n.done) continue
    }
    if (n.holding) {
      const endBeat = n.at + n.duration
      const curTarget = n.type === 'slide' ? slideLaneAt(n, b) : n.lane
      const nearHeld = watching || isLaneNearHeld(curTarget)
      if (nearHeld) {
        n.holdReleaseAt = -1
        while (b - n.lastTickBeat >= 0.25 && n.lastTickBeat + 0.25 <= endBeat + 0.02) {
          n.lastTickBeat += 0.25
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
        if (!watching && getSfxMode() === 'live') hitDetail('release',Math.round(curTarget))
        laneFeedback[Math.round(curTarget)].kind='hold'
        laneFeedback[Math.round(curTarget)].hit = 1
        hudDirty = true
      }
    } else {
      const lateMs = (b - n.at) * beatSec * 1000
      const deadline = win.good*(n.type==='flick' ? 1.15 : 1) + missLagGraceMs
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
  const targetFps = settings.targetFps === 60 ? 60 : 120
  if (targetFps === 60 && lastRenderNow > 0 && now - lastRenderNow < 15.2) {
    requestAnimationFrame(frame)
    return
  }
  lastRenderNow = now
  fpsFrames++
  if (now - fpsWindowStart >= 1000) {
    measuredFps = Math.round(fpsFrames * 1000 / Math.max(1, now - fpsWindowStart))
    fpsFrames = 0
    fpsWindowStart = now
  }
  const dt = held ? 0 : Math.min(0.075, (now - last) / 1000)
  last = now; time += dt
  if (mode === 'fight' && !held) {
    frames++; elapsed += dt
    if (elapsed > 2) {
      const { maxDpr, maxPixels } = qualityBudget()
      const targetRatio = Math.min(devicePixelRatio, maxDpr, Math.sqrt(maxPixels / Math.max(1, innerWidth * innerHeight)))
      const lowThreshold = targetFps === 120 ? 84 : 44
      const highThreshold = targetFps === 120 ? 110 : 56
      if (frames / elapsed < lowThreshold && ratio > 0.78) {
        ratio = Math.max(0.75, ratio * 0.86)
        renderer.setPixelRatio(ratio)
      } else if (frames / elapsed >= highThreshold && ratio < targetRatio - 0.04) {
        ratio = Math.min(targetRatio, ratio * 1.08)
        renderer.setPixelRatio(ratio)
      }
      elapsed = frames = 0
    }
  } else {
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
    fb.hit = Math.max(0, fb.hit - dt * (fb.kind==='tap' ? 6.8 : 5.1))
    fb.wrong = Math.max(0, fb.wrong - dt * 3.2)
  }

  hitTime -= dt
  if (hitTime <= 0 && hitEl.textContent !== '') { hitEl.textContent = ''; hitFlEl.textContent = '' }

  const songSec = clockSource?.elapsedSec?.() ?? 0
  const preparing = active && songSec < 0
  if (readyLabel.hidden === preparing) readyLabel.hidden = !preparing
  if (preparing) {
    const label = '准备  ·  ' + Math.ceil(-songSec)
    if (readyLabel.textContent !== label) readyLabel.textContent = label
  }
  const showBanner = preparing && songSec < -2.35 && songSec > -PREP_SECONDS + 0.1
  introBanner.classList.toggle('show', showBanner)
  // 中/低画质在局内关闭重型二遍 Reflector 镜面渲染（靠程序化湿路流光倒影保颜值、省 40%+ GPU 稳跑 60fps）；
  // 主菜单/选歌仍开启镜面倒影，高画质全程开启。
  setMirrorEnabled(!(showTrack && qualityTier !== 'high'))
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
  const stage=drawStage(palette,phase,fever,qualityTier==='low',reducedMotion(),showTrack)
  const kick = reducedMotion() ? 0 : (.12*chorus + .15*milestone)
  // Leave the full approach visible even at the slowest scroll speed.
  // Use the audio clock so a pause or slow frame cannot consume reading time.
  const entrance = clamp((songSec + PREP_SECONDS) / ENTRANCE_SECONDS)
  if (showTrack) zoom = reducedMotion() ? 1 : entrance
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
  const homeZ = portrait ? Math.max(5.8, 2.55 / a) : Math.max(4.05, 3.65 / a)

  if (mode === 'end' && endShot) {
    // 结算丝滑一镜到底运镜：从判定线俯视角弧线平稳降落至低机位主角胜利展示位（脚踏实地+湿路倒影）
    endShot.t = Math.min(1, endShot.t + dt / endShot.dur)
    const ep = 1 - Math.pow(1 - endShot.t, 3) // easeOutCubic
    const endRoninX = portrait ? 0 : Math.min(1.48, a * 4.35 * 0.23)
    const endRoninY = 0.01
    const endRoninScale = portrait ? 0.72 : 0.96
    const arcLift = Math.sin(ep * Math.PI) * 0.14 * (reducedMotion() ? 0 : 1)

    ronin.position.set(
      mix(endShot.fromRoninPos.x, endRoninX, ep),
      mix(endShot.fromRoninPos.y, endRoninY, ep) + arcLift * 0.35,
      mix(endShot.fromRoninPos.z, 0, ep)
    )
    // 角色丝滑转回正面面向镜头（最短角平滑旋转）
    const targetRotY = driftX * 0.26
    let dRot = targetRotY - endShot.fromRoninRotY
    while (dRot > Math.PI) dRot -= Math.PI * 2
    while (dRot < -Math.PI) dRot += Math.PI * 2
    ronin.rotation.set(0, endShot.fromRoninRotY + dRot * ep, 0, 'YXZ')
    const scEnd = mix(endShot.fromRoninScale, endRoninScale, ep)
    ronin.scale.set(scEnd, scEnd, scEnd)
  } else {
    // Keep feet on the player side. The blade reaches the fixed judge plane.
    ronin.position.set(
      mix(portrait ? .31*(1-menuZoom)+.39*menuZoom : Math.min(1.38, a * 4.35 * 0.18), railWorldX, z),
      (portrait && mode==="home" ? .06+1.51*menuZoom : mode==='home' ? .53*menuZoom : .004) + z * (0.052 + leap * .24),
      mix(0, JUDGE_Z + (portrait ? .68 : camSpec.isMobileLand ? .42 : .65), z) + z*leap*.22
    )
    ronin.rotation.set(
      z * (-.10 + movement*(.14*lift - .32*chop)),
      mix(driftX * 0.35, Math.PI + bank * 0.24, z),
      z * movement * (bank * .23 + Math.sin(slashT * Math.PI) * (side<2 ? .17 : -.17)*(1+kick)),
      'YXZ'
    )
    const baseSc = mix(mode==='home' ? (portrait?.77-.22*menuZoom:1-.19*menuZoom) : 1.0, camSpec.actorSc, z)
    const sq = 1 - landSquash * 0.10
    ronin.scale.set(baseSc * (1 + landSquash * 0.07), baseSc * sq, baseSc * (1 + landSquash * 0.07))
  }

  const penguinSpeed = (active ? (1.35 + kick + intensity * 0.08) : 1) * (reducedMotion() ? 0.15 : 1)
  actors?.draw(delta,mode,cue.beat,hot,scorePoints,reducedMotion(),reducedFlash(),lift,chop,entrance,bank,penguinSpeed)
  if (heyBubble.classList.contains('show') && (mode !== 'home' || z > .65)) {
    heyBubble.classList.add('in-fight')
    heyBubble.style.left = ''
    heyBubble.style.top = ''
  } else if (heyBubble.classList.contains('show')) {
    heyBubble.classList.remove('in-fight')
    tmpWorldPos.set(ronin.position.x, ronin.position.y + 1.98, ronin.position.z).project(camera)
    heyBubble.style.left = `${(tmpWorldPos.x * 0.5 + 0.5) * innerWidth}px`
    heyBubble.style.top = `${(-tmpWorldPos.y * 0.5 + 0.5) * innerHeight}px`
  }

  const distance = Math.max(0, b) * 4
  trail(dt, active && !reducedFlash() && !reducedMotion() && (jump>0 || (impactType!=='damage' && slashT>0)),
    Math.min(1,burst*(.53+.36*drive+.35*chorus+.23*milestone)+.9*chop),
    jump>0 || milestone>.5 ? 0xffae34 : impactType==='chord'?0xff50ad:LANE_COLORS[side], actors?.width ?? 1)
  // 横竖屏自适应近距宽屏公路机位，使 4 轨在判定线处宽大易按且上下视野开阔
  const camZ = mix(homeZ-.21*menuZoom, camSpec.camZ, z)
  setFxState(reducedFlash() ? 0 : Math.min(1, 0.25 * pulse + 0.56 * burst), impactType === 'flick' ? 0xf5b961 : showTrack && combo >= 20 ? 0xfde68a : burst > 0.1 ? LANE_COLORS[side] : 0x38bdf8)
  weather(dt, time, intensity)

  if (inspectCam) {
    camera.position.set(...inspectCam.pos)
    camera.lookAt(...inspectCam.target)
    camera.fov = inspectCam.fov ?? 32
  } else if (mode === 'end' && endShot) {
    const ep = 1 - Math.pow(1 - endShot.t, 3)
    const endCamX = driftX * 0.22
    const endCamY = portrait ? 1.38 : 1.18 - driftY * 0.08
    const endCamZ = portrait ? homeZ * 0.94 : homeZ * 0.96
    // 手机竖屏微向下看，使脚踏湿路的主角自然坐落在画面上半部黄金展示区（不浮空、不被底部结算卡挡住）
    const endLookY = portrait ? 0.28 : 1.04
    const arcY = Math.sin(ep * Math.PI) * 0.30
    camera.position.set(
      mix(endShot.fromCamPos.x, endCamX, ep),
      mix(endShot.fromCamPos.y, endCamY, ep) + arcY,
      mix(endShot.fromCamPos.z, endCamZ, ep)
    )
    _camCurLook.set(
      mix(endShot.fromLook.x, 0, ep),
      mix(endShot.fromLook.y, endLookY, ep),
      mix(endShot.fromLook.z, 0, ep)
    )
    camera.lookAt(_camCurLook)
    camera.fov = mix(endShot.fromFov, 40, ep)
  } else {
    camera.position.set(
      driftX*.28*(1-z),
      mix(1.18, camSpec.camY, z) - driftY * 0.12 * (1 - z),
      camZ
    )
    _camCurLook.set(
      0,
      mix(1.06, camSpec.lookY, z),
      camSpec.lookZ * z
    )
    camera.lookAt(_camCurLook)
    camera.fov = mix(40, camSpec.fov, z)
  }

  // 选歌页实时试听音频波形驱动（仅当选歌打开时更新当前选中卡与启动栏的 4 柱律动，零 GC）
  if (mode === 'home' && browsing) {
    const waveLive = getAuditionWave(_waveRaw)
    const beatBpm = chartsMeta?.bpm || 130
    const beatPhase = time * (beatBpm / 60) * Math.PI * 2
    const lerpK = 1 - Math.exp(-dt * 18)
    for (let i = 0; i < 4; i++) {
      const target = waveLive
        ? Math.min(1, Math.max(0.18, _waveRaw[i] * 0.92 + 0.16 + 0.12 * Math.sin(beatPhase + i * 1.15)))
        : 0.22
      _waveSmooth[i] += (target - _waveSmooth[i]) * lerpK
    }
    const activeWave = picker.querySelector('.song-card[aria-pressed="true"] .card-wave')
    const launchWave = $('#launch-wave')
    for (const el of [activeWave, launchWave]) {
      if (!el) continue
      el.classList.toggle('live', waveLive)
      if (waveLive) {
        const bars = el.children
        for (let i = 0; i < 4 && i < bars.length; i++) {
          bars[i].style.setProperty('--w', _waveSmooth[i].toFixed(3))
        }
      }
    }
  }
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  const endFadeOut = mode === 'end' && endShot ? Math.max(0, 1 - endShot.t * 2.2) : 0
  const trackVisible = showTrack || endFadeOut > 0.01
  scroll(distance, reducedFlash()?0:pulse, showTrack, intensity, breath)
  drawTrack(events, b, reducedFlash()?0:pulse, trackVisible, combo, reducedFlash()?null:laneFeedback, settings.scrollSpeed, heldLanes, lastHitNote, chartsMeta.beatSec, camera.matrixWorldInverse.elements, settings, fever,palette,reducedMotion()?0:phase, showTrack ? 1 : endFadeOut)

  renderer.info.reset()
  renderer.render(scene, camera)
  if (pendingPaintPerf) {
    const paintMs = Math.round((performance.now() - pendingPaintPerf.handlerNow) * 100) / 100
    inputPerf.handlerToPaintMs = paintMs
    inputPerf.sampleCount++
    inputPerf.samples.push({ ...pendingPaintPerf, paintMs })
    if (inputPerf.samples.length > 20) inputPerf.samples.shift()
    pendingPaintPerf = null
  }
  const { calls, triangles } = renderer.info.render
  const ac = audioBus().context
  window.__THREE_GAME_DIAGNOSTICS__ = {
    stage, palette, songSec, lowQuality: qualityTier === 'low', qualityTier, targetFps, measuredFps, auditionPlaying: isAuditionPlaying(), auditionId: currentSongId(), renderer: { calls, triangles, ...renderer.info.memory, dpr: renderer.getPixelRatio(), programs: renderer.info.programs.length },
    beat: b, section, chorus, fever, intensity, breath, reduceShake:reducedMotion(), reduceFlash:reducedFlash(), mode, combo, maxCombo, score: scorePoints, accuracy: accuracy(),
    judged: judgedCount, perfect: counts.PERFECT, great: counts.GREAT, good: counts.GOOD, bad: counts.BAD, miss: counts.MISS,
    difficulty: settings.difficulty, lengthMode: settings.lengthMode, scrollSpeed: settings.scrollSpeed,
    approachMs: approachTimeMs(settings.scrollSpeed), lastHitMs,
    rail, lane, jump, chop, slashT, actor: actors?.id, character: actors?.info(), sync: clockSource?.sync?.() ?? null,
    touchLayout: { ...touchLayout },
    inputPerf: { ...inputPerf, audioBaseLatencyMs: ac ? Math.round((ac.baseLatency || 0) * 10000) / 10 : null, audioOutputLatencyMs: ac ? Math.round((ac.outputLatency || 0) * 10000) / 10 : null }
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
  actors=mountCast(ronin,penguinRoot,blade,grip,penguinMixer)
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
  const playStrong = $('#play strong')
  if (playStrong) playStrong.textContent = '载入中…'
  // 并发拉取首屏音频（已瘦身至 ~1.5MB）与语音，不阻塞首屏进入
  if (!query.has('inspect')) {
    preloadHeyVoice()
    preloadAizoBuffer().then(buf => {
      aizoBuffer = buf
      syncAudition(0.45)
    }).catch(() => {})
  }
  // 场景模型、谱面清单与凑企鹅三路并行加载，显著降低手机弱网首屏等待
  const [, chartData] = await Promise.all([
    load(),
    loadCharts(),
    loadMinatoPenguin()
  ])
  scroll = makeLoop()
  drawTrack = track()
  setTheme('A')
  defaultMeta = chartsMeta = chartData.meta
  selectSong()
  updateSettingsUI()
  warmHitEffects()
  await warmCombatDom()
  loading = false
  picker.disabled = upload.disabled = false
  if (playStrong) playStrong.textContent = 'PLAY'
  $('#launch').disabled = $('#play').disabled = false
  updateSettingsUI()
  // 无缝通知父级站点（如 jiuhuweisi.com 的 IframeExperienceShell）已加载完成
  try { if (window.parent && window.parent !== window) window.parent.postMessage({ type: 'ssg:ready' }, '*') } catch {}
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
    setSimulateRealTouchLag(v) { simulateRealTouchLag = !!v },
    getSfxMode() { return getSfxMode() },
    setSfxMode(m) { setSfxMode(m); updateSettingsUI() },
    getSettings() { return { ...settings } },
    getJudgeBoxRect() { return $('#judge-line-box').getBoundingClientRect().toJSON() },
    getLanesRect() { return lanesEl.getBoundingClientRect().toJSON() },
    setPausedForScreenshot(v) { held = v },
    setInspectCamera(cfg) { inspectCam = cfg },
    triggerActorSwing(kind = 'chord') {
      actors?.swing?.(kind)
      for(const i of kind==='chord'?[0,3]:[2]){
        Object.assign(laneFeedback[i],{hit:1,wrong:0,kind,perfect:true})
      }
      slashT = 0.08
      burst = 0.92
      if (kind === 'flick') jump = 0.72
      impactType = kind === 'flick' ? 'flick' : kind === 'chord' ? 'chord' : 'slash'
    },
    getActorHandPos() { return actors?.handTarget?.().toArray() ?? null },
    getActorWorldPos() { return ronin.position.toArray() },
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
      // Notes render above the actor. Decorative floor lighting respects depth, so
      // the silhouette stays intact on the player side of the judge line.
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
    const step = (ms, live=false) => {
        // During a queue test audio keeps playing through the handler itself.
        advancingSince = live ? performance.now() : null
        b = position = ms/(chartsMeta.beatSec*1000)
        updateJudgementsAndHolds()
      }
    return step
    },
    triggerLiveFinishForQA() {
      // Trigger the genuine non-instant one-shot end camera transition for QA verification
      endShot = {
        t: 0, dur: 0.94,
        fromCamPos: camera.position.clone(),
        fromLook: _camCurLook.clone(),
        fromFov: camera.fov,
        fromRoninPos: ronin.position.clone(),
        fromRoninRotY: ronin.rotation.y,
        fromRoninScale: ronin.scale.y || 0.48
      }
      document.body.classList.remove('instant-result')
      screen('end')
      setPenguinAction('idle')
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
