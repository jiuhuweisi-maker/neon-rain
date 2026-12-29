import {
  BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, DoubleSide,
  Vector3, Matrix4, Quaternion, Euler, Object3D, Sprite, SpriteMaterial, CanvasTexture
} from 'three'

// Reusable scratch math objects (zero per-frame GC)
const _vA = new Vector3(), _vB = new Vector3(), _vC = new Vector3()
const _qA = new Quaternion(), _qB = new Quaternion(), _qC = new Quaternion(), _qD = new Quaternion()
const _mA = new Matrix4(), _eA = new Euler()

const AXIS_X = new Vector3(1, 0, 0)
const AXIS_Y = new Vector3(0, 1, 0)
const AXIS_Z = new Vector3(0, 0, 1)

// Sample the support surface once in normalized actor space. One lowest
// point per cell keeps foot contact cheap even on dense unrigged GLBs.
export function support(model) {
  model.updateMatrixWorld(true)
  const cells = new Map(), v = new Vector3()
  model.traverse(o => {
    if (!o.isMesh) return
    const p = o.geometry.attributes.position
    const step = p.count > 24000 ? Math.ceil(p.count / 24000) : 1
    for (let i = 0; i < p.count; i += step) {
      v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld)
      if (v.y > .65) continue
      const key = Math.round(v.x * 64) * 1024 + Math.round(v.z * 64)
      const prev = cells.get(key)
      if (!prev || prev.y > v.y) cells.set(key, v.clone())
    }
  })
  const points = [...cells.values()], matrix = new Matrix4()
  return (root, parent) => {
    parent.updateMatrix()
    root.position.y = 0
    root.updateMatrix()
    const e = matrix.multiplyMatrices(parent.matrix, root.matrix).elements
    let min = Infinity
    for (const p of points) min = Math.min(min, e[1] * p.x + e[5] * p.y + e[9] * p.z)
    return Number.isFinite(min) ? (-min + .002 + (Math.abs(e[1]) + Math.abs(e[9])) / 64) / parent.matrix.elements[5] : 0
  }
}

// Rigid-mesh configs measured directly from normalized GLB vertex clouds:
// pivot = shoulder joint, palm = actual right-hand palm center, armBox = arm bounds.
const RIGID_CFG = {
  thanos: {
    pivotR: new Vector3(-0.34, 1.44, -0.05),
    pivotL: new Vector3(0.34, 1.44, -0.05),
    palm: new Vector3(-0.602, 0.894, 0.092), // Nestled cleanly inside curled palm cup
    armXMin: 0.31, armXFull: 0.44, armYLow: 0.72, armYHigh: 1.56,
    baseR: new Euler(0.28, 0.08, 0.12, 'YXZ'),
    baseL: new Euler(0.08, 0.0, -0.08, 'YXZ'),
    gripLocalEuler: new Euler(0.06, -0.18, 0.24, 'YXZ'), // Blade sweeps outward-up-forward [-0.34, 0.89, 0.30], clears arm & leg!
    bladeScale: 0.35,
    onlyArmMeshes: false
  },
  matina: {
    pivotR: new Vector3(-0.19, 1.43, 0.01),
    pivotL: new Vector3(0.19, 1.43, 0.01),
    palm: new Vector3(-0.678, 1.070, 0.052), // Centered in delicate palm under tsuba
    armXMin: 0.18, armXFull: 0.34, armYLow: 1.02, armYHigh: 1.56,
    baseR: new Euler(0.32, 0.14, 0.32, 'YXZ'),
    baseL: new Euler(0.12, -0.06, -0.36, 'YXZ'),
    gripLocalEuler: new Euler(-0.02, -0.22, 0.14, 'YXZ'), // Graceful outward-upward guard [-0.40, 0.87, 0.29], zero face/sleeve clip!
    bladeScale: 0.34,
    onlyArmMeshes: true // Exclude Hair/ponytails & skirt meshes completely!
  }
}

// GPU vertex-shader shoulder-pivot 3D rotation + gentle head nod for unrigged GLBs.
// Zero extra Float32Array morph buffers, zero ponytail/skirt pulling, and mathematically
// identical to the JS palm-pivot transform so the katana hilt stays locked in the palm.
function upperBody(model, actorId) {
  const cfg = RIGID_CFG[actorId]
  if (!cfg) return null
  const uniforms = {
    uNod: { value: 0 },
    uRotR: { value: new Matrix4() },
    uRotL: { value: new Matrix4() },
    uPivotR: { value: cfg.pivotR.clone() },
    uPivotL: { value: cfg.pivotL.clone() },
    uArmParams: { value: new Vector3(cfg.armXMin, cfg.armXFull, cfg.armYLow) },
    uArmYHigh: { value: cfg.armYHigh }
  }

  model.updateMatrixWorld(true)
  const seenMat = new Set()
  const vBox = new Vector3()
  model.traverse(mesh => {
    if (!mesh.isMesh || mesh.isSkinnedMesh) return
    // For Matina, inspect normalized bounds of this sub-mesh so ONLY Body & upper sleeves
    // receive shoulder arm rotation — Hair/ponytails & skirt never deform with the arms!
    let enableArm = true
    if (cfg.onlyArmMeshes) {
      const pos = mesh.geometry.attributes.position
      let maxAbsX = 0, minY = Infinity, maxY = -Infinity
      const step = Math.max(1, Math.floor(pos.count / 1500))
      for (let i = 0; i < pos.count; i += step) {
        vBox.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
        maxAbsX = Math.max(maxAbsX, Math.abs(vBox.x))
        minY = Math.min(minY, vBox.y)
        maxY = Math.max(maxY, vBox.y)
      }
      // Arms reach |x| > 0.55 (Body_0 reaches 0.735, upper sleeve reaches 0.603);
      // Hair reaches only 0.447 and skirt reaches 0.477!
      enableArm = maxAbsX > 0.52 && maxY > 1.25
    }

    const toActor = mesh.matrixWorld.clone()
    const toLocal = mesh.matrixWorld.clone().invert()
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (let mi = 0; mi < mats.length; mi++) {
      let mat = mats[mi]
      if (!mat) continue
      if (seenMat.has(mat)) {
        mat = mat.clone()
        if (Array.isArray(mesh.material)) mesh.material[mi] = mat
        else mesh.material = mat
      }
      seenMat.add(mat)
      const prevCompile = mat.onBeforeCompile
      const armFlag = enableArm ? 1.0 : 0.0
      mat.onBeforeCompile = (shader, renderer) => {
        prevCompile?.(shader, renderer)
        shader.uniforms.uNod = uniforms.uNod
        shader.uniforms.uRotR = uniforms.uRotR
        shader.uniforms.uRotL = uniforms.uRotL
        shader.uniforms.uPivotR = uniforms.uPivotR
        shader.uniforms.uPivotL = uniforms.uPivotL
        shader.uniforms.uArmParams = uniforms.uArmParams
        shader.uniforms.uArmYHigh = uniforms.uArmYHigh
        shader.uniforms.uEnableArm = { value: armFlag }
        shader.uniforms.uToActor = { value: toActor }
        shader.uniforms.uToLocal = { value: toLocal }
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>
uniform float uNod, uArmYHigh, uEnableArm;
uniform mat4 uRotR, uRotL, uToActor, uToLocal;
uniform vec3 uPivotR, uPivotL, uArmParams;`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  vec3 ap = (uToActor * vec4(transformed, 1.0)).xyz;
  vec3 target = ap;
  // Gentle upper-torso / head nod around neck pivot (keeps hair, face & headwear fused)
  float neck = smoothstep(1.22, 1.56, ap.y) * 0.14;
  target += vec3(0.0, -ap.z * neck, (ap.y - 1.38) * neck) * uNod;
  if (uEnableArm > 0.5) {
    float yMask = smoothstep(uArmParams.z - 0.08, uArmParams.z + 0.08, ap.y) * (1.0 - smoothstep(uArmYHigh - 0.04, uArmYHigh + 0.10, ap.y));
    float wR = smoothstep(uArmParams.x, uArmParams.y, -ap.x) * yMask;
    float wL = smoothstep(uArmParams.x, uArmParams.y,  ap.x) * yMask;
    if (wR > 0.001) {
      vec3 rotP = (uRotR * vec4(ap - uPivotR, 1.0)).xyz + uPivotR;
      target = mix(target, rotP, wR);
    }
    if (wL > 0.001) {
      vec3 rotP = (uRotL * vec4(ap - uPivotL, 1.0)).xyz + uPivotL;
      target = mix(target, rotP, wL);
    }
  }
  transformed += mat3(uToLocal) * (target - ap);
}`)
      }
      mat.customProgramCacheKey = () => `nr-rigid-${actorId}-${enableArm ? 'a1' : 'a0'}`
      mat.needsUpdate = true
    }
  })

  const rotQ_R = new Quaternion(), rotQ_L = new Quaternion()
  const palmPos = new Vector3(), palmQuat = new Quaternion()

  return {
    cfg,
    palmPos,
    palmQuat,
    set(nod, eulerR, eulerL) {
      uniforms.uNod.value = nod
      rotQ_R.setFromEuler(eulerR)
      rotQ_L.setFromEuler(eulerL)
      uniforms.uRotR.value.makeRotationFromQuaternion(rotQ_R)
      uniforms.uRotL.value.makeRotationFromQuaternion(rotQ_L)
      // Mirror the exact same shoulder-pivot rotation for the JS weapon palm pivot!
      palmPos.copy(cfg.palm).sub(cfg.pivotR).applyQuaternion(rotQ_R).add(cfg.pivotR)
      palmQuat.copy(rotQ_R)
    }
  }
}

// Rotate a bone around an axis expressed in the normalized actor's upright space
// (+X = actor left, +Y = up, +Z = forward), independent of DCC bone-roll conventions.
function turnBoneActor(bone, modelInvQuat, actorAxis, angle) {
  if (!bone || !bone.parent || Math.abs(angle) < 1e-5) return
  bone.parent.updateWorldMatrix(true, false)
  bone.parent.getWorldQuaternion(_qA)
  _qA.premultiply(modelInvQuat)
  _vA.copy(actorAxis).applyQuaternion(_qA.invert()).normalize()
  _qB.setFromAxisAngle(_vA, angle)
  bone.quaternion.premultiply(_qB)
  bone.updateMatrix()
}

// Build a calibrated gripSocket child node attached directly to a hand/wrist bone.
// In standard weapon space: origin = grip center, +Y = blade tip, +Z = cutting edge.
function attachSocketToBone(handBone, model, actorId) {
  model.updateMatrixWorld(true)
  const socket = new Object3D()
  socket.name = 'NR_WeaponGripSocket'
  handBone.add(socket)

  const modelQuat = new Quaternion()
  model.getWorldQuaternion(modelQuat)
  const modelInv = modelQuat.clone().invert()
  const handWorldQuat = new Quaternion()
  handBone.getWorldQuaternion(handWorldQuat)
  const handWorldPos = new Vector3()
  handBone.getWorldPosition(handWorldPos)

  // Compute desired weapon orientation in actor space, then convert into handBone local space!
  // Default: +Y (blade) points up-and-slightly-forward-outward, +Z (edge) faces forward (+Z)
  let desiredPalmActor = handWorldPos.clone()
  let desiredBladeAxis = new Vector3(-0.08, 0.96, 0.26).normalize()
  let desiredEdgeAxis = new Vector3(0.0, -0.26, 0.96).normalize()

  if (actorId === 'minato-penguin') {
    // SOCKET_Katana sits right at the flipper tip; pull grip flush against the dark flipper inner edge (zero gap!)
    desiredPalmActor.add(new Vector3(0.012, 0.02, 0.022))
    desiredBladeAxis.set(-0.06, 0.88, 0.46).normalize()
    desiredEdgeAxis.set(0.0, -0.46, 0.88).normalize()
  } else if (actorId === 'rocket') {
    // Compute exact palm center from wrist -> middle finger knuckle & thumb base!
    let fMid = null, fIdx = null, fPinky = null, fThumb = null
    handBone.traverse(o => {
      if (/R-Finger2_/i.test(o.name) && !/21|end/i.test(o.name)) fMid = o
      if (/R-Finger1_/i.test(o.name) && !/11|end/i.test(o.name)) fIdx = o
      if (/R-Finger4_/i.test(o.name) && !/41|end/i.test(o.name)) fPinky = o
      if (/R-Finger0_/i.test(o.name) && !/01|end/i.test(o.name)) fThumb = o
    })
    if (fMid && fIdx && fPinky) {
      const pMid = new Vector3(), pIdx = new Vector3(), pPinky = new Vector3(), pThumb = new Vector3()
      fMid.getWorldPosition(pMid)
      fIdx.getWorldPosition(pIdx)
      fPinky.getWorldPosition(pPinky)
      if (fThumb) fThumb.getWorldPosition(pThumb)
      // Palm grip center lies slightly inward (+X toward palm cup) between wrist and middle knuckle
      desiredPalmActor.copy(handWorldPos).lerp(pMid, 0.62)
      if (fThumb) desiredPalmActor.lerp(pThumb, 0.22)
      desiredPalmActor.x += 0.032 // nestle snugly inside curled fingers!
      // Blade axis runs cleanly along pinky -> index finger (out of the thumb/index side of the fist!)
      desiredBladeAxis.copy(pIdx).sub(pPinky).normalize()
      // Cutting edge faces outward/forward away from the palm (cross of finger direction & blade axis)
      const fingerDir = pMid.clone().sub(handWorldPos).normalize()
      desiredEdgeAxis.copy(fingerDir).sub(desiredBladeAxis.clone().multiplyScalar(fingerDir.dot(desiredBladeAxis))).normalize()
    }
  } else if (actorId === 'frog') {
    // Frog has RightHand_016 -> RightHand_end_017; seat grip squarely in palm center!
    let handEnd = null
    handBone.traverse(o => { if (/RightHand_end/i.test(o.name)) handEnd = o })
    if (handEnd) {
      const pEnd = new Vector3()
      handEnd.getWorldPosition(pEnd)
      desiredPalmActor.copy(handWorldPos).lerp(pEnd, 0.56)
      desiredPalmActor.z += 0.025
    }
    desiredBladeAxis.set(-0.32, 0.86, 0.39).normalize()
    desiredEdgeAxis.set(0.0, -0.41, 0.91).normalize()
  } else if (actorId === 'matina') {
    // Matina 52-bone Mixamo skeleton: compute exact palm grip from wrist -> Middle1/Index1/Pinky1/Thumb1!
    let fMid = null, fIdx = null, fPinky = null, fThumb = null
    handBone.traverse(o => {
      if (/RightHandMiddle1$/i.test(o.name)) fMid = o
      if (/RightHandIndex1$/i.test(o.name)) fIdx = o
      if (/RightHandPinky1$/i.test(o.name)) fPinky = o
      if (/RightHandThumb1$/i.test(o.name)) fThumb = o
    })
    if (fMid && fIdx && fPinky) {
      const pMid = new Vector3(), pIdx = new Vector3(), pPinky = new Vector3(), pThumb = new Vector3()
      fMid.getWorldPosition(pMid)
      fIdx.getWorldPosition(pIdx)
      fPinky.getWorldPosition(pPinky)
      if (fThumb) fThumb.getWorldPosition(pThumb)
      // Palm center between wrist & middle knuckle, offset slightly into palm cup (+localZ of RightHand)
      desiredPalmActor.copy(handWorldPos).lerp(pMid, 0.62)
      if (fThumb) desiredPalmActor.lerp(pThumb, 0.14)
      const palmNormal = new Vector3(0, 0, 1).applyQuaternion(handWorldQuat).normalize()
      desiredPalmActor.addScaledVector(palmNormal, 0.022)
      // Blade points cleanly out of index/thumb side of curled fist (pinky -> index)
      desiredBladeAxis.copy(pIdx).sub(pPinky).normalize()
      // Cutting edge faces outward along finger extension perpendicular to blade axis
      const fingerDir = pMid.clone().sub(handWorldPos).normalize()
      desiredEdgeAxis.copy(fingerDir).sub(desiredBladeAxis.clone().multiplyScalar(fingerDir.dot(desiredBladeAxis))).normalize()
    }
  } else if (actorId === 'thanos') {
    // Thanos 33-bone Mixamo skeleton: RightHand -> RightHandIndex1 (robust palm center + curled grip)
    let fIdx = null
    handBone.traverse(o => { if (/RightHandIndex1$/i.test(o.name)) fIdx = o })
    const palmNormal = new Vector3(0, 0, 1).applyQuaternion(handWorldQuat).normalize() // +Z of RightHand faces inward into palm!
    const thumbSide = new Vector3(1, 0, 0).applyQuaternion(handWorldQuat).normalize() // +X of RightHand points out of thumb/index!
    if (fIdx) {
      const pIdx = new Vector3()
      fIdx.getWorldPosition(pIdx)
      desiredPalmActor.copy(handWorldPos).lerp(pIdx, 0.72)
      desiredPalmActor.addScaledVector(palmNormal, 0.044)
      desiredBladeAxis.copy(thumbSide).normalize()
      const fingerDir = pIdx.clone().sub(handWorldPos).normalize()
      desiredEdgeAxis.copy(fingerDir).sub(desiredBladeAxis.clone().multiplyScalar(fingerDir.dot(desiredBladeAxis))).normalize()
    }
  }

  // Convert palm world pos into handBone local coordinates
  handBone.worldToLocal(socket.position.copy(desiredPalmActor))

  // Build orthonormal weapon basis [X=side, Y=blade, Z=edge] in world space, then transform into handBone local space
  const xAxis = new Vector3().crossVectors(desiredBladeAxis, desiredEdgeAxis).normalize()
  const zAxis = new Vector3().crossVectors(xAxis, desiredBladeAxis).normalize()
  const basisMat = new Matrix4().makeBasis(xAxis, desiredBladeAxis, zAxis)
  const desiredWorldQuat = new Quaternion().setFromRotationMatrix(basisMat)
  // Convert actor-space rotation into world space (model is upright at load time, so modelQuat is identity)
  desiredWorldQuat.premultiply(modelQuat)
  socket.quaternion.copy(handWorldQuat).invert().multiply(desiredWorldQuat)
  socket.updateMatrixWorld(true)

  void modelInv
  return socket
}

export function bindRig(model, mixer, rigid = false, actorId = '', animations = []) {
  const find = pattern => {
    let match
    model.traverse(o => { if (!match && pattern.test(o.name)) match = o })
    return match
  }
  const findAll = pattern => {
    const res = []
    model.traverse(o => { if (pattern.test(o.name)) res.push(o) })
    return res
  }

  const hand = find(/SOCKET_Katana/i) ?? find(/RightHand$|RightHand_0|R-Hand_/i)
  const floor = rigid ? support(model) : null
  const flex = rigid ? upperBody(model, actorId) : null

  // Collect character-specific skeleton bones and snapshot their exact rest quaternions
  const restMap = new Map()
  const trackBone = b => {
    if (b && !restMap.has(b)) restMap.set(b, b.quaternion.clone())
    return b
  }

  // Multi-clip action registry for Mixamo/Meshy rigged actors (Matina & Thanos)
  const actions = new Map()
  let activeClipName = ''
  if (!rigid && mixer && animations?.length && (actorId === 'matina' || actorId === 'thanos')) {
    for (const clip of animations) {
      actions.set(clip.name, mixer.clipAction(clip))
    }
  }
  function switchClip(name, fade = 0.22, timeScale = 1.0) {
    if (!actions.size) return
    const next = actions.get(name) ?? actions.values().next().value
    if (!next) return
    next.timeScale = timeScale
    if (activeClipName === next.getClip().name) return
    const prev = actions.get(activeClipName)
    next.reset().setEffectiveWeight(1).play()
    if (prev && prev !== next) {
      prev.crossFadeTo(next, fade, false)
    }
    activeClipName = next.getClip().name
  }

  const bones = {}
  if (!rigid) {
    if (actorId === 'minato-penguin') {
      bones.body = trackBone(find(/^Body$/i))
      bones.head = trackBone(find(/^Head$/i))
      bones.wingL = trackBone(find(/^Wing_L$/i))
      bones.wingR = trackBone(find(/^Wing_R$/i))
    } else if (actorId === 'rocket') {
      bones.pelvis = trackBone(find(/Pelvis/i))
      bones.spine = trackBone(find(/Bip001-Spine_012/i))
      bones.spine1 = trackBone(find(/Bip001-Spine1_013/i))
      bones.neck = trackBone(find(/Bip001-Neck/i))
      bones.head = trackBone(find(/Bip001-Head/i))
      bones.mouth = trackBone(find(/Bone_mouth_032/i))
      bones.clavL = trackBone(find(/L-Clavicle/i))
      bones.armL = trackBone(find(/L-UpperArm/i))
      bones.foreL = trackBone(find(/L-Forearm/i))
      bones.handL = trackBone(find(/L-Hand_/i))
      bones.clavR = trackBone(find(/R-Clavicle/i))
      bones.armR = trackBone(find(/R-UpperArm/i))
      bones.foreR = trackBone(find(/R-Forearm/i))
      bones.handR = trackBone(find(/R-Hand_/i))
      bones.thighL = trackBone(find(/L-Thigh/i))
      bones.calfL = trackBone(find(/L-Calf/i))
      bones.thighR = trackBone(find(/R-Thigh/i))
      bones.calfR = trackBone(find(/R-Calf/i))
      bones.tails = [
        trackBone(find(/Bone_tail_01_/i)),
        trackBone(find(/Bone_tail_02_/i)),
        trackBone(find(/Bone_tail_03_/i))
      ].filter(Boolean)
      // Right hand 5 fingers (proximal + distal = 10 bones) for real sword grip!
      bones.rThumb = [trackBone(find(/R-Finger0_0/i)), trackBone(find(/R-Finger01_0/i))].filter(Boolean)
      bones.rFingers = [1, 2, 3, 4].map(i => [
        trackBone(find(new RegExp(`R-Finger${i}_0`, 'i'))),
        trackBone(find(new RegExp(`R-Finger${i}1_0`, 'i')))
      ].filter(Boolean))
      // Left hand fingers for natural relaxed half-curl (no stiff splayed fingers!)
      bones.lFingers = findAll(/L-Finger[1-4]1?_0/i).map(trackBone)
      bones.lThumb = findAll(/L-Finger01?_0/i).map(trackBone)
    } else if (actorId === 'frog') {
      bones.spine = trackBone(find(/Spine1_03/i))
      bones.head = trackBone(find(/Head_06/i))
      bones.armR = trackBone(find(/RightArm_014/i))
      bones.foreR = trackBone(find(/RightForeArm_015/i))
      bones.handR = trackBone(find(/RightHand_016/i))
      bones.armL = trackBone(find(/LeftArm_09/i))
    } else if (actorId === 'matina') {
      bones.hips = trackBone(find(/Hips$/i))
      bones.spine = trackBone(find(/Spine$/i))
      bones.spine1 = trackBone(find(/Spine1$/i))
      bones.spine2 = trackBone(find(/Spine2$/i))
      bones.neck = trackBone(find(/Neck$/i))
      bones.head = trackBone(find(/Head$/i))
      bones.shL = trackBone(find(/LeftShoulder$/i))
      bones.armL = trackBone(find(/LeftArm$/i))
      bones.foreL = trackBone(find(/LeftForeArm$/i))
      bones.handL = trackBone(find(/LeftHand$/i))
      bones.shR = trackBone(find(/RightShoulder$/i))
      bones.armR = trackBone(find(/RightArm$/i))
      bones.foreR = trackBone(find(/RightForeArm$/i))
      bones.handR = trackBone(find(/RightHand$/i))
      bones.thighL = trackBone(find(/LeftUpLeg$/i))
      bones.calfL = trackBone(find(/LeftLeg$/i))
      bones.thighR = trackBone(find(/RightUpLeg$/i))
      bones.calfR = trackBone(find(/RightLeg$/i))
      // Full 5-finger Mixamo right-hand chains (15 finger bones!) for real katana grip
      bones.rThumb = [1, 2, 3].map(i => trackBone(find(new RegExp(`RightHandThumb${i}$`, 'i')))).filter(Boolean)
      bones.rFingers = ['Index', 'Middle', 'Ring', 'Pinky'].map(fn =>
        [1, 2, 3].map(i => trackBone(find(new RegExp(`RightHand${fn}${i}$`, 'i')))).filter(Boolean)
      )
      bones.lFingers = findAll(/LeftHand(Index|Middle|Ring|Pinky)[1-3]$/i).map(trackBone)
      bones.lThumb = findAll(/LeftHandThumb[1-3]$/i).map(trackBone)
    } else if (actorId === 'thanos') {
      bones.spine = trackBone(find(/Spine1$/i))
      bones.spine2 = trackBone(find(/Spine2$/i))
      bones.head = trackBone(find(/Head$/i))
      bones.shR = trackBone(find(/RightShoulder$/i))
      bones.armR = trackBone(find(/RightArm$/i))
      bones.foreR = trackBone(find(/RightForeArm$/i))
      bones.handR = trackBone(find(/RightHand$/i))
      // Thanos 33-bone Mixamo rig has 3 animated right-hand finger bones (RightHandIndex1..3)
      bones.rIdx = [1, 2, 3].map(i => trackBone(find(new RegExp(`RightHandIndex${i}$`, 'i')))).filter(Boolean)
    }
  }

  // Attach calibrated weapon grip socket directly onto hand bone (for all rigged characters!)
  const socket = (!rigid && hand) ? attachSocketToBone(hand, model, actorId) : null

  // Start initial idle/dance clip right after rest-pose socket calibration!
  if (actorId === 'matina') switchClip('Idle', 0, 1.0)
  else if (actorId === 'thanos') switchClip('Snake_Hip_Hop_Dance', 0, 1.0)

  // For clip-driven rigs, remember post-mixer baseline so additive layers never drift
  const postClipQuat = new Map()
  for (const b of restMap.keys()) postClipQuat.set(b, b.quaternion.clone())

  const modelWorldQuat = new Quaternion()
  const modelInvQuat = new Quaternion()
  const eulerR = new Euler(0, 0, 0, 'YXZ')
  const eulerL = new Euler(0, 0, 0, 'YXZ')

  function restoreRest() {
    for (const [b, q] of restMap) b.quaternion.copy(q)
  }

  return {
    hand,
    socket,
    flex,
    support: floor,
    reset() {
      restoreRest()
      activeClipName = ''
      if (actorId === 'matina') switchClip('Idle', 0, 1.0)
      else if (actorId === 'thanos') switchClip('Snake_Hip_Hop_Dance', 0, 1.0)
      if (mixer) mixer.update(0)
      for (const [b, q] of restMap) postClipQuat.set(b, b.quaternion.clone())
      if (flex) {
        flex.set(0, flex.cfg.baseR, flex.cfg.baseL)
      }
    },
    update(dt, anim) {
      const {
        playing, state, phase, elapsed, quiet,
        cut, side, heavy, air, miss, missFade, lift, chop, bank, energy, penguinSpeed = 1
      } = anim
      const k = quiet ? 0.14 : 1

      // 1) UNRIGGED MODELS (Thanos & Matina): GPU shoulder-pivot 3D rotation + synced palm pivot
      if (rigid && flex) {
        const cfg = flex.cfg
        const breath = Math.sin(phase) * k
        const nod = k * ((actorId === 'matina' ? 0.48 : 0.28) * Math.sin(phase) + (miss ? 0.55 * missFade : 0.28 * energy))

        // Right arm (sword arm): base relaxed guard + breathing + sharp slash arc + flick jump lift/chop!
        const slashPitch = miss ? -0.22 * missFade
          : air ? (0.88 * lift - 1.15 * chop) * k
          : heavy ? (0.72 * Math.sin(Math.min(1, cut) * Math.PI) - 1.05 * energy) * k
          : (side > 0 ? 0.58 * energy : -0.78 * energy) * k
        const slashYaw = (side * 0.34 * energy + bank * 0.16) * k
        const slashRoll = (heavy ? -0.28 * energy : side > 0 ? -0.22 * energy : 0.18 * energy) * k

        eulerR.set(
          cfg.baseR.x + (playing ? 0.14 : 0.04) * breath + slashPitch,
          cfg.baseR.y + slashYaw,
          cfg.baseR.z + 0.05 * breath + slashRoll,
          'YXZ'
        )
        eulerL.set(
          cfg.baseL.x - (playing ? 0.22 : 0.05) * breath - 0.18 * energy * k,
          cfg.baseL.y - bank * 0.12 * k,
          cfg.baseL.z - 0.06 * breath - (air ? 0.25 * lift * k : 0),
          'YXZ'
        )
        flex.set(nod, eulerR, eulerL)
        return
      }

      // 2) RIGGED MODELS: compute inverse model orientation in world space once per frame
      model.updateMatrixWorld(true)
      model.getWorldQuaternion(modelWorldQuat)
      modelInvQuat.copy(modelWorldQuat).invert()

      // --- ROCKET (70 bones, 0 clips): FULL PROCEDURAL SKELETAL RIGGING + FINGER SWORD GRIP ---
      if (actorId === 'rocket') {
        restoreRest()
        const breath = (playing ? Math.sin(phase) : .09*Math.sin(elapsed*1.6)) * k
        const runCycle = playing ? Math.sin(phase * 2.0) * k : 0
        const runCos = playing ? Math.cos(phase * 2.0) * k : 0

        // Spine & breathing & combat lean/bank
        turnBoneActor(bones.spine, modelInvQuat, AXIS_X, (playing ? 0.14 : 0.04) + 0.04 * breath + 0.16 * energy * k)
        turnBoneActor(bones.spine, modelInvQuat, AXIS_Z, bank * 0.22 * k)
        turnBoneActor(bones.spine1, modelInvQuat, AXIS_Y, (side * 0.24 * energy + (playing ? 0.06 * Math.sin(phase * 0.5) : 0)) * k)
        turnBoneActor(bones.spine1, modelInvQuat, AXIS_X, (miss ? 0.22 * missFade : 0.04 * breath - 0.14 * lift * k + 0.18 * chop * k))

        // Head & mouth: chill/laid-back nod & occasional expression
        turnBoneActor(bones.neck, modelInvQuat, AXIS_X, 0.06 * breath)
        turnBoneActor(bones.head, modelInvQuat, AXIS_X, (miss ? 0.34 * missFade : 0.11 * breath - 0.08 * energy) * k)
        turnBoneActor(bones.head, modelInvQuat, AXIS_Y, (state === 'select' ? 0 : -side * 0.12 * energy) * k)
        turnBoneActor(bones.head, modelInvQuat, AXIS_Z, (state === 'select' ? 0.07 * Math.cos(elapsed * 0.9) : -bank * 0.14) * k)
        if (bones.mouth) bones.mouth.rotateX(Math.max(0, (state === 'chorus' ? 0.18 : 0.10) * energy * k))

        // 3-segment cascading tail wag!
        bones.tails.forEach((tb, i) => {
          const wave = Math.sin(phase * 1.4 - i * 0.65) * (playing ? 0.36 : 0.08) * k
          turnBoneActor(tb, modelInvQuat, AXIS_Y, wave + bank * 0.18 * k)
          turnBoneActor(tb, modelInvQuat, AXIS_X, (0.14 + 0.08 * Math.cos(phase - i * 0.5)) * k)
        })

        // Legs: relaxed slight knee bend in lobby; energetic alternating sprint during gameplay!
        const strideL = playing ? 0.42 * runCycle : 0.05
        const strideR = playing ? -0.42 * runCycle : -0.04
        const kneeL = playing ? Math.max(0.08, 0.48 * Math.max(0, runCos) + 0.12) : 0.12
        const kneeR = playing ? Math.max(0.08, 0.48 * Math.max(0, -runCos) + 0.12) : 0.12
        turnBoneActor(bones.thighL, modelInvQuat, AXIS_X, -strideL - (air ? 0.35 * lift * k : 0))
        turnBoneActor(bones.calfL, modelInvQuat, AXIS_X, kneeL + (air ? 0.45 * lift * k : 0))
        turnBoneActor(bones.thighR, modelInvQuat, AXIS_X, -strideR - (air ? 0.22 * lift * k : 0))
        turnBoneActor(bones.calfR, modelInvQuat, AXIS_X, kneeR + (air ? 0.38 * lift * k : 0))

        // Left arm: completely eliminate A-pose! Relax down & forward with natural elbow bend & run counter-swing
        turnBoneActor(bones.clavL, modelInvQuat, AXIS_Z, -0.08)
        turnBoneActor(bones.armL, modelInvQuat, AXIS_Z, -0.58 + 0.05 * breath - (air ? 0.26 * lift * k : 0))
        turnBoneActor(bones.armL, modelInvQuat, AXIS_X, -0.18 + (playing ? 0.42 * runCycle : 0.05 * breath) - 0.16 * energy * k)
        turnBoneActor(bones.foreL, modelInvQuat, AXIS_X, -0.48 - (playing ? 0.22 * Math.max(0, -runCycle) : 0.04 * breath))
        turnBoneActor(bones.foreL, modelInvQuat, AXIS_Y, -0.16)
        // Left hand relaxed half-curl (no splayed zombie fingers)
        for (const f of bones.lFingers) f.rotateX(0.55)
        for (const t of bones.lThumb) t.rotateZ(0.32)

        // Right arm (sword arm): relaxed ready stance in lobby, crisp full-arm slash in combat!
        const resultWave = state === 'result' ? k * (0.55 + 0.32 * Math.sin(elapsed * 6.0)) : 0
        const slashLift = miss ? 0.28 * missFade
          : air ? (-1.25 * lift + 1.45 * chop) * k
          : heavy ? (-1.15 * Math.sin(Math.min(1, cut) * Math.PI) + 1.35 * energy) * k
          : (side > 0 ? -0.95 * energy : 1.05 * energy) * k
        const slashCross = (side * 0.58 * energy) * k

        // Bring right arm down out of A-pose (+Z drops right arm toward torso), lift forward (-X), bend elbow (-X)
        turnBoneActor(bones.clavR, modelInvQuat, AXIS_Z, 0.06 - 0.12 * energy * k)
        turnBoneActor(bones.armR, modelInvQuat, AXIS_Z, (playing ? 0.44 : 0.52) - 0.22 * energy * k - resultWave * 0.65)
        turnBoneActor(bones.armR, modelInvQuat, AXIS_X, (playing ? -0.36 : -0.26) - 0.06 * breath + slashLift - resultWave * 0.45)
        turnBoneActor(bones.armR, modelInvQuat, AXIS_Y, (playing ? 0.16 : 0.10) + slashCross)

        // Elbow bend keeps katana poised cleanly at right-front waist/chest level
        turnBoneActor(bones.foreR, modelInvQuat, AXIS_X, (playing ? -0.82 : -0.78) - 0.08 * breath + (heavy ? 0.55 * energy : 0.28 * energy) * k)
        turnBoneActor(bones.foreR, modelInvQuat, AXIS_Y, (playing ? 0.22 : 0.18) + side * 0.28 * energy * k)

        // Wrist subtle alignment so blade points cleanly upward-forward in lobby & follows slash in combat
        turnBoneActor(bones.handR, modelInvQuat, AXIS_X, (playing ? 0.18 : 0.14) + (air ? 0.45 * chop : 0.26 * energy) * k)
        turnBoneActor(bones.handR, modelInvQuat, AXIS_Z, (playing ? -0.14 : -0.20) + side * 0.25 * energy * k)

        // RIGHT HAND FINGERS: tightly curl all 5 fingers (10 joints) around the katana hilt!
        bones.rFingers.forEach((chain, fi) => {
          const tighten = 1 + 0.08 * energy
          if (chain[0]) chain[0].rotateX((1.18 + fi * 0.04) * tighten)
          if (chain[1]) chain[1].rotateX((1.08 + fi * 0.05) * tighten)
        })
        if (bones.rThumb[0]) {
          bones.rThumb[0].rotateZ(-0.68)
          bones.rThumb[0].rotateX(0.48)
        }
        if (bones.rThumb[1]) {
          bones.rThumb[1].rotateX(0.62)
        }
        return
      }

      // --- CLIP-DRIVEN RIGS (Penguin, Frog, Matina, Thanos): switch clip, restore baseline, sample, layer ---
      if (actorId === 'matina') {
        const want = state === 'result' ? 'Triple_Combo_Attack'
          : !playing ? 'Idle'
          : state === 'chorus' ? 'RunFast'
          : 'Running'
        const speed = want === 'Idle' ? 0.85 : want === 'RunFast' ? 0.96 : want === 'Running' ? 1.08 : 0.9
        switchClip(want, 0.22, speed)
      } else if (actorId === 'thanos') {
        const want = state === 'result' ? 'Silly_Dancing'
          : !playing ? 'Snake_Hip_Hop_Dance'
          : 'Running'
        const speed = want === 'Running' ? (state === 'chorus' ? 1.25 : 1.08) : 1.0
        switchClip(want, 0.24, speed)
      }

      if (mixer) {
        for (const [b, q] of postClipQuat) b.quaternion.copy(q)
        const mRate = actorId === 'minato-penguin' ? penguinSpeed : 1
        mixer.update(dt * mRate * (quiet ? 0.15 : 1))
        for (const b of restMap.keys()) postClipQuat.set(b, b.quaternion.clone())
        model.updateMatrixWorld(true)
      }

      if (actorId === 'minato-penguin') {
        // Layer crisp Wing_R sword slashes & Wing_L counter-balance on top of idle/waddle!
        if (bones.body) {
          turnBoneActor(bones.body, modelInvQuat, AXIS_Z, bank * 0.16 * k)
          turnBoneActor(bones.body, modelInvQuat, AXIS_Y, side * 0.22 * energy * k)
        }
        if (bones.wingR) {
          const wingSlash = miss ? 0.25 * missFade
            : air ? (-1.25 * lift + 1.35 * chop) * k
            : heavy ? (-1.15 * Math.sin(Math.min(1, cut) * Math.PI) + 1.25 * energy) * k
            : (side > 0 ? -0.95 * energy : 1.05 * energy) * k
          // Slightly lift & angle right flipper outward-forward so katana sits cleanly outside body
          turnBoneActor(bones.wingR, modelInvQuat, AXIS_Z, (playing ? -0.22 : -0.18) - 0.18 * energy * k)
          turnBoneActor(bones.wingR, modelInvQuat, AXIS_X, (playing ? -0.32 : -0.24) + wingSlash)
          turnBoneActor(bones.wingR, modelInvQuat, AXIS_Y, side * 0.35 * energy * k)
        }
        if (bones.wingL) {
          turnBoneActor(bones.wingL, modelInvQuat, AXIS_Z, 0.14 + 0.24 * energy * k + (air ? 0.35 * lift * k : 0))
          turnBoneActor(bones.wingL, modelInvQuat, AXIS_X, 0.18 * energy * k)
        }
        if (bones.head) {
          turnBoneActor(bones.head, modelInvQuat, AXIS_X, (miss ? 0.26 * missFade : -0.06 * energy) * k)
        }
        return
      }

      if (actorId === 'frog') {
        // Keep Frog's lively dance animation while opening RightArm slightly outward
        // so the sword clears both face and round belly during idle dance AND combat slashes!
        const slashPitch = miss ? 0.22 * missFade
          : air ? (-1.05 * lift + 1.25 * chop) * k
          : heavy ? (-0.95 * Math.sin(Math.min(1, cut) * Math.PI) + 1.15 * energy) * k
          : (side > 0 ? -0.82 * energy : 0.92 * energy) * k

        if (bones.armR) {
          turnBoneActor(bones.armR, modelInvQuat, AXIS_Z, (playing ? -0.62 : -0.58) - 0.16 * energy * k)
          turnBoneActor(bones.armR, modelInvQuat, AXIS_X, (playing ? -0.56 : -0.24) + slashPitch)
          turnBoneActor(bones.armR, modelInvQuat, AXIS_Y, (playing ? -0.30 : -0.34) + side * 0.38 * energy * k)
        }
        if (bones.foreR) {
          turnBoneActor(bones.foreR, modelInvQuat, AXIS_X, (playing ? -0.32 : -0.22) + 0.35 * energy * k)
          turnBoneActor(bones.foreR, modelInvQuat, AXIS_Y, -0.24)
        }
        if (bones.handR) {
          turnBoneActor(bones.handR, modelInvQuat, AXIS_X, 0.16 + 0.26 * energy * k)
        }
        if (bones.head) {
          turnBoneActor(bones.head, modelInvQuat, AXIS_X, (miss ? 0.24 * missFade : 0.11 * energy) * k)
        }
        return
      }

      if (actorId === 'matina') {
        // Matina 52-bone Mixamo rig: lively native Idle in lobby (with zero-jitter fix!),
        // real Running/RunFast + crisp slash overlay in combat, Triple_Combo_Attack on result!
        const slashLift = miss ? 0.28 * missFade
          : air ? (-1.28 * lift + 1.48 * chop) * k
          : heavy ? (-1.18 * Math.sin(Math.min(1, cut) * Math.PI) + 1.38 * energy) * k
          : (side > 0 ? -0.96 * energy : 1.08 * energy) * k

        if (bones.spine1 && playing) {
          turnBoneActor(bones.spine1, modelInvQuat, AXIS_Z, bank * 0.20 * k)
          turnBoneActor(bones.spine1, modelInvQuat, AXIS_Y, side * 0.22 * energy * k)
        }
        if (bones.armR) {
          if (playing) {
            turnBoneActor(bones.armR, modelInvQuat, AXIS_Z, -0.36 - 0.18 * energy * k)
            turnBoneActor(bones.armR, modelInvQuat, AXIS_X, -0.34 + slashLift)
            turnBoneActor(bones.armR, modelInvQuat, AXIS_Y, -0.22 + side * 0.42 * energy * k)
          } else if (state !== 'result') {
            // Subtle outward clearance in native Idle so katana clears skirt & twin-tails cleanly
            turnBoneActor(bones.armR, modelInvQuat, AXIS_Z, -0.26)
            turnBoneActor(bones.armR, modelInvQuat, AXIS_X, -0.18)
            turnBoneActor(bones.armR, modelInvQuat, AXIS_Y, -0.18)
          }
        }
        if (bones.foreR) {
          if (playing) {
            turnBoneActor(bones.foreR, modelInvQuat, AXIS_X, -0.36 + 0.35 * energy * k)
            turnBoneActor(bones.foreR, modelInvQuat, AXIS_Y, -0.16)
          } else if (state !== 'result') {
            turnBoneActor(bones.foreR, modelInvQuat, AXIS_X, -0.16)
          }
        }
        if (bones.handR) {
          if (playing) {
            turnBoneActor(bones.handR, modelInvQuat, AXIS_X, -0.16 + (air ? 0.42 * chop : 0.25 * energy) * k)
            turnBoneActor(bones.handR, modelInvQuat, AXIS_Z, 0.18 + side * 0.22 * energy * k)
          } else if (state !== 'result') {
            turnBoneActor(bones.handR, modelInvQuat, AXIS_X, -0.14)
            turnBoneActor(bones.handR, modelInvQuat, AXIS_Z, 0.42)
          }
        }
        // RIGHT HAND FINGERS (15 bones): reset to rest first so clip never opens fist, then tightly wrap hilt!
        const tighten = 1 + 0.06 * energy
        bones.rFingers.forEach((chain, fi) => {
          const base = [1.18 + fi * 0.04, 1.24 + fi * 0.03, 0.85 + fi * 0.03]
          chain.forEach((fb, ji) => {
            fb.quaternion.copy(restMap.get(fb))
            fb.rotateX(-base[ji] * tighten)
          })
        })
        if (bones.rThumb[0]) {
          bones.rThumb[0].quaternion.copy(restMap.get(bones.rThumb[0]))
          bones.rThumb[0].rotateZ(-0.68)
          bones.rThumb[0].rotateX(0.32)
        }
        if (bones.rThumb[1]) {
          bones.rThumb[1].quaternion.copy(restMap.get(bones.rThumb[1]))
          bones.rThumb[1].rotateZ(-0.48)
        }
        if (bones.rThumb[2]) {
          bones.rThumb[2].quaternion.copy(restMap.get(bones.rThumb[2]))
          bones.rThumb[2].rotateZ(-0.42)
        }
        // Left hand fingers: gentle feminine curl (not stiff plank)
        for (const fb of bones.lFingers) {
          fb.quaternion.copy(restMap.get(fb))
          fb.rotateX(-0.34)
        }
        return
      }

      if (actorId === 'thanos') {
        // Thanos 33-bone Mixamo rig: Snake Hip Hop Dance in lobby, Running + heavy slashes in combat, Silly Dancing on result!
        const slashLift = miss ? 0.24 * missFade
          : air ? (-1.22 * lift + 1.42 * chop) * k
          : heavy ? (-1.12 * Math.sin(Math.min(1, cut) * Math.PI) + 1.32 * energy) * k
          : (side > 0 ? -0.92 * energy : 1.02 * energy) * k

        if (bones.spine) {
          turnBoneActor(bones.spine, modelInvQuat, AXIS_Z, bank * 0.20 * k)
          turnBoneActor(bones.spine, modelInvQuat, AXIS_Y, side * 0.24 * energy * k)
        }
        if (bones.armR) {
          if (playing) {
            // In combat: open sword arm cleanly outward-forward from chest & drive crisp hits!
            turnBoneActor(bones.armR, modelInvQuat, AXIS_Z, -0.56 - 0.18 * energy * k)
            turnBoneActor(bones.armR, modelInvQuat, AXIS_X, -0.32 + slashLift)
            turnBoneActor(bones.armR, modelInvQuat, AXIS_Y, -0.34 + side * 0.44 * energy * k)
          } else {
            // In lobby Snake Hip Hop Dance / result Silly Dancing: keep dance intact while keeping blade cleanly outside right side!
            turnBoneActor(bones.armR, modelInvQuat, AXIS_Z, -0.34)
            turnBoneActor(bones.armR, modelInvQuat, AXIS_X, -0.14)
            turnBoneActor(bones.armR, modelInvQuat, AXIS_Y, -0.22)
          }
        }
        if (bones.foreR) {
          if (playing) {
            turnBoneActor(bones.foreR, modelInvQuat, AXIS_X, -0.16 + 0.34 * energy * k)
            turnBoneActor(bones.foreR, modelInvQuat, AXIS_Y, -0.26)
          } else {
            turnBoneActor(bones.foreR, modelInvQuat, AXIS_Y, -0.22)
          }
        }
        if (bones.handR) {
          if (playing) {
            turnBoneActor(bones.handR, modelInvQuat, AXIS_X, -0.14 + (air ? 0.42 * chop : 0.25 * energy) * k)
            turnBoneActor(bones.handR, modelInvQuat, AXIS_Y, -0.18)
            turnBoneActor(bones.handR, modelInvQuat, AXIS_Z, 0.14 + side * 0.20 * energy * k)
          } else {
            // Angle katana outward-left of screen (actor -X/+Z) so blade clears both chest armor & knee pads!
            turnBoneActor(bones.handR, modelInvQuat, AXIS_X, -0.18)
            turnBoneActor(bones.handR, modelInvQuat, AXIS_Y, 0.36)
            turnBoneActor(bones.handR, modelInvQuat, AXIS_Z, -0.42)
          }
        }
        // RIGHT HAND FINGERS (RightHandIndex1..3): curl inward into palm (+X rotates ly -> +lz palm!) to clamp katana hilt!
        const curl = [0.95, 1.05, 0.72]
        bones.rIdx.forEach((fb, ji) => {
          fb.quaternion.copy(restMap.get(fb))
          fb.rotateX(curl[ji] * (1 + 0.06 * energy))
        })
      }
    }
  }
}

// Katana geometry calibration: katana.glb was modeled along diagonal axis
// (-0.9163, -0.3519, +0.1912) with grip at (-0.405, 0.82, 0.27). Precompute Q_align
// once to normalize it to standard weapon space (+Y = blade tip, +Z = cutting edge).
function computeBladeAlignQuat(grip, tip) {
  const kBlade = tip.clone().sub(grip).normalize() // native blade axis -> should become +Y
  // Pick a stable edge direction perpendicular to kBlade facing roughly forward-down
  const ref = new Vector3(0, 0, 1)
  const kSide = new Vector3().crossVectors(kBlade, ref).normalize() // native side -> +X
  const kEdge = new Vector3().crossVectors(kSide, kBlade).normalize() // native edge -> +Z
  const nativeBasis = new Matrix4().makeBasis(kSide, kBlade, kEdge)
  // Inverse maps native basis vectors onto standard (X, Y, Z)
  return new Quaternion().setFromRotationMatrix(nativeBasis).invert()
}

// A flared blade with a hot cutting edge, expressed in the katana's
// grip-to-tip coordinates. Both forms share one socket and trail.
export function weapon(parent, blade, grip, root) {
  const tip = new Vector3(-1.8387, 0.2673, 0.5745)
  const alignQuat = computeBladeAlignQuat(grip, tip)

  const dir = tip.clone().sub(grip).normalize()
  const normal = new Vector3(-dir.y, dir.x, 0).normalize()
  const geo = new BufferGeometry()
  const pos = [], colors = []
  for (const [u, w, k] of [[.14, 0, .5], [.28, .125, .9], [1.32, .092, .8], [1.56, 0, 1],
    [1.32, -.14, 1], [.28, -.13, 1], [.28, -.082, .3], [1.32, -.1, .45]]) {
    pos.push(...grip.clone().addScaledVector(dir, u).addScaledVector(normal, w).toArray())
    colors.push(k, k * k * .7, k * k)
  }
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geo.setIndex([0, 1, 6, 1, 2, 6, 6, 2, 7, 7, 2, 3, 7, 3, 4, 5, 6, 7, 5, 7, 4, 0, 6, 5])
  const broad = new Mesh(geo, new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }))
  blade.add(broad)

  const anchor = new Vector3(), offset = new Vector3()
  const sockWorldPos = new Vector3(), sockWorldQuat = new Quaternion()
  const parentWorldQuat = new Quaternion(), parentInvQuat = new Quaternion()
  const localQuat = new Quaternion(), swingQuat = new Quaternion()
  let side = 1

  function reset() {
    side = 1
    broad.visible = false
    blade.quaternion.identity()
  }
  reset()

  return {
    reset,
    start(kind) {
      side = kind === 'tap' ? -side : 1
      return side
    },
    draw(c, rig, kind, age, quiet, lift, chop, energy, inCombat = true) {
      const heavy = kind === 'chord', air = kind === 'flick'
      broad.visible = inCombat && heavy && age < .21

      const isRigged = !!rig.socket
      const baseScale = isRigged
        ? (c.id === 'rocket' ? 0.34 : c.id === 'frog' ? 0.33 : c.id === 'matina' ? 0.34 : c.id === 'thanos' ? 0.36 : 0.36)
        : (rig.flex?.cfg.bladeScale ?? 0.35)
      const size = (c.height * baseScale) * (broad.visible ? 1.14 : 1)
      blade.scale.setScalar(size)

      parent.updateMatrixWorld(true)
      parent.getWorldQuaternion(parentWorldQuat)
      parentInvQuat.copy(parentWorldQuat).invert()

      if (rig.socket) {
        // RIGGED CHARACTERS: blade is locked 1:1 to the real hand-bone gripSocket's
        // world position AND world rotation — zero slipping, zero floating, zero wrist clip!
        rig.socket.updateWorldMatrix(true, false)
        rig.socket.getWorldPosition(sockWorldPos)
        rig.socket.getWorldQuaternion(sockWorldQuat)
        anchor.copy(sockWorldPos)
        parent.worldToLocal(anchor)
        localQuat.copy(parentInvQuat).multiply(sockWorldQuat)

        // Subtle wrist flick accent during combat strikes (keeps grip anchored in hand!)
        if (inCombat && !quiet) {
          const wristSwing = air ? (-0.55 * lift + 0.72 * chop)
            : heavy ? (0.65 * energy)
            : (side > 0 ? 0.42 * energy : -0.45 * energy)
          _eA.set(wristSwing, 0, side * 0.16 * energy, 'YXZ')
          swingQuat.setFromEuler(_eA)
          localQuat.multiply(swingQuat)
        }
      } else if (rig.flex) {
        // UNRIGGED CHARACTERS (Thanos & Matina): blade is anchored to the exact GPU-synced
        // right-hand palm pivot (same shoulder-pivot 3D rotation as the vertex shader!).
        const cfg = rig.flex.cfg
        anchor.copy(rig.flex.palmPos).applyMatrix4(root.matrix)
        root.getWorldQuaternion(_qC)
        localQuat.copy(parentInvQuat).multiply(_qC).multiply(rig.flex.palmQuat)
        _qD.setFromEuler(cfg.gripLocalEuler)
        localQuat.multiply(_qD)

        if (inCombat && !quiet) {
          const wristSwing = air ? (-0.50 * lift + 0.78 * chop)
            : heavy ? (0.72 * energy)
            : (side > 0 ? 0.48 * energy : -0.42 * energy)
          _eA.set(wristSwing, side * 0.18 * energy, 0, 'YXZ')
          swingQuat.setFromEuler(_eA)
          localQuat.multiply(swingQuat)
        }
      }

      blade.quaternion.copy(localQuat).multiply(alignQuat)
      // Lock the katana's exact grip center onto anchor (zero offset drift!)
      offset.copy(grip).applyQuaternion(blade.quaternion).multiplyScalar(size)
      blade.position.copy(anchor).sub(offset)
      blade.visible = true
    }
  }
}

export function hearts(root) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const g = canvas.getContext('2d')
  g.fillStyle = '#ff81bb'
  g.beginPath()
  g.moveTo(32, 59)
  g.bezierCurveTo(-32, 17, 21, -12, 32, 12)
  g.bezierCurveTo(43, -12, 96, 17, 32, 59)
  g.fill()
  const tex = new CanvasTexture(canvas)
  const sprites = [-1, 1].map(() => {
    const p = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthWrite: false }))
    root.add(p)
    return p
  })
  return (active, time) => {
    sprites.forEach((p, i) => {
      p.visible = active
      if (!active) return
      const f = (time * 1.32 + .5 * i) % 1
      p.position.set((i ? 1 : -1) * (.64 + .12 * f), 1.65 + .62 * f, .16)
      p.scale.setScalar(.115 + .08 * f)
      p.material.opacity = Math.sin(Math.PI * f)
    })
  }
}
