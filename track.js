import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { noteZ, spawnDepth } from './approach.js'
import * as T from 'three'
import { scene, ronin } from './world.js'
import { floorKit, LANE_X, LANE_COLORS } from './line-kit.js'
import { slideLaneAt, approachTimeMs, beat as defaultBeatSec } from './score.js'

export const KEYS = ['D', 'F', 'J', 'K']
export const JUDGE_Z = 1.5
export { LANE_X, LANE_COLORS }
export const xOf = l => LANE_X[Math.max(0, Math.min(3, Math.round(l)))] ?? 0
export const height = () => 0

const KEY_HEX = ['#38bdf8', '#818cf8', '#f5b961', '#f43f5e']
const TAP_CYAN = 0x38bdf8
const FLICK_AMBER = 0xf5b961
const SLIDE_PURPLE = new T.Color(0x6366f1)
const SLIDE_PINK = new T.Color(0xec4899)
const SLIDE_BROKEN = new T.Color(0x3a4052)
const CHORD_WHITE = 0xe8f6ff

const basic = (color, opacity = 1) => new T.MeshBasicMaterial({
  color,
  transparent: opacity < 1,
  opacity,
  depthWrite: opacity === 1
})

function mesh(group, geometry, material, x, y, z) {
  const m = new T.Mesh(geometry, material)
  m.position.set(x, y, z)
  group.add(m)
  return m
}

function makeKeycapTexture(letter, hex) {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const ctx = c.getContext('2d')
  ctx.clearRect(0, 0, 256, 256)
  const pad = 18, r = 42, s = 256 - pad * 2
  ctx.fillStyle = 'rgba(7,11,32,0.92)'
  ctx.beginPath()
  ctx.moveTo(pad + r, pad); ctx.arcTo(pad + s, pad, pad + s, pad + s, r)
  ctx.arcTo(pad + s, pad + s, pad, pad + s, r); ctx.arcTo(pad, pad + s, pad, pad, r)
  ctx.arcTo(pad, pad, pad + s, pad, r); ctx.closePath(); ctx.fill()
  ctx.lineWidth = 18
  ctx.strokeStyle = hex
  ctx.stroke()
  ctx.fillStyle = '#ffffff'
  ctx.font = '900 132px "Anton","Arial Black",sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(letter, 128, 136)
  const tex = new T.CanvasTexture(c)
  tex.colorSpace = T.SRGBColorSpace
  return tex
}

function makeJudgeLetterTexture(letter, hex) {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const ctx = c.getContext('2d')
  ctx.clearRect(0, 0, 256, 256)
  // Ultra-clean frosted aura inside the judge circle (jiuhuweisi.com minimal typography)
  const g = ctx.createRadialGradient(128, 128, 10, 128, 128, 110)
  g.addColorStop(0, hex + '1f')
  g.addColorStop(0.72, hex + '08')
  g.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(128, 128, 110, 0, Math.PI * 2)
  ctx.fill()
  ctx.font = '700 112px "HarmonyOS Sans SC","PingFang SC","Microsoft YaHei",system-ui,sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.shadowColor = hex
  ctx.shadowBlur = 14
  ctx.fillStyle = 'rgba(248, 252, 255, 0.94)'
  ctx.fillText(letter, 128, 132)
  const tex = new T.CanvasTexture(c)
  tex.colorSpace = T.SRGBColorSpace
  return tex
}

// 精工玻璃质感圆角棱切音符贴图（彻底取代原本丑陋生硬的长方体砖块！）
function makeNoteTexture(kind) {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 192
  const ctx = c.getContext('2d')
  ctx.clearRect(0, 0, 512, 192)

  const palettes = {
    tap:   { glow: 'rgba(56,189,248,0.58)', top: '#dff6ff', mid: '#38bdf8', bot: '#0c4a6e', rim: '#bae6fd', core: '#ffffff', side: '#7dd3fc' },
    chord: { glow: 'rgba(251,191,36,0.62)', top: '#fffbeb', mid: '#f5b961', bot: '#78350f', rim: '#fef3c7', core: '#ffffff', side: '#fde68a' },
    flick: { glow: 'rgba(244,63,94,0.62)',  top: '#fff1f2', mid: '#f43f5e', bot: '#881337', rim: '#fecdd3', core: '#fff5f7', side: '#fda4af' },
    hold:  { glow: 'rgba(129,140,248,0.55)',top: '#eef2ff', mid: '#818cf8', bot: '#312e81', rim: '#e0e7ff', core: '#ffffff', side: '#c7d2fe' }
  }
  const p = palettes[kind] || palettes.tap

  // 辅助圆角六边胶囊路径（两端优雅微切角，高级音游标志性棱切轮廓）
  const rr = (x, y, w, h, r) => {
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.lineTo(x + w - r, y)
    ctx.quadraticCurveTo(x + w, y, x + w, y + r)
    ctx.lineTo(x + w, y + h - r)
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
    ctx.lineTo(x + r, y + h)
    ctx.quadraticCurveTo(x, y + h, x, y + h - r)
    ctx.lineTo(x, y + r)
    ctx.quadraticCurveTo(x, y, x + r, y)
    ctx.closePath()
  }

  // 1) 柔和环境外辉光（克制羽化，增强高速读谱识别）
  ctx.save()
  ctx.shadowColor = p.glow
  ctx.shadowBlur = 24
  rr(28, 44, 456, 104, 34)
  ctx.fillStyle = p.bot
  ctx.fill()
  ctx.restore()

  // 2) 主体深邃金属玻璃纵向渐变
  const bodyG = ctx.createLinearGradient(0, 42, 0, 150)
  bodyG.addColorStop(0.0, p.top)
  bodyG.addColorStop(0.24, p.mid)
  bodyG.addColorStop(0.76, p.bot)
  bodyG.addColorStop(1.0, '#070b14')
  rr(28, 44, 456, 104, 34)
  ctx.fillStyle = bodyG
  ctx.fill()

  // 3) 玻璃内层高光镜面切面（上 45% 柔和折光）
  ctx.save()
  rr(36, 50, 440, 44, 22)
  const glossG = ctx.createLinearGradient(0, 50, 0, 94)
  glossG.addColorStop(0, 'rgba(255,255,255,0.58)')
  glossG.addColorStop(1, 'rgba(255,255,255,0.02)')
  ctx.fillStyle = glossG
  ctx.fill()
  ctx.restore()

  // 4) 中央锐利晶亮核心光刃条（判定时刻的视觉中心标尺）
  ctx.save()
  ctx.shadowColor = p.core
  ctx.shadowBlur = 10
  rr(88, 86, 336, 20, 10)
  ctx.fillStyle = p.core
  ctx.fill()
  ctx.restore()

  // 5) 左右两端精工菱形端帽（强化现代音游机械精度感）
  for (const cx of [58, 454]) {
    ctx.save()
    ctx.translate(cx, 96)
    ctx.rotate(Math.PI / 4)
    ctx.fillStyle = p.side
    ctx.fillRect(-7, -7, 14, 14)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(-3.5, -3.5, 7, 7)
    ctx.restore()
  }

  // 6) 精密 2.5px 亮银外倒角细描边
  rr(30, 46, 452, 100, 32)
  ctx.lineWidth = 3.5
  ctx.strokeStyle = p.rim
  ctx.stroke()

  const tex = new T.CanvasTexture(c)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

// 精致悬浮双折上滑光箭贴图（取代粗硬三角形）
function makeFlickChevronTexture() {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 256
  const ctx = c.getContext('2d')
  ctx.clearRect(0, 0, 256, 256)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const drawChev = (cy, w, h, lw, col, blur) => {
    ctx.save()
    ctx.shadowColor = col
    ctx.shadowBlur = blur
    ctx.strokeStyle = col
    ctx.lineWidth = lw
    ctx.beginPath()
    ctx.moveTo(128 - w, cy + h)
    ctx.lineTo(128, cy)
    ctx.lineTo(128 + w, cy + h)
    ctx.stroke()
    ctx.restore()
  }

  // 下层柔和玫瑰金副箭
  drawChev(122, 66, 52, 18, 'rgba(251,113,133,0.92)', 18)
  drawChev(122, 66, 52, 6, '#fff1f2', 4)
  // 上层高亮白金主箭
  drawChev(64, 78, 60, 22, 'rgba(253,224,71,0.95)', 22)
  drawChev(64, 78, 60, 8, '#ffffff', 6)

  const tex = new T.CanvasTexture(c)
  tex.colorSpace = T.SRGBColorSpace
  return tex
}

function makeJudgeLineTexture() {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 64
  const ctx = c.getContext('2d')
  const g = ctx.createLinearGradient(0, 0, 512, 0)
  g.addColorStop(0.0, 'rgba(186,230,253,0)')
  g.addColorStop(0.08, 'rgba(224,242,254,0.88)')
  g.addColorStop(0.5, 'rgba(255,255,255,0.98)')
  g.addColorStop(0.92, 'rgba(224,242,254,0.88)')
  g.addColorStop(1.0, 'rgba(186,230,253,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 26, 512, 12)
  const haloG = ctx.createLinearGradient(0, 0, 0, 64)
  haloG.addColorStop(0.0, 'rgba(125,211,252,0)')
  haloG.addColorStop(0.5, 'rgba(125,211,252,0.42)')
  haloG.addColorStop(1.0, 'rgba(125,211,252,0)')
  ctx.globalCompositeOperation = 'destination-over'
  ctx.fillStyle = haloG
  ctx.fillRect(24, 0, 464, 64)
  const tex = new T.CanvasTexture(c)
  tex.colorSpace = T.SRGBColorSpace
  return tex
}

function makeBeamTexture() {
  const c = document.createElement('canvas')
  c.width = 64
  c.height = 256
  const ctx = c.getContext('2d')
  const g = ctx.createLinearGradient(0, 256, 0, 0)
  g.addColorStop(0.0, 'rgba(255,255,255,0.96)')
  g.addColorStop(0.24, 'rgba(255,255,255,0.52)')
  g.addColorStop(0.72, 'rgba(255,255,255,0.14)')
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 256)
  const tex = new T.CanvasTexture(c)
  tex.colorSpace = T.SRGBColorSpace
  return tex
}

function makeImpactFxTextures() {
  // 十字星芒爆闪
  const sc = document.createElement('canvas')
  sc.width = sc.height = 128
  const sctx = sc.getContext('2d')
  const cg = sctx.createRadialGradient(64, 64, 0, 64, 64, 58)
  cg.addColorStop(0, 'rgba(255,255,255,1)')
  cg.addColorStop(0.28, 'rgba(255,255,255,0.72)')
  cg.addColorStop(0.65, 'rgba(255,255,255,0.16)')
  cg.addColorStop(1, 'rgba(255,255,255,0)')
  sctx.fillStyle = cg
  sctx.fillRect(0, 0, 128, 128)
  sctx.fillStyle = 'rgba(255,255,255,0.95)'
  sctx.beginPath()
  sctx.moveTo(64, 4); sctx.lineTo(71, 57); sctx.lineTo(124, 64); sctx.lineTo(71, 71)
  sctx.lineTo(64, 124); sctx.lineTo(57, 71); sctx.lineTo(4, 64); sctx.lineTo(57, 57)
  sctx.closePath(); sctx.fill()
  const starTex = new T.CanvasTexture(sc)
  starTex.colorSpace = T.SRGBColorSpace

  // 扩散冲击环
  const wc = document.createElement('canvas')
  wc.width = wc.height = 128
  const wctx = wc.getContext('2d')
  const wg = wctx.createRadialGradient(64, 64, 34, 64, 64, 62)
  wg.addColorStop(0, 'rgba(255,255,255,0)')
  wg.addColorStop(0.55, 'rgba(255,255,255,0.88)')
  wg.addColorStop(0.76, 'rgba(255,255,255,0.95)')
  wg.addColorStop(1, 'rgba(255,255,255,0)')
  wctx.fillStyle = wg
  wctx.fillRect(0, 0, 128, 128)
  const waveTex = new T.CanvasTexture(wc)
  waveTex.colorSpace = T.SRGBColorSpace
  return { starTex, waveTex }
}

// 预分配复用临时变量（主循环绝对零 GC）
const _tmpObj = new T.Object3D()
const _tmpColor = new T.Color()
const _tmpColorB = new T.Color()
const _chordMap = new Map()
const _nearest = [null, null, null, null]

export function track() {
  const root = new T.Group(), floor = floorKit()
  scene.add(root); root.add(floor)

  const keyTex = KEYS.map((k, i) => makeKeycapTexture(k, KEY_HEX[i]))
  const judgeLetterTex = KEYS.map((k, i) => makeJudgeLetterTexture(k, KEY_HEX[i]))
  const beamTex = makeBeamTexture()

  const judgeZ = JUDGE_Z
  const { starTex, waveTex } = makeImpactFxTextures()
  const baseRings = [], pads = [], beamMats = [], guides = [], approachRings = [], approachMats = [], letterMeshes = [], letterMats = [], hitStars = [], hitWaves = []
  const stripGeo = new T.PlaneGeometry(0.92, 24)
  // Refined slim luminous judge rings so the protagonist standing on JUDGE_Z
  // remains clearly visible instead of being buried under thick opaque rings.
  const ringGeo = new T.RingGeometry(.422,.452,48).rotateX(-Math.PI/2)
  const stride = ringGeo.attributes.position.count
  const rings = mergeGeometries(LANE_X.map(x=>ringGeo.clone().translate(x,0,0)))
  const rgba = new T.BufferAttribute(new Float32Array(4*stride*4),4).setUsage(T.DynamicDrawUsage)
  rings.setAttribute('color',rgba)
  const ringMat = new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false,depthTest:true,blending:T.AdditiveBlending})
  mesh(root,rings,ringMat,0,.052,judgeZ).renderOrder=14
  const approachGeo = new T.RingGeometry(0.425, 0.468, 32)
  const beamGeo = new T.PlaneGeometry(0.86, 13.5)

  const judgeLineTex = makeJudgeLineTexture()
  const judgeBarMat = new T.MeshBasicMaterial({
    map: judgeLineTex,
    transparent: true,
    opacity: 0.82,
    depthTest: true,
    depthWrite: false,
    blending: T.AdditiveBlending
  })
  const judgeBar = mesh(root, new T.PlaneGeometry(4.42, 0.14), judgeBarMat, 0, 0.052, judgeZ)
  judgeBar.rotation.x = -Math.PI / 2
  judgeBar.renderOrder = 14
  const judgeHaloMat = new T.MeshBasicMaterial({
    color: 0x38bdf8, transparent: true, opacity: 0.22,
    depthTest: true, depthWrite: false, blending: T.AdditiveBlending
  })
  const judgeHalo = mesh(root, new T.PlaneGeometry(4.48, 0.12), judgeHaloMat, 0, 0.049, judgeZ)
  judgeHalo.rotation.x = -Math.PI / 2
  judgeHalo.renderOrder = 13

  for (let i = 0; i < 4; i++) {
    const x = LANE_X[i], col = LANE_COLORS[i]
    baseRings.push({color:new T.Color(col),opacity:.55})

    // 按下/命中/错轨高对比地面光板（一碰即亮，肉眼立刻感知按轨反馈）
    const padMat = new T.MeshBasicMaterial({
      map: beamTex,
      color: col,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: T.AdditiveBlending
    })
    const pad = mesh(root, new T.PlaneGeometry(0.98, 4.2), padMat, x, 0.046, judgeZ - 1.75)
    pad.rotation.x = -Math.PI / 2
    pad.renderOrder = 12
    pads.push(padMat)

    // 命中十字星芒爆闪与扩散冲击环
    const starMat = new T.MeshBasicMaterial({
      map: starTex,
      color: col,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
      blending: T.AdditiveBlending
    })
    const starMesh = mesh(root, new T.PlaneGeometry(1.18, 1.18), starMat, x, 0.072, judgeZ)
    starMesh.rotation.x = -Math.PI / 2
    starMesh.visible = false
    starMesh.renderOrder = 22
    hitStars.push(starMesh)

    const waveMat = new T.MeshBasicMaterial({
      map: waveTex,
      color: col,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
      blending: T.AdditiveBlending
    })
    const waveMesh = mesh(root, new T.PlaneGeometry(1.02, 1.02), waveMat, x, 0.066, judgeZ)
    waveMesh.rotation.x = -Math.PI / 2
    waveMesh.visible = false
    waveMesh.renderOrder = 21
    hitWaves.push(waveMesh)

    // 透明渐变按下轨道光柱
    const bMat = new T.MeshBasicMaterial({
      map: beamTex,
      color: col,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: T.AdditiveBlending,
      side: T.DoubleSide
    })
    const beam = mesh(root, beamGeo, bMat, x, 0.056, judgeZ - 6.75)
    beam.rotation.x = -Math.PI / 2
    bMat.depthTest = true
    bMat.forceSinglePass = true
    beam.renderOrder = 13
    beamMats.push(bMat)

    const guideMat = basic(col, 0)
    const guide = mesh(root, stripGeo, guideMat, x, 0.048, judgeZ - 12)
    guide.rotation.x = -Math.PI / 2
    guide.renderOrder = 2
    guides.push(guideMat)

    const aMat = basic(col, 0)
    aMat.depthTest = true
    aMat.depthWrite = false
    const ar = mesh(root, approachGeo, aMat, x, 0.068, judgeZ)
    ar.rotation.x = -Math.PI / 2
    ar.renderOrder = 15
    approachRings.push(ar)
    approachMats.push(aMat)

    // 字母直接融入判定圆圈正中央（取代底部独立大方框，按下/命中同步脉冲点亮！）
    const lMat = new T.MeshBasicMaterial({
      map: judgeLetterTex[i],
      transparent: true,
      opacity: 0.72,
      depthTest: false,
      depthWrite: false,
      blending: T.AdditiveBlending
    })
    const lMesh = mesh(root, new T.PlaneGeometry(0.68, 0.68), lMat, x, 0.058, judgeZ)
    lMesh.rotation.x = -Math.PI / 2
    lMesh.renderOrder = 15
    letterMeshes.push(lMesh)
    letterMats.push(lMat)
  }

  // ==================== 全批处理 InstancedMesh 精工玻璃音符层（零每帧 GC / 高级现代音游键帽） ====================
  const noteMat = (color, opacity = 1) => new T.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    fog: false,
    depthTest: false,
    depthWrite: false
  })
  const noteTexMat = (tex, opacity = 1, additive = false) => new T.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity,
    fog: false,
    depthTest: false,
    depthWrite: false,
    side: T.DoubleSide,
    blending: additive ? T.AdditiveBlending : T.NormalBlending
  })

  const tapTex = makeNoteTexture('tap')
  const chordTapTex = makeNoteTexture('chord')
  const flickTex = makeNoteTexture('flick')
  const holdCapTex = makeNoteTexture('hold')
  const flickChevTex = makeFlickChevronTexture()

  // 水平扁平贴合赛道的圆角精工键面（Plane 绕 X 轴放平，彻底消除粗糙大砖块厚重感！）
  const noteCardGeo = new T.PlaneGeometry(0.96, 0.36).rotateX(-Math.PI / 2)

  // 1) Tap 单点（冰川蓝晶透棱切键）+ 双押专属流金棱切键（一眼区分单点与双押！）
  const MAX_TAP = 128
  const tapBaseInst = new T.InstancedMesh(noteCardGeo, noteTexMat(tapTex, 0.98), MAX_TAP)
  const tapRidgeInst = new T.InstancedMesh(noteCardGeo, noteTexMat(chordTapTex, 0.99), MAX_TAP)
  tapBaseInst.frustumCulled = tapRidgeInst.frustumCulled = false
  tapBaseInst.renderOrder = 18
  tapRidgeInst.renderOrder = 19
  root.add(tapBaseInst, tapRidgeInst)

  // 2) Flick 重斩：樱红玻璃棱切底座 + 精致悬浮双折跃动金白上滑光箭
  const MAX_FLICK = 64
  const flickBaseInst = new T.InstancedMesh(noteCardGeo, noteTexMat(flickTex, 0.99), MAX_FLICK)
  const flickChevGeo = new T.PlaneGeometry(0.62, 0.62)
  flickChevGeo.translate(0, 0.28, 0)
  const flickArrowInst = new T.InstancedMesh(flickChevGeo, noteTexMat(flickChevTex, 0.98), MAX_FLICK)
  flickBaseInst.frustumCulled = flickArrowInst.frustumCulled = false
  flickBaseInst.renderOrder = 20
  flickArrowInst.renderOrder = 21
  root.add(flickBaseInst, flickArrowInst)

  // 3) Hold / Slide 长按与跨轨折线：丝绸玻璃半透光带 + 双道锐利发光侧边轨
  const MAX_SEG = 420
  const ribbonPos = new Float32Array(MAX_SEG * 6 * 3)
  const ribbonCol = new Float32Array(MAX_SEG * 6 * 3)
  const ribbonGeo = new T.BufferGeometry()
  const posAttr = new T.BufferAttribute(ribbonPos, 3)
  const colAttr = new T.BufferAttribute(ribbonCol, 3)
  posAttr.setUsage(T.DynamicDrawUsage)
  colAttr.setUsage(T.DynamicDrawUsage)
  ribbonGeo.setAttribute('position', posAttr)
  ribbonGeo.setAttribute('color', colAttr)
  ribbonGeo.setDrawRange(0, 0)
  const ribbonMat = new T.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.72,
    depthTest: false,
    depthWrite: false,
    fog: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide
  })
  const ribbonMesh = new T.Mesh(ribbonGeo, ribbonMat)
  ribbonMesh.frustumCulled = false
  ribbonMesh.renderOrder = 16
  root.add(ribbonMesh)

  // 折线起止精工玻璃胶囊帽 + 细腻电火花粒子
  const MAX_NODES = 96
  const slideNodeInst = new T.InstancedMesh(noteCardGeo, noteTexMat(holdCapTex, 0.98), MAX_NODES)
  slideNodeInst.frustumCulled = false
  slideNodeInst.renderOrder = 17
  root.add(slideNodeInst)

  const MAX_SPARKS = 96
  const slideSparkInst = new T.InstancedMesh(new T.BoxGeometry(0.036, 0.036, 0.28), noteMat(0xe0e7ff, 0.85), MAX_SPARKS)
  slideSparkInst.frustumCulled = false
  slideSparkInst.renderOrder = 23
  root.add(slideSparkInst)

  // 4) Chord 双押极细晶透水平连接丝线（告别僵硬大白棍）
  const MAX_CHORD = 64
  const chordInst = new T.InstancedMesh(new T.PlaneGeometry(1, 0.042).rotateX(-Math.PI / 2), noteMat(CHORD_WHITE, 0.72), MAX_CHORD)
  chordInst.frustumCulled = false
  chordInst.renderOrder = 17
  root.add(chordInst)

  // 5) 漂浮 D/F/J/K 键帽：固定 4 个 Sprite，仅在 simple 模式前 4 个 tutorial:true 音符显示！
  const tutSprites = KEYS.map((_, i) => {
    const sp = new T.Sprite(new T.SpriteMaterial({ map: keyTex[i], transparent: true, depthTest: false }))
    sp.visible = false
    sp.scale.set(0.76, 0.76, 1)
    sp.renderOrder = 24
    root.add(sp)
    return sp
  })

  // 角色脚底接触阴影
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  grad.addColorStop(0, '#030519f0'); grad.addColorStop(1, '#03051900')
  ctx.fillStyle = grad; ctx.fillRect(0, 0, 128, 128)
  const shadow = mesh(root, new T.PlaneGeometry(1.3, 1.5), new T.MeshBasicMaterial({ map: new T.CanvasTexture(canvas), transparent: true, depthWrite: false }), 0, 0, 0)
  shadow.rotation.x = -Math.PI / 2

  // 复用实例化受击碎片与 3D 弧光
  const shards = new T.InstancedMesh(new T.OctahedronGeometry(1), noteMat(0xffffff), 88)
  shards.frustumCulled = false
  shards.renderOrder = 15
  shards.material.blending=T.AdditiveBlending
  root.add(shards)

  function pushQuad(segIdx, x0, z0, x1, z1, halfW, y, c0, c1) {
    if (segIdx >= MAX_SEG) return segIdx
    const off = segIdx * 18
    // Triangle 1
    ribbonPos[off + 0] = x0 - halfW; ribbonPos[off + 1] = y; ribbonPos[off + 2] = z0
    ribbonPos[off + 3] = x0 + halfW; ribbonPos[off + 4] = y; ribbonPos[off + 5] = z0
    ribbonPos[off + 6] = x1 + halfW; ribbonPos[off + 7] = y; ribbonPos[off + 8] = z1
    // Triangle 2
    ribbonPos[off + 9] = x0 - halfW; ribbonPos[off + 10] = y; ribbonPos[off + 11] = z0
    ribbonPos[off + 12] = x1 + halfW; ribbonPos[off + 13] = y; ribbonPos[off + 14] = z1
    ribbonPos[off + 15] = x1 - halfW; ribbonPos[off + 16] = y; ribbonPos[off + 17] = z1

    ribbonCol[off + 0] = c0.r; ribbonCol[off + 1] = c0.g; ribbonCol[off + 2] = c0.b
    ribbonCol[off + 3] = c0.r; ribbonCol[off + 4] = c0.g; ribbonCol[off + 5] = c0.b
    ribbonCol[off + 6] = c1.r; ribbonCol[off + 7] = c1.g; ribbonCol[off + 8] = c1.b
    ribbonCol[off + 9] = c0.r; ribbonCol[off + 10] = c0.g; ribbonCol[off + 11] = c0.b
    ribbonCol[off + 12] = c1.r; ribbonCol[off + 13] = c1.g; ribbonCol[off + 14] = c1.b
    ribbonCol[off + 15] = c1.r; ribbonCol[off + 16] = c1.g; ribbonCol[off + 17] = c1.b
    return segIdx + 1
  }

  function laneXInterp(lf) {
    const cl = Math.max(0, Math.min(3, lf))
    return LANE_X[0] + (LANE_X[3] - LANE_X[0]) * (cl / 3)
  }

  // Below the targets, expanding towards the player only.
  // Tapered blade crescent, shared by all lanes. Keep its tips clear of falling notes.
  const arcGeo=new T.BufferGeometry(),verts=[],indices=[]
  for(let j=0;j<=24;j++){
    const u=j/24,x=2*u-1,y=1-x*x
    verts.push(x,y,0,x,y-.23*Math.sin(Math.PI*u),0)
    const k=j*2
    if(j)indices.push(k-2,k-1,k,k,k-1,k+1)
  }
  arcGeo.setAttribute('position',new T.Float32BufferAttribute(verts,3))
  arcGeo.setIndex(indices)
  const impacts=LANE_X.map(x=>{
    const arc=mesh(root,arcGeo,noteMat(0xffffff,.82),x,.085,judgeZ+.04)
    arc.rotation.x=.94
    arc.material.side=T.DoubleSide
    arc.material.forceSinglePass=true
    arc.renderOrder=15
    return arc
  })
  const draw = (events, b, power, active, combo = 0, laneFeedback = null, noteSpeed = 9.0, heldLanes = null, lastHit = null, beatSecVal = defaultBeatSec, view, {distance=100, curve='natural'}={}, fever=0,palette=[0x38bdf8,0xf43f5e],phase=0, trackAlpha=1) => {
    root.visible = active && trackAlpha > 0.01
    if (!root.visible) return
    // 一镜到底结算全息消散：整条赛道、护边、判定线与所有音符随运镜平滑轻沉淡出（零突兀闪烁）
    const fade = Math.max(0, Math.min(1, trackAlpha))
    root.position.y = (1 - fade) * -0.32
    const deckMesh = floor.children[floor.children.length - 1]
    if (deckMesh?.material?.uniforms?.uAlpha) deckMesh.material.uniforms.uAlpha.value = fade
    // 同步淡隐左右金属护边（避免结算中段护边单独悬浮）
    const railMesh = floor.children[0]
    if (railMesh) railMesh.visible = fade > 0.35
    judgeBarMat.opacity = 0.88 * fade
    tapBaseInst.material.opacity = 0.98 * fade
    tapRidgeInst.material.opacity = 0.99 * fade
    flickBaseInst.material.opacity = 0.99 * fade
    flickArrowInst.material.opacity = 0.98 * fade
    slideNodeInst.material.opacity = 0.98 * fade
    chordInst.material.opacity = 0.72 * fade
    ribbonMat.opacity = 0.72 * fade
    const Z_SPAWN = spawnDepth(view, distance, judgeZ)
    floor.position.z = (b % 1) * 4 + judgeZ
    shadow.position.set(ronin.position.x, 0.048, ronin.position.z)
    shadow.material.opacity = Math.max(0.14, 0.9 - ronin.position.y * 0.5) * fade

    // 重置状态（零对象分配）
    let peakHit = 0, peakKind = ''
    for (let i = 0; i < 4; i++) {
      _nearest[i] = null
      tutSprites[i].visible = false
      approachRings[i].visible = false
      approachMats[i].opacity = 0
      guides[i].opacity = 0
      const held = !!(heldLanes && heldLanes[i])
      // 保持每轨高雅原色识别度，高连击仅提亮微银高光，不再全涂土黄与双押撞色
      baseRings[i].color.setHex(LANE_COLORS[i]).lerp(_tmpColor.setHex(combo >= 20 ? 0xf8fafc : 0xe0f2fe), Math.max(power * 0.22 + (combo >= 20 ? 0.24 : 0), held ? 0.52 : 0))
      baseRings[i].opacity = (held ? 0.92 : 0.48 + 0.16 * power) * fade

      let beamOp = held ? 0.68 : 0
      let beamHex = LANE_COLORS[i]
      const fb=laneFeedback?.[i]
      const arc=impacts[i]
      const star=hitStars[i]
      const wave=hitWaves[i]
      arc.visible=false
      star.visible=false
      wave.visible=false
      pads[i].opacity=0
      if (fb) {
        if (fb.wrong > 0) {
          pads[i].color.setHex(0xff1a3c); pads[i].opacity = fb.wrong * 0.68
          beamHex = 0xff1a3c; beamOp = Math.max(beamOp, fb.wrong * 0.64)
        } else if (fb.hit > 0) {
          if (fb.hit > peakHit) { peakHit = fb.hit; peakKind = fb.kind || '' }
          const heavy=fb.kind==='chord', flick=fb.kind==='flick'
          const t=1-fb.hit
          beamHex=heavy?0xf5b961:flick?0xff5288:LANE_COLORS[i]
          if (heavy || flick || fb.perfect && fb.kind==='tap') {
            arc.visible=fb.hit>.12
            arc.rotation.set(flick ? .22 : .30,0,(i%2?1:-1)*(flick ? 1.04 : heavy ? .12 : .38))
            arc.position.y=.12+(flick ? .35*t : .05)
            arc.position.z=judgeZ+.30+.24*t
            arc.scale.set((.34+t*.46)*(heavy?1.26:1),.27+t*(flick ? .38 : .36),1)
            arc.material.color.setHex(beamHex).lerp(_tmpColor.setHex(0xffffff),fb.hit*.7)
            arc.material.opacity=fb.hit*(heavy||flick?.94:.66)
            beamOp=Math.max(beamOp,fb.hit*(heavy||flick?.96:.78))
          }
          // 命中瞬间十字星芒 + 扩散冲击环，显著增强打击确认感
          star.visible = fb.hit > 0.08
          if (star.visible) {
            const sc = (heavy || flick ? 1.25 : 0.96) * (0.65 + t * 0.95)
            star.scale.set(sc, sc, 1)
            star.rotation.z = t * 0.85
            star.material.color.setHex(beamHex).lerp(_tmpColor.setHex(0xffffff), fb.hit * 0.62)
            star.material.opacity = fb.hit * (heavy || flick ? 0.95 : 0.82) * fade
          }
          wave.visible = fb.hit > 0.06
          if (wave.visible) {
            const ws = (heavy || flick ? 1.15 : 0.92) * (0.72 + t * 1.18)
            wave.scale.set(ws, ws, 1)
            wave.material.color.setHex(beamHex).lerp(_tmpColor.setHex(0xffffff), fb.hit * 0.45)
            wave.material.opacity = fb.hit * 0.78 * fade
          }
          pads[i].color.setHex(beamHex).lerp(_tmpColor.setHex(0xffffff), fb.hit * 0.52)
          pads[i].opacity = Math.max(fb.hit * 0.54, held ? 0.36 : 0)
          beamOp = Math.max(beamOp, fb.hit * 0.82, held ? 0.68 : 0)
        } else if (fb.press > 0 || held) {
          pads[i].color.setHex(LANE_COLORS[i]).lerp(_tmpColor.setHex(0xffffff), 0.25)
          pads[i].opacity = Math.max(fb.press * 0.52, held ? 0.40 : 0)
          beamOp = Math.max(beamOp, fb.press * 0.84, held ? 0.68 : 0)
        } else {
          pads[i].opacity = 0
        }
      }
      beamMats[i].color.setHex(beamHex)
      beamMats[i].opacity = beamOp * 0.78 * fade
      beamMats[i].visible = beamOp>.001
      pads[i].opacity *= fade
      pads[i].visible = pads[i].opacity>.001
      guides[i].visible = false
      if(fb?.hit>0) {
        baseRings[i].color.lerp(_tmpColor.setHex(0xffffff),.75*fb.hit)
        baseRings[i].opacity=0.95
      }
      const {color,opacity} = baseRings[i]
      for(let v=i*stride;v<(i+1)*stride;v++) rgba.setXYZW(v,color.r,color.g,color.b,opacity)
      // Sync in-ring D/F/J/K letter glow & punch scale with press/hit state
      const pulseLift = Math.max(held ? 0.55 : 0, fb?.press || 0, fb?.hit || 0)
      letterMats[i].opacity = Math.min(1, 0.66 + 0.12 * power + 0.34 * pulseLift) * fade
      letterMeshes[i].scale.setScalar(1 + 0.14 * pulseLift)
    }
    rgba.needsUpdate=true
    // Crisp judge-line energy pulse on PERFECT / Chord / Flick hits
    judgeHaloMat.color.setHex(peakKind === 'flick' ? 0xf5b961 : peakKind === 'chord' ? 0xfb7185 : combo >= 20 ? 0xe0f2fe : 0x38bdf8)
    judgeHaloMat.opacity = Math.min(0.38, 0.06 + 0.08 * power + 0.23 * peakHit) * fade
    judgeHalo.scale.set(1, 1 + 0.65 * peakHit, 1)

    const approachSec = approachTimeMs(noteSpeed) / 1000
    const bSec = beatSecVal > 0 ? beatSecVal : defaultBeatSec
    const maxLookBeats = approachSec / bSec
    _chordMap.clear()

    let tapCount = 0, chordTapCount = 0, flickCount = 0, segCount = 0, nodeCount = 0, sparkCount = 0, chordCount = 0

    for (let idx = 0; idx < events.length; idx++) {
      const n = events[idx]
      if (n.done) continue
      const d = n.at - b
      const endD = (n.at + (n.duration || 0)) - b
      if (endD * bSec < -0.22 || d > maxLookBeats) continue

      if (d >= -0.35 && (!_nearest[n.lane] || n.at < _nearest[n.lane].at)) {
        _nearest[n.lane] = n
      }

      // 1) Hold / Slide：电光紫 → 霓虹粉渐层折线光束（按匀速投影 6 微段平滑贴合！）
      if ((n.type === 'hold' || n.type === 'slide') && n.duration > 0) {
        const nodes = (n.nodes && n.nodes.length >= 2)
          ? n.nodes
          : [{ at: n.at, lane: n.lane }, { at: n.at + n.duration, lane: n.lane }]

        const headAt = n.holding ? Math.max(n.at, b) : n.at
        const totalSpan = Math.max(0.01, n.duration)
        const maxAt = b + maxLookBeats

        for (let k = 0; k < nodes.length - 1; k++) {
          const a = nodes[k], c = nodes[k + 1]
          if (c.at <= headAt || a.at >= maxAt) continue
          const tStart = Math.max(a.at, headAt)
          const tEnd = Math.min(c.at, maxAt)
          if (tEnd <= tStart + 0.005) continue
          const subSteps = 6
          for (let s = 0; s < subSteps; s++) {
            const t0 = tStart + ((tEnd - tStart) * s) / subSteps
            const t1 = tStart + ((tEnd - tStart) * (s + 1)) / subSteps
            const f0 = (t0 - n.at) / totalSpan
            const f1 = (t1 - n.at) / totalSpan
            const x0 = laneXInterp(slideLaneAt(n, t0))
            const x1 = laneXInterp(slideLaneAt(n, t1))
            const z0 = noteZ((t0 - b) * bSec, approachSec, view, x0, .088, Z_SPAWN, judgeZ, curve)
            const z1 = noteZ((t1 - b) * bSec, approachSec, view, x1, .088, Z_SPAWN, judgeZ, curve)
            if (n.holdBroken) {
              _tmpColor.copy(SLIDE_BROKEN); _tmpColorB.copy(SLIDE_BROKEN)
            } else {
              _tmpColor.copy(SLIDE_PURPLE).lerp(SLIDE_PINK, f0)
              _tmpColorB.copy(SLIDE_PURPLE).lerp(SLIDE_PINK, f1)
            }
            // 半透玻璃主光带 + 左右双道锐利细边轨（取代生硬实心紫粉块）
            segCount = pushQuad(segCount, x0, z0, x1, z1, 0.29, 0.084, _tmpColor, _tmpColorB)
            const edgeCol0 = n.holdBroken ? SLIDE_BROKEN : _tmpColor.setHex(0xe0e7ff)
            const edgeCol1 = n.holdBroken ? SLIDE_BROKEN : _tmpColorB.setHex(0xfce7f3)
            segCount = pushQuad(segCount, x0 - 0.275, z0, x1 - 0.275, z1, 0.022, 0.096, edgeCol0, edgeCol1)
            segCount = pushQuad(segCount, x0 + 0.275, z0, x1 + 0.275, z1, 0.022, 0.096, edgeCol0, edgeCol1)
          }
        }

        for (let k = 0; k < nodes.length; k++) {
          const nd = nodes[k]
          const ndRemSec = (nd.at - b) * bSec
          if (k === 0 && n.holding) {
            if (nodeCount < MAX_NODES) {
              const hx = laneXInterp(slideLaneAt(n, b))
              _tmpObj.position.set(hx, 0.11, judgeZ)
              _tmpObj.rotation.set(0, 0, 0)
              _tmpObj.scale.set(1.16, 1.15, 1.15)
              _tmpObj.updateMatrix()
              slideNodeInst.setMatrixAt(nodeCount, _tmpObj.matrix)
              slideNodeInst.setColorAt(nodeCount, _tmpColor.setHex(0xfff0ff))
              nodeCount++
            }
            for (let s = 0; s < 3 && sparkCount < MAX_SPARKS; s++) {
              const phase = (b * 6 + s * 0.37) % 1
              const sx = laneXInterp(slideLaneAt(n, b)) + Math.sin(b * 24 + s * 2.1) * 0.28
              _tmpObj.position.set(sx, 0.18 + phase * 0.48, judgeZ + 0.12 + phase * 0.65)
              _tmpObj.rotation.set(0, (s - 1) * 0.18, 0)
              _tmpObj.scale.set(1, 1, 0.6 + phase * 1.1)
              _tmpObj.updateMatrix()
              slideSparkInst.setMatrixAt(sparkCount++, _tmpObj.matrix)
            }
            continue
          }
          if (ndRemSec < -0.18 || ndRemSec > approachSec || nodeCount >= MAX_NODES) continue
          _tmpObj.position.set(LANE_X[nd.lane], 0.105, noteZ(ndRemSec, approachSec, view, LANE_X[nd.lane], .105, Z_SPAWN, judgeZ, curve))
          _tmpObj.rotation.set(0, 0, 0)
          _tmpObj.scale.set(k === 0 || k === nodes.length - 1 ? 1.0 : 0.72, 1, k === 0 || k === nodes.length - 1 ? 1.0 : 0.72)
          _tmpObj.updateMatrix()
          slideNodeInst.setMatrixAt(nodeCount, _tmpObj.matrix)
          const f = (nd.at - n.at) / totalSpan
          slideNodeInst.setColorAt(nodeCount, _tmpColor.copy(SLIDE_PURPLE).lerp(SLIDE_PINK, f))
          nodeCount++
        }
        if (!n.holding && n.chordCount >= 2 && n.chordId && d * bSec >= -0.18) {
          let arr = _chordMap.get(n.chordId)
          if (!arr) { arr = [n.at, LANE_X[n.lane], LANE_X[n.lane]]; _chordMap.set(n.chordId, arr) }
          else { arr[1] = Math.min(arr[1], LANE_X[n.lane]); arr[2] = Math.max(arr[2], LANE_X[n.lane]) }
        }
        continue
      }

      const remSec = d * bSec
      const zPos = noteZ(remSec, approachSec, view, LANE_X[n.lane], n.type === 'flick' ? .115 : .105, Z_SPAWN, judgeZ, curve)
      const xPos = LANE_X[n.lane]
      // 随深度温和缩放胶囊厚度，远近清晰均匀
      const depthScale = Math.min(2.15, 1 + 1.15 * Math.max(0, remSec / approachSec))

      // 2) Flick 重斩：樱红棱切底座 + 悬浮双折金白上滑光箭
      if (n.type === 'flick') {
        if (flickCount < MAX_FLICK) {
          _tmpObj.position.set(xPos, 0.112, zPos)
          _tmpObj.rotation.set(0, 0, 0)
          _tmpObj.scale.set(1.03, 1, Math.min(1.65, 0.95 + 0.65 * Math.max(0, remSec / approachSec)))
          _tmpObj.updateMatrix()
          flickBaseInst.setMatrixAt(flickCount, _tmpObj.matrix)

          const hoverBob = 0.045 * Math.sin(b * 9 + xPos)
          _tmpObj.position.set(xPos, 0.145 + hoverBob, zPos)
          _tmpObj.rotation.set(-Math.atan2(view[6], view[10]), 0, 0)
          _tmpObj.scale.set(1, 1 + 0.28 * (depthScale - 1), 1)
          _tmpObj.updateMatrix()
          flickArrowInst.setMatrixAt(flickCount, _tmpObj.matrix)
          flickCount++
        }
      } else {
        // 3) Tap 单点（冰川蓝晶透键） / 双押 Tap（流金晶透键，单双押一眼分辨！）
        const isChordTap = n.chordCount >= 2
        const sc = n.tutorial ? 1.12 : 1.0
        const zStretch = Math.min(1.62, 0.96 + 0.62 * Math.max(0, remSec / approachSec))
        _tmpObj.position.set(xPos, isChordTap ? 0.110 : 0.104, zPos)
        _tmpObj.rotation.set(0, 0, 0)
        _tmpObj.scale.set(sc, 1, sc * zStretch)
        _tmpObj.updateMatrix()
        if (isChordTap) {
          if (chordTapCount < MAX_TAP) tapRidgeInst.setMatrixAt(chordTapCount++, _tmpObj.matrix)
        } else {
          if (tapCount < MAX_TAP) tapBaseInst.setMatrixAt(tapCount++, _tmpObj.matrix)
        }
        if (n.tutorial && n.lane >= 0 && n.lane < 4) {
          const sp = tutSprites[n.lane]
          sp.visible = true
          sp.position.set(xPos, 0.88 + 0.08 * Math.sin(b * 6), zPos)
        }
      }

      if (n.chordCount >= 2 && n.chordId && remSec >= -0.18) {
        let arr = _chordMap.get(n.chordId)
        if (!arr) { arr = [n.at, xPos, xPos]; _chordMap.set(n.chordId, arr) }
        else { arr[1] = Math.min(arr[1], xPos); arr[2] = Math.max(arr[2], xPos) }
      }
    }

    tapBaseInst.count = tapCount
    tapRidgeInst.count = chordTapCount
    tapBaseInst.instanceMatrix.needsUpdate = tapCount > 0
    tapRidgeInst.instanceMatrix.needsUpdate = chordTapCount > 0

    flickBaseInst.count = flickArrowInst.count = flickCount
    flickBaseInst.instanceMatrix.needsUpdate = flickArrowInst.instanceMatrix.needsUpdate = flickCount > 0

    ribbonGeo.setDrawRange(0, segCount * 6)
    if (segCount > 0) { posAttr.needsUpdate = true; colAttr.needsUpdate = true }

    slideNodeInst.count = nodeCount
    if (nodeCount > 0) {
      slideNodeInst.instanceMatrix.needsUpdate = true
      if (slideNodeInst.instanceColor) slideNodeInst.instanceColor.needsUpdate = true
    }

    slideSparkInst.count = sparkCount
    if (sparkCount > 0) slideSparkInst.instanceMatrix.needsUpdate = true

    for (const arr of _chordMap.values()) {
      if (arr[2] - arr[1] < 0.2 || chordCount >= MAX_CHORD) continue
      const zPos = noteZ((arr[0] - b) * bSec, approachSec, view, (arr[1]+arr[2])*.5, .125, Z_SPAWN, judgeZ, curve)
      _tmpObj.position.set((arr[1] + arr[2]) * 0.5, 0.125, zPos)
      _tmpObj.rotation.set(0, 0, 0)
      _tmpObj.scale.set(arr[2] - arr[1], 1, 1)
      _tmpObj.updateMatrix()
      chordInst.setMatrixAt(chordCount++, _tmpObj.matrix)
    }
    chordInst.count = chordCount
    if (chordCount > 0) chordInst.instanceMatrix.needsUpdate = true

    for (let i = 0; i < 4; i++) {
      const n = _nearest[i]
      if (!n || n.holding) continue
      const remSec = (n.at - b) * bSec
      const ringWin = n.tutorial ? approachSec : Math.min(approachSec, 0.32)
      if (remSec > ringWin || remSec < -0.15) continue
      const p = Math.max(0, Math.min(1, 1 - remSec / ringWin))
      approachRings[i].visible = true
      approachRings[i].scale.setScalar(Math.max(0.76, 1.35 - .4 * p))
      approachMats[i].color.setHex(n.type === 'flick' ? FLICK_AMBER : n.type === 'slide' ? 0xec4899 : n.chordCount >= 2 ? 0xf5b961 : TAP_CYAN)
      approachMats[i].opacity = Math.min(0.52, 0.04 + 0.46 * p)
      if (n.tutorial) {
        guides[i].visible=true
        guides[i].color.setHex(LANE_COLORS[i])
        guides[i].opacity = 0.18 + 0.12 * Math.sin(b * 7)
      }
    }

    // Independent lane bursts survive double hits. Keep every chip on
    // the player side of the line and batch all lanes in one draw.
    let count=0
    for (let l=0;l<4;l++) {
      const hit=laneFeedback?.[l]?.hit || 0
      if (hit<=.03 || fade < 0.2) continue
      const age=1-hit
      const {kind,perfect}=laneFeedback[l]
      const fill=kind==='chord'?1.36:kind==='flick'?1.22:1
      const tint=kind==='chord'?0xf5b961:kind==='flick'?0xfb7185:LANE_COLORS[l]
      const chips=kind==='hold'?2:perfect?11:6
      for (let j=0;j<chips;j++) {
        const dir=j%2===0?1:-1
        const size=(.013+.025*hit)*fill*(1+.25*fever+.08*Math.min(1,combo/80))
        _tmpObj.position.set(LANE_X[l]+dir*fill*(.19+age*(.29+.081*(j%5))),
          .16+(kind==='flick'?.65:.42)*Math.sin(age*Math.PI)*(.45+.18*(j%4)),judgeZ+.08+age*(.48+.14*(j%3)))
        _tmpObj.rotation.set(age*3,j,dir*(.3+j*.2))
        _tmpObj.scale.set(size*.35,size*hit*(2.45+1.1*fever),size*.36)
        _tmpObj.updateMatrix()
        shards.setMatrixAt(count,_tmpObj.matrix)
        shards.setColorAt(count++,_tmpColor.setHex(j%3?tint:0xf8fafc))
      }
    }
    shards.count=count
    shards.visible=count>0
    if(count) {
      shards.instanceMatrix.needsUpdate=true
      shards.instanceColor.needsUpdate=true
    }
  }
  return draw
}
