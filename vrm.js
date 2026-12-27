import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Box3, Group, HemisphereLight, DirectionalLight, Vector3 } from 'three'

// 脚底对齐 y=0，所有角色位移与旋转均保留在 ronin 父节点上，不破坏 blade/oni 独立结构
import { grip } from './world.js'
const GRIP_OFFSET = new Vector3(0, -.003, .002)

const easeOutCubic = t => 1 - Math.pow(1 - t, 3)
const easeOutBack = t => {
  const c1 = 1.70158
  const c3 = c1 + 1
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2)
}

export async function replaceRonin(url, actor, blade, scene, slot) {
  const loader = new GLTFLoader()
  loader.register(parser => new VRMLoaderPlugin(parser))
  const { userData: { vrm } } = await loader.loadAsync(url)
  if (!vrm?.humanoid) throw Error('A humanoid VRM is required')
  VRMUtils.rotateVRM0(vrm)

  const bone = id => vrm.humanoid.getNormalizedBoneNode(id)
  const hips = bone('hips')
  const spine = bone('spine')
  const chest = bone('chest')
  const neck = bone('neck')
  const head = bone('head')
  const rightUpper = bone('rightUpperArm')
  const rightLower = bone('rightLowerArm')
  const leftUpper = bone('leftUpperArm')
  const leftLower = bone('leftLowerArm')
  const rightHand = bone('rightHand')
  const isAB = slot === 'A' || slot === 'B'
  const hipsRestY = hips ? hips.position.y : 0

  if (isAB) {
    // VRoid VRM 0.0 经 rotateVRM0 后归一化骨骼 z 轴符号与自产 Rain Rig 相反
    if (rightUpper) rightUpper.rotation.z = -1.24
    if (leftUpper) leftUpper.rotation.z = 1.24
    if (rightLower) rightLower.rotation.x = -0.22
    if (leftLower) leftLower.rotation.x = -0.18
  } else {
    if (rightUpper) rightUpper.rotation.z = 1.343
    if (leftUpper) leftUpper.rotation.z = -1.343
  }
  if (!rightHand) throw Error('Missing VRM rightHand')
  vrm.update(0)

  const model = new Group()
  model.name = isAB ? `VRMAvatar_${slot}` : 'VRMAvatar'
  model.add(vrm.scene)
  const bounds = new Box3().setFromObject(model, true)
  const height = Math.max(0.01, bounds.max.y - bounds.min.y)
  const scale = 2.11 / height
  model.scale.setScalar(scale)
  model.position.y = -bounds.min.y * scale + 0.01

  actor.children.forEach(child => {
    if (child !== blade) child.visible = false
  })
  actor.add(model)

  // 避免重复挂载灯光
  if (!scene.getObjectByName('VRMKeyLight')) {
    const sun = new DirectionalLight(0xcceeff, 2)
    sun.name = 'VRMKeyLight'
    sun.position.set(-3, 6, 4)
    const hemi = new HemisphereLight(0xd1faff, 0x614d93, 1.5)
    hemi.name = 'VRMHemiLight'
    scene.add(sun, hemi)
  }

  const hand = new Vector3()
  const raw = id => vrm.humanoid.getRawBoneNode(id)
  const knuckle = isAB && (raw('rightMiddleProximal') || raw('rightIndexProximal'))
  const wrist = knuckle ? raw('rightHand') : rightHand
  const finger = new Vector3()
  const legs = ['left', 'right'].map(s => [
    bone(s + 'UpperLeg'),
    bone(s + 'LowerLeg'),
    bone(s + 'Foot')
  ])
  let breath = 0

  const update = (dt, running = false, phase = 0, state = null) => {
    breath += dt
    if (isAB) {
      const ant = state?.anticipation || 0
      const slashT = state?.slashT || 0
      const slashStyle = state?.slashStyle ?? 0
      const bank = state?.bank || 0
      const air = state?.air || 0
      const squash = state?.landSquash || 0

      // 计算三段式挥斩权重：预备蓄力 -> 快速挥斩 -> 收刀回弹
      let swingP = 0
      let recoilP = 0
      if (slashT > 0 && slashT <= 0.34) {
        swingP = easeOutCubic(slashT / 0.34)
      } else if (slashT > 0.34 && slashT < 1) {
        recoilP = 1 - easeOutBack((slashT - 0.34) / 0.66)
      }
      const strikeDrive = swingP > 0 ? Math.sin(swingP * Math.PI * 0.5) : Math.max(-0.18, recoilP * 0.65)
      const twistDir = slashStyle === 0 ? 1 : slashStyle === 1 ? -1 : slashStyle === 2 ? 0.5 : -1.2

      // 髋部起伏 + 落地缓冲
      if (hips) {
        const bob = running ? Math.abs(Math.sin(phase)) * 0.042 : Math.sin(breath * 2.1) * 0.012
        hips.position.y = hipsRestY + bob - squash * 0.095
      }

      // 躯干前倾、呼吸起伏、反向扭腰与切轨侧倾
      if (spine) {
        spine.rotation.x = (running ? 0.16 : 0.03 * Math.sin(breath * 2.1)) + squash * 0.2 + strikeDrive * 0.14
        spine.rotation.y = (running ? Math.sin(phase) * 0.12 : 0.04 * Math.sin(breath * 1.1)) - ant * 0.28 + strikeDrive * 0.42 * twistDir
        spine.rotation.z = bank * 0.22 + (running ? Math.sin(phase) * 0.04 : 0)
      }
      if (chest) {
        chest.rotation.x = running ? 0.07 : 0.035 * Math.sin(breath * 2.1 - 0.4)
        chest.rotation.y = (running ? Math.sin(phase) * 0.14 : 0) - ant * 0.34 + strikeDrive * 0.48 * twistDir
      }
      if (neck) {
        neck.rotation.x = running ? -0.1 : 0
      }
      if (head) {
        head.rotation.x = running ? -0.08 : 0.04 * Math.sin(breath * 1.6)
        head.rotation.y = running ? -Math.sin(phase) * 0.08 : 0.07 * Math.sin(breath * 0.9)
        head.rotation.z = -bank * 0.18
      }

      // 协调疾跑与腾空/落地双腿动作
      for (const [i, [hip, knee, foot]] of legs.entries()) {
        const sign = i === 0 ? 1 : -1
        if (running) {
          const swing = Math.sin(phase)
          const tuck = air * (i === 0 ? -0.62 : 0.38)
          if (hip) hip.rotation.x = (-0.28 + sign * 0.78 * swing) * (1 - air * 0.55) + tuck - squash * 0.36
          if (knee) knee.rotation.x = (0.3 + 0.78 * Math.max(0, -sign * Math.cos(phase))) * (1 - air * 0.3) + air * 0.52 + squash * 0.65
          if (foot) foot.rotation.x = -0.15 * Math.sin(phase + sign) + air * 0.25 - squash * 0.22
        } else {
          if (hip) hip.rotation.x = i === 0 ? -0.03 : 0.02
          if (knee) knee.rotation.x = 0.06
          if (foot) foot.rotation.x = 0
        }
      }

      // 左臂自然摆动与蓄力平衡
      if (leftUpper) {
        leftUpper.rotation.z = 1.24 - ant * 0.14 - strikeDrive * 0.12
        leftUpper.rotation.x = running ? 0.65 * Math.sin(phase) - air * 0.45 : 0.06 * Math.sin(breath * 2.1)
      }
      if (leftLower) {
        leftLower.rotation.x = running ? -0.58 - 0.18 * Math.max(0, -Math.sin(phase)) : -0.22
      }

      // 右臂（持刀手）：自然待机 -> 预备后引蓄力 -> 快速挥斩 -> 收刀回弹
      if (rightUpper) {
        const idleWave = 0.04 * Math.sin(breath * 2.1)
        const baseZ = -1.24 + (running ? 0.08 : idleWave)
        const antZ = ant * 0.88
        const slashZ = slashStyle === 2 ? strikeDrive * 0.95 : strikeDrive * 0.35 * twistDir
        rightUpper.rotation.z = baseZ + antZ - slashZ
        rightUpper.rotation.x = (running ? -0.18 - 0.2 * Math.sin(phase) : -0.06) - ant * 0.62 + strikeDrive * 1.18
        rightUpper.rotation.y = -ant * 0.28 + strikeDrive * 0.35 * twistDir
      }
      if (rightLower) {
        rightLower.rotation.x = (running ? -0.34 : -0.22) - ant * 0.72 + strikeDrive * 0.56
      }
    } else {
      // 保留经典 ?classic=1&vrm=1 回归行为
      for (const [i, [hip, knee]] of legs.entries()) {
        const sign = i === 0 ? 1 : -1
        if (hip) hip.rotation.x = running ? -.27 + sign * .76 * Math.sin(phase) : 0
        if (knee) knee.rotation.x = running ? .28 + .72 * Math.max(0, -sign * Math.cos(phase)) : 0
      }
    }

    actor.updateMatrixWorld(true)
    vrm.update(dt)
    if (!rightHand) return
    actor.updateMatrixWorld(true)
    wrist.getWorldPosition(hand)
    if (knuckle) hand.lerp(knuckle.getWorldPosition(finger), .62)
    actor.worldToLocal(hand)
    blade.position.add(hand).sub(grip).add(GRIP_OFFSET)
  }
  update.group = model
  return update
}
