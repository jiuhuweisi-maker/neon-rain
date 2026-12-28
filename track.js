import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { noteZ, spawnDepth } from './approach.js'
import * as T from 'three'
import { scene, ronin, blade, grip } from './world.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { floorKit, LANE_X, LANE_COLORS } from './line-kit.js'
import { slideLaneAt, approachTimeMs, beat as defaultBeatSec } from './score.js'

export const KEYS = ['D', 'F', 'J', 'K']
export const JUDGE_Z = 1.5
export { LANE_X, LANE_COLORS }
export const xOf = l => LANE_X[Math.max(0, Math.min(3, Math.round(l)))] ?? 0
export const height = () => 0

const KEY_HEX = ['#38f2ff', '#9b5cff', '#ffae34', '#ff2456']
const TAP_CYAN = 0x38f2ff
const TAP_WHITE = 0xebffff
const SLIDE_PURPLE = new T.Color(0x9b5cff)
const SLIDE_PINK = new T.Color(0xff3ba7)
const SLIDE_BROKEN = new T.Color(0x3a3f56)
const FLICK_CRIMSON = 0xff2456
const FLICK_AMBER = 0xffb338
const CHORD_WHITE = 0xf4ffff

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

function makeBeamTexture() {
  const c = document.createElement('canvas')
  c.width = 64
  c.height = 256
  const ctx = c.getContext('2d')
  const g = ctx.createLinearGradient(0, 256, 0, 0)
  g.addColorStop(0.0, 'rgba(255,255,255,0.88)')
  g.addColorStop(0.26, 'rgba(255,255,255,0.36)')
  g.addColorStop(0.75, 'rgba(255,255,255,0.08)')
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 256)
  const tex = new T.CanvasTexture(c)
  tex.colorSpace = T.SRGBColorSpace
  return tex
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
  const beamTex = makeBeamTexture()

  const judgeZ = JUDGE_Z
  const baseRings = [], pads = [], beamMats = [], guides = [], approachRings = [], approachMats = []
  const stripGeo = new T.PlaneGeometry(0.92, 24)
  // One draw for the four fixed rings, with independent RGBA per lane.
  const ringGeo = new T.RingGeometry(.38,.49,32).rotateX(-Math.PI/2)
  const stride = ringGeo.attributes.position.count
  const rings = mergeGeometries(LANE_X.map(x=>ringGeo.clone().translate(x,0,0)))
  const rgba = new T.BufferAttribute(new Float32Array(4*stride*4),4).setUsage(T.DynamicDrawUsage)
  rings.setAttribute('color',rgba)
  const ringMat = new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false,depthTest:false})
  mesh(root,rings,ringMat,0,.052,judgeZ).renderOrder=14
  const approachGeo = new T.RingGeometry(0.40, 0.49, 32)
  const beamGeo = new T.PlaneGeometry(0.86, 13.5)

  const judgeBarMat = basic(0xf6ffff, 0.86)
  judgeBarMat.depthTest = false
  judgeBarMat.depthWrite = false
  mesh(root, new T.BoxGeometry(4.36, 0.026, 0.056), judgeBarMat, 0, 0.052, judgeZ).renderOrder = 14
  const judgeHaloMat = new T.MeshBasicMaterial({
    color: 0x38f2ff, transparent: true, opacity: 0.30,
    depthTest: false, depthWrite: false, blending: T.AdditiveBlending
  })
  const judgeHalo = mesh(root, new T.PlaneGeometry(4.48, 0.28), judgeHaloMat, 0, 0.049, judgeZ)
  judgeHalo.rotation.x = -Math.PI / 2
  judgeHalo.renderOrder = 13

  for (let i = 0; i < 4; i++) {
    const x = LANE_X[i], col = LANE_COLORS[i]
    baseRings.push({color:new T.Color(col),opacity:1})

    // 判定环圆心极简半透明键位水印（消除与底部 DOM 键槽的字母重影）
    const capMat = new T.MeshBasicMaterial({ map: keyTex[i], transparent: true, depthWrite: false, depthTest: false, opacity: 0.42 })
    const floorCap = mesh(root, new T.PlaneGeometry(0.38, 0.38), capMat, x, 0.054, judgeZ)
    floorCap.rotation.x = -Math.PI / 2
    floorCap.renderOrder = 13

    // 按下/命中/错轨地面光板
    const padMat = basic(col, 0)
    const pad = mesh(root, new T.PlaneGeometry(0.94, 3.6), padMat, x, 0.044, judgeZ - 1.55)
    pad.rotation.x = -Math.PI / 2
    pad.renderOrder = 2
    pads.push(padMat)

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
    beam.renderOrder = 13
    beamMats.push(bMat)

    const guideMat = basic(col, 0)
    const guide = mesh(root, stripGeo, guideMat, x, 0.048, judgeZ - 12)
    guide.rotation.x = -Math.PI / 2
    guide.renderOrder = 2
    guides.push(guideMat)

    const aMat = basic(col, 0)
    aMat.depthTest = false
    aMat.depthWrite = false
    const ar = mesh(root, approachGeo, aMat, x, 0.068, judgeZ)
    ar.rotation.x = -Math.PI / 2
    ar.renderOrder = 15
    approachRings.push(ar)
    approachMats.push(aMat)
  }

  // ==================== 全批处理 InstancedMesh 音符层（零每帧 GC / 透明队列按 renderOrder 严格置顶于底板与角色之上防遮挡） ====================
  const noteMat = (color, opacity = 1) => new T.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    fog: false,
    depthTest: false,
    depthWrite: false
  })

  // 1) Tap 单点：加宽加厚冷青光刃胶囊 + 亮白刀脊（手机横竖屏皆清晰醒目）
  const MAX_TAP = 128
  const tapBaseInst = new T.InstancedMesh(new T.BoxGeometry(0.84, 0.095, 0.28), noteMat(TAP_CYAN), MAX_TAP)
  const tapRidgeInst = new T.InstancedMesh(new T.BoxGeometry(0.70, 0.052, 0.11), noteMat(TAP_WHITE), MAX_TAP)
  tapBaseInst.frustumCulled = tapRidgeInst.frustumCulled = false
  tapBaseInst.renderOrder = 18
  tapRidgeInst.renderOrder = 19
  root.add(tapBaseInst, tapRidgeInst)

  // 2) Flick 重斩：绯红底座 + 加大高亮金箭头
  const MAX_FLICK = 64
  const flickBaseInst = new T.InstancedMesh(new T.BoxGeometry(0.88, 0.105, 0.32), noteMat(FLICK_CRIMSON), MAX_FLICK)
  const arrow = new T.Shape()
  arrow.moveTo(-.12,0)
  for (const [x,y] of [[.12,0],[.12,.25],[.34,.25],[0,.58],[-.34,.25],[-.12,.25]]) arrow.lineTo(x,y)
  arrow.closePath()
  const flickArrowInst = new T.InstancedMesh(new T.ShapeGeometry(arrow), noteMat(0xffe46e), MAX_FLICK)
  flickBaseInst.frustumCulled = flickArrowInst.frustumCulled = false
  flickBaseInst.renderOrder = 20
  flickArrowInst.renderOrder = 21
  root.add(flickBaseInst, flickArrowInst)

  // 3) Hold / Slide 长按与跨轨折线：预分配动态 BufferGeometry 折线光束（电光紫→霓虹粉渐层，零 GC！）
  const MAX_SEG = 260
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
    opacity: 0.84,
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

  // 折线节点/起止发光胶囊帽 + 雨丝电火花粒子
  const MAX_NODES = 96
  const slideNodeInst = new T.InstancedMesh(new T.BoxGeometry(0.76, 0.095, 0.26), noteMat(0xffffff), MAX_NODES)
  slideNodeInst.frustumCulled = false
  slideNodeInst.renderOrder = 17
  root.add(slideNodeInst)

  const MAX_SPARKS = 96
  const slideSparkInst = new T.InstancedMesh(new T.BoxGeometry(0.055, 0.055, 0.36), noteMat(0xffd0f2), MAX_SPARKS)
  slideSparkInst.frustumCulled = false
  slideSparkInst.renderOrder = 23
  root.add(slideSparkInst)

  // 4) Chord 双押水平亮白连接线
  const MAX_CHORD = 64
  const chordInst = new T.InstancedMesh(new T.BoxGeometry(1, 0.044, 0.105), noteMat(CHORD_WHITE, 0.96), MAX_CHORD)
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
  shards.renderOrder = 23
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
  const arcGeo=new T.RingGeometry(.88,1,32,1,0,Math.PI)
  const impacts=LANE_X.map(x=>{
    const arc=mesh(root,arcGeo,noteMat(0xffffff,.82),x,.085,judgeZ+.04)
    arc.rotation.x=Math.PI/2
    arc.material.side=T.DoubleSide
    arc.material.forceSinglePass=true
    arc.renderOrder=22
    return arc
  })
  const draw = (events, b, power, active, combo = 0, laneFeedback = null, noteSpeed = 9.0, heldLanes = null, lastHit = null, beatSecVal = defaultBeatSec, view, {distance=100, curve}={}, fever=0,palette=[0x15edff,0xff226b],phase=0) => {
    root.visible = active
    if (!active) return
    const Z_SPAWN = spawnDepth(view, distance, judgeZ)
    floor.position.z = (b % 1) * 4 + judgeZ
    shadow.position.set(ronin.position.x, 0.048, ronin.position.z)
    shadow.material.opacity = Math.max(0.14, 0.9 - ronin.position.y * 0.5)

    // 重置状态（零对象分配）
    for (let i = 0; i < 4; i++) {
      _nearest[i] = null
      tutSprites[i].visible = false
      approachRings[i].visible = false
      approachMats[i].opacity = 0
      guides[i].opacity = 0
      const held = !!(heldLanes && heldLanes[i])
      baseRings[i].color.setHex(combo >= 20 ? 0xffde6a : LANE_COLORS[i]).lerp(_tmpColor.setHex(0xffffff), Math.max(power * 0.3, held ? 0.5 : 0))
      baseRings[i].opacity = held ? 1 : 0.7 + 0.22 * power

      let beamOp = held ? 0.52 : 0
      let beamHex = LANE_COLORS[i]
      const fb=laneFeedback?.[i]
      const arc=impacts[i]
      arc.visible=false
      pads[i].opacity=0
      if (fb) {
        if (fb.wrong > 0) {
          pads[i].color.setHex(0xff1a3c); pads[i].opacity = fb.wrong * 0.62
          beamHex = 0xff1a3c; beamOp = Math.max(beamOp, fb.wrong * 0.48)
        } else if (fb.hit > 0) {
          const heavy=fb.kind==='chord', flick=fb.kind==='flick'
          if (heavy || flick || fb.perfect && fb.kind==='tap') {
            const t=1-fb.hit
            beamHex=heavy?0xff529d:flick?0xffbb43:LANE_COLORS[i]
            arc.visible=fb.hit>.12
            arc.scale.set((.24+t*.6)*(heavy?1.44:1),.12+t*(flick?1.05:.58),1)
            arc.material.color.setHex(beamHex).lerp(_tmpColor.setHex(0xffffff),fb.hit*.7)
            arc.material.opacity=fb.hit*(heavy||flick?.94:.6)
            beamOp=Math.max(beamOp,fb.hit*(heavy||flick?.9:.7))
          }
          pads[i].color.setHex(beamHex).lerp(_tmpColor.setHex(0xffffff), fb.hit * 0.55)
          pads[i].opacity = fb.hit * 0.36
          beamOp = Math.max(beamOp, fb.hit * 0.68)
        } else if (fb.press > 0 || held) {
          pads[i].color.setHex(LANE_COLORS[i]); pads[i].opacity = Math.max(fb.press * 0.18, held ? 0.16 : 0)
          beamOp = Math.max(beamOp, fb.press * 0.72, held ? 0.64 : 0)
        } else {
          pads[i].opacity = 0
        }
      }
      beamMats[i].color.setHex(beamHex)
      beamMats[i].opacity = beamOp * 0.78
      beamMats[i].visible = beamOp>.001
      pads[i].visible = pads[i].opacity>.001
      guides[i].visible = false
      if(fb?.hit>0) {
        baseRings[i].color.lerp(_tmpColor.setHex(0xffffff),.72*fb.hit)
        baseRings[i].opacity=1
      }
      const {color,opacity} = baseRings[i]
      for(let v=i*stride;v<(i+1)*stride;v++) rgba.setXYZW(v,color.r,color.g,color.b,opacity)
    }
    rgba.needsUpdate=true

    const approachSec = approachTimeMs(noteSpeed) / 1000
    const bSec = beatSecVal > 0 ? beatSecVal : defaultBeatSec
    const maxLookBeats = approachSec / bSec
    _chordMap.clear()

    let tapCount = 0, flickCount = 0, segCount = 0, nodeCount = 0, sparkCount = 0, chordCount = 0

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
            segCount = pushQuad(segCount, x0, z0, x1, z1, 0.33, 0.088, _tmpColor, _tmpColorB)
            segCount = pushQuad(segCount, x0, z0, x1, z1, 0.082, 0.102, _tmpColor.setHex(0xffe8ff), _tmpColorB.setHex(0xffe8ff))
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

      // 2) Flick 重斩：上箭头与底座共用判定时刻
      if (n.type === 'flick') {
        if (flickCount < MAX_FLICK) {
          _tmpObj.position.set(xPos, 0.115, zPos)
          _tmpObj.rotation.set(0, 0, 0)
          _tmpObj.scale.set(1, depthScale, depthScale)
          _tmpObj.updateMatrix()
          flickBaseInst.setMatrixAt(flickCount, _tmpObj.matrix)

          _tmpObj.position.set(xPos, .115+.047*depthScale, zPos)
          _tmpObj.rotation.set(-Math.atan2(view[6], view[10]), 0, 0)
          _tmpObj.scale.set(1, 1+.46*(depthScale-1), 1)
          _tmpObj.updateMatrix()
          flickArrowInst.setMatrixAt(flickCount, _tmpObj.matrix)
          flickCount++
        }
      } else {
        // 3) Tap 单点：冷青色光刃胶囊 + 亮白刀脊
        if (tapCount < MAX_TAP) {
          const sc = n.tutorial ? 1.15 : 1.0
          _tmpObj.position.set(xPos, 0.105, zPos)
          _tmpObj.rotation.set(0, 0, 0)
          _tmpObj.scale.set(sc, sc * depthScale, sc * depthScale)
          _tmpObj.updateMatrix()
          tapBaseInst.setMatrixAt(tapCount, _tmpObj.matrix)

          _tmpObj.position.set(xPos, 0.105+.056*depthScale, zPos + 0.01)
          _tmpObj.rotation.set(0, 0, 0)
          _tmpObj.scale.set(sc, sc * depthScale, sc * depthScale)
          _tmpObj.updateMatrix()
          tapRidgeInst.setMatrixAt(tapCount, _tmpObj.matrix)
          tapCount++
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

    tapBaseInst.count = tapRidgeInst.count = tapCount
    tapBaseInst.instanceMatrix.needsUpdate = tapRidgeInst.instanceMatrix.needsUpdate = tapCount > 0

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
      const ringWin = n.tutorial ? approachSec : Math.min(approachSec, 0.52)
      if (remSec > ringWin || remSec < -0.15) continue
      const p = Math.max(0, Math.min(1, 1 - remSec / ringWin))
      approachRings[i].visible = true
      approachRings[i].scale.setScalar(Math.max(0.76, 2.1 - 1.15 * p))
      approachMats[i].color.setHex(n.type === 'flick' ? FLICK_AMBER : n.type === 'slide' ? 0xff3ba7 : TAP_CYAN)
      approachMats[i].opacity = Math.min(0.82, 0.20 + 0.60 * p)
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
      if (hit<=.03) continue
      const age=1-hit
      const {kind,perfect}=laneFeedback[l]
      const fill=kind==='chord'?1.48:kind==='flick'?1.26:1
      const tint=kind==='chord'?0xff54ac:kind==='flick'?0xffaf32:LANE_COLORS[l]
      const chips=kind==='hold'?2:perfect?13:7
      for (let j=0;j<chips;j++) {
        const dir=j%2===0?1:-1
        const size=(.014+.029*hit)*fill*(1+.34*fever+.1*Math.min(1,combo/80))
        _tmpObj.position.set(LANE_X[l]+dir*fill*(.09+age*(.23+.084*(j%5))),
          .08+(kind==='flick'?.56:.32)*Math.sin(age*Math.PI)*(.45+.18*(j%4)),judgeZ+.08+age*(.52+.16*(j%3)))
        _tmpObj.rotation.set(age*3,j,dir*(.3+j*.2))
        _tmpObj.scale.set(size*.55,size*hit*(2.45+1.35*fever),size*.7)
        _tmpObj.updateMatrix()
        shards.setMatrixAt(count,_tmpObj.matrix)
        shards.setColorAt(count++,_tmpColor.setHex(j%3?tint:0xfff7cf))
      }
    }
    // Keep the 52 hit chips and 32 side lights in the same instanced batch.
    // The light crests advance four metres per beat. Each hand kicks its own bank.
    if (fever>.015) {
      for(let bank=0;bank<2;bank++){
        const sign=bank ? 1 : -1
        const hit=Math.max(laneFeedback?.[bank*2]?.hit||0,laneFeedback?.[bank*2+1]?.hit||0)
        for(let j=0;j<16;j++){
          const z=judgeZ-1.6*j+1.6*((b*2.5)%1)
          const wave=Math.max(0,Math.cos((z-judgeZ-4*b)*Math.PI/4))**4
          const fade=Math.max(0,Math.min(1,(z-(judgeZ-24))/4,(judgeZ+1.6-z)/1.6))
          const lift=fever*fade*(.18+.65*wave+.38*power+hit*(.92+.5*wave))
          // Lean outwards from the guardrail. No lights on the play surface.
          const height=.8*lift
          _tmpObj.position.set(sign*(2.29+.15*height),.2+.5*height,z)
          _tmpObj.rotation.set(-.46,0,-sign*.28)
          _tmpObj.scale.set(.022+.035*lift,.59*height,.078+.045*lift)
          _tmpObj.updateMatrix()
          shards.setMatrixAt(count,_tmpObj.matrix)
          _tmpColor.setHex(palette[bank]).lerp(_tmpColorB.setHex(palette[1-bank]),.25+.24*Math.sin(phase+j*.4))
          _tmpColor.lerp(_tmpColorB.setHex(0xffcd64),hit*wave*.8).multiplyScalar(.4+lift)
          shards.setColorAt(count++,_tmpColor)
        }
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

export async function slot(id) {
  const { scene: model, animations } = await new GLTFLoader().loadAsync('/characters/' + id + '.glb')
  const bounds = new T.Box3().setFromObject(model, true)
  const factor = 2.1 / (bounds.max.y - bounds.min.y)
  if (!Number.isFinite(factor)) throw Error('Invalid dimensions')
  const center = bounds.getCenter(new T.Vector3())
  const group = new T.Group()
  group.scale.setScalar(factor)
  group.position.set(-center.x, -bounds.min.y, -center.z).multiplyScalar(factor)
  group.add(model)
  let hand
  const gradient = new T.DataTexture(new Uint8Array([75, 155, 245]), 3, 1, T.RedFormat)
  gradient.needsUpdate = true
  model.traverse(m => {
    if (/right[_ ]?hand|hand[._]r$/i.test(m.name)) hand = m
    if (!m.isMesh) return
    function convert(mat) {
      return new T.MeshToonMaterial({ color: mat.color, map: mat.map, gradientMap: gradient, side: mat.side, transparent: mat.transparent, alphaTest: mat.alphaTest, opacity: mat.opacity })
    }
    m.material = Array.isArray(m.material) ? m.material.map(convert) : convert(m.material)
  })
  const sun = new T.DirectionalLight(0xffffff, 2.5)
  sun.position.set(3, 5, -2)
  scene.add(new T.HemisphereLight(0xffeeff, 0x4764ce, 1.6), sun)
  for (const child of ronin.children) if (child !== blade) child.visible = false
  ronin.add(group)
  const mixer = new T.AnimationMixer(model)
  const run = animations.find(c => /run|sprint/i.test(c.name))
  if (run) mixer.clipAction(run).play()
  const point = new T.Vector3()
  const update = (dt, running) => {
    if (running) mixer.update(dt)
    if (hand) blade.position.add(ronin.worldToLocal(hand.getWorldPosition(point))).sub(grip)
  }
  update.group = group
  return update
}
