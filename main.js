import { camera, scene, renderer, ronin, oni, blade, alertLight, load, weather, setFxState, animateParts, grip } from './world.js'
import { sound } from './audio.js'

const $ = s => document.querySelector(s)
const fx = $('#fx')
const ctx = fx.getContext('2d')
const mix = (a, b, t) => a + (b - a) * t
const clamp = x => Math.max(0, Math.min(x, 1))
const smooth = x => x * x * (3 - 2 * x)

let portrait, ratio, mouseX = 0, mouseY = 0, driftX = 0, driftY = 0
let mode = 'home', zoom = 0, time = 0, last = performance.now()
let phase = '', timer = 0, hp = 3, kills = 0, perfect = 0, side = 1, combo = 0
let freeze = 0, cool = 0, burst = 0, hue = '', swing = 0, muted = false
let impactType = '', impactTotal = 0.065, fovKick = 0
const rounds = 7

function resize() {
  const w = (fx.width = innerWidth)
  const h = (fx.height = innerHeight)
  portrait = w / h < 0.8
  ratio = Math.min(devicePixelRatio, 1.75, Math.sqrt(2100000 / (w * h)))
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
window.addEventListener('pointerleave', () => {
  mouseX = 0
  mouseY = 0
})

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

function screen(next) {
  mode = document.body.dataset.mode = next
  $('dialog').close()
  if (next !== 'fight') {
    $('#guard').classList.remove('pulse-guard')
    $('#slash').classList.remove('pulse-slash')
    setFxState(0, 0x40fcff)
  }
}

function status() {
  $('#hp').innerHTML = '<div></div>'.repeat(hp)
  $('#count').textContent = '击破  0' + kills + ' / 0' + rounds
}

function popText(el, text, color) {
  el.textContent = text
  if (color) el.style.color = color
  el.classList.remove('pop')
  void el.offsetWidth
  el.classList.add('pop')
}

function enter(p, duration, text = '') {
  phase = p
  timer = duration
  $('#cue').textContent = text
  $('#cue').style.color = p === 'flash' ? '#79ffff' : 'white'
  alertLight.material.color.setHex(p === 'flash' ? 0x33ffff : 0xff104d)
  if (p === 'flash') {
    sound('cue')
    setFxState(0.35, 0x33ffff)
  } else if (p === 'open') {
    setFxState(0.18, 0xff1658)
  } else {
    setFxState(0, 0xff1658)
  }
}

function start() {
  screen('fight')
  audio(!muted)
  sound('slash')
  side = 1
  hp = 3
  kills = perfect = combo = burst = freeze = cool = swing = fovKick = 0
  impactType = ''
  $('#hit').textContent = ''
  status()
  enter('approach', 1.15)
}
$('#play').onclick = $('#retry').onclick = start
$('#home').onclick = () => {
  screen('home')
  enter('', 0)
  oni.visible = false
}

function finish() {
  screen('end')
  $('#rank').textContent = hp === 0 ? 'B' : hp === 3 && perfect >= 4 ? 'S' : 'A'
  $('dialog p').textContent = '击破 ' + kills + ' / ' + rounds + '　完美弹反 ' + perfect
  $('dialog').showModal()
}
$('dialog').oncancel = e => {
  e.preventDefault()
  $('#home').click()
}

function impact(type, label) {
  sound(type)
  impactType = type
  impactTotal = type === 'damage' ? 0.095 : type === 'parry' ? 0.075 : 0.08
  freeze = impactTotal
  burst = 1
  hue = type === 'parry' ? '#40fcff' : '#ff124d'
  fovKick = type === 'slash' ? 3.8 : type === 'parry' ? 2.4 : -2.6
  popText($('#hit'), label, hue)
  setFxState(1.0, type === 'parry' ? 0x40fcff : 0xff124d)
  status()
}

function action(guard) {
  if (mode !== 'fight' || freeze > 0 || cool > 0 || !['flash', 'ready', 'open'].includes(phase)) return
  cool = 0.24
  if (guard && phase === 'flash') {
    cool = 0.065
    swing = 0.96
    const precise = timer > 0.17
    if (precise) perfect++
    impact('parry', precise ? '完美弹反' : '弹反')
    enter('open', 1.32 - kills * 0.066, 'J　瞬斩！')
  } else if (!guard && phase === 'open') {
    kills++
    combo++
    swing = 1
    impact('slash', combo + ' 连斩')
    enter('cut', 0.44)
  } else {
    sound('miss')
    swing = guard ? 0.42 : 0.6
    popText($('#hit'), guard ? '过早' : '先弹反', '#ffb84d')
  }
}

$('#guard').onpointerdown = e => {
  e.preventDefault()
  action(true)
}
$('#slash').onpointerdown = e => {
  e.preventDefault()
  action(false)
}
window.addEventListener('keydown', e => {
  if (e.repeat) return
  if (e.code === 'Enter' && mode !== 'fight' && !$('#play').disabled && document.activeElement.tagName !== 'BUTTON') {
    e.preventDefault()
    start()
  }
  if (e.code === 'KeyJ' || e.code === 'KeyK') action(e.code === 'KeyK')
})

function battle(dt) {
  timer -= dt
  cool -= dt
  swing = Math.max(0, swing - dt * 3.5)
  burst = Math.max(0, burst - dt * 2.65)
  if (burst === 0 && cool <= 0) $('#hit').textContent = ''
  if (timer > 0) return
  if (phase === 'cut') {
    side *= -1
    if (kills === rounds) return finish()
  }
  if (phase === 'hurt' && !hp) return finish()
  if (['approach', 'cut', 'hurt'].includes(phase)) {
    if (!kills) return enter('open', 2, 'J　冲刺瞬斩')
    enter('ready', 0.86 + Math.random() * 0.74, '青光亮起时按 K 弹反')
  } else if (phase === 'ready') {
    enter('flash', 0.64 - 0.042 * kills, 'K　弹反！')
  } else if (phase === 'flash' || phase === 'open') {
    hp--
    combo = 0
    impact('damage', '受击')
    enter('hurt', 0.68)
  }
}

const rays = Array.from({ length: 92 }, () => [Math.random() * Math.PI * 2, Math.random(), Math.random()])
const sparks = Array.from({ length: 24 }, () => [
  (Math.random() - 0.5) * 2.4,
  (Math.random() - 0.5) * 1.4,
  0.4 + Math.random() * 0.9,
  Math.random() * Math.PI * 2
])

function effects() {
  const w = fx.width
  const h = fx.height
  ctx.clearRect(0, 0, w, h)

  // 分级顿帧闪帧滤镜
  if (freeze > 0) {
    const spent = impactTotal - freeze
    if (impactType === 'slash') {
      renderer.domElement.style.filter =
        spent < 0.042
          ? 'grayscale(1) contrast(4.5) invert(1)'
          : 'grayscale(1) contrast(2.6) brightness(1.15)'
    } else if (impactType === 'parry') {
      renderer.domElement.style.filter =
        spent < 0.032 ? 'contrast(2.4) brightness(1.65) saturate(1.8)' : 'contrast(1.45) brightness(1.15)'
    } else {
      renderer.domElement.style.filter = 'contrast(1.55) saturate(1.6)'
    }
  } else {
    renderer.domElement.style.filter = ''
  }

  if (mode !== 'fight') return

  // 青光弹反警示星芒
  if (phase === 'flash') {
    const point = oni.position.clone().project(camera)
    const x = w * (0.5 + point.x * 0.5)
    const y = h * (0.5 - point.y * 0.5)
    const pulse = 0.85 + 0.3 * Math.sin(time * 36)
    ctx.save()
    ctx.translate(x, y)
    ctx.fillStyle = '#ffffff'
    ctx.shadowBlur = 24
    ctx.shadowColor = '#00ffff'
    for (let i = 0; i < 2; i++) {
      ctx.beginPath()
      ctx.ellipse(0, 0, h * 0.24 * pulse, h * 0.0065, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.rotate(Math.PI / 2)
    }
    ctx.restore()
  }

  if (!burst) return

  // 受击：暗红血色全屏边缘暗角闪屏
  if (impactType === 'damage') {
    ctx.save()
    const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.2, w / 2, h / 2, Math.max(w, h) * 0.72)
    g.addColorStop(0, 'rgba(255,10,48,0)')
    g.addColorStop(1, `rgba(255,10,48,${burst * 0.58})`)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
    ctx.restore()
  }

  ctx.save()
  ctx.translate(w / 2, h * 0.5)
  ctx.globalAlpha = burst

  // 径向速度线
  for (const [a, r, k] of rays) {
    const x = Math.cos(a)
    const y = Math.sin(a)
    ctx.strokeStyle = k > 0.5 ? hue : '#ffffff'
    ctx.lineWidth = 0.8 + k * 1.8
    const dist = (1 - burst) * r * 0.52 * h
    ctx.beginPath()
    ctx.moveTo(x * dist, y * dist)
    ctx.lineTo(x * (dist + 30 * k), y * (dist + 30 * k))
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(x * w * 0.76, y * h * 0.76)
    ctx.lineTo(x * w * (0.3 + r * 0.36), y * h * (0.3 + r * 0.36))
    ctx.stroke()
  }

  if (impactType === 'parry') {
    // 弹反：青白十字爆闪 + 扩张圆形冲击波环
    ctx.strokeStyle = '#6cfdff'
    ctx.lineWidth = Math.max(1.5, 9 * burst)
    ctx.shadowColor = '#00f6ff'
    ctx.shadowBlur = 24
    ctx.beginPath()
    ctx.arc(0, 0, (1 - burst) * Math.min(w, h) * 0.42 + 24, 0, Math.PI * 2)
    ctx.stroke()

    ctx.fillStyle = '#ffffff'
    ctx.rotate(side * 0.25)
    for (let i = 0; i < 2; i++) {
      ctx.beginPath()
      ctx.ellipse(0, 0, w * 0.42 * (0.5 + 0.5 * burst), 7 * burst, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.rotate(Math.PI / 2)
    }
  } else if (impactType === 'slash') {
    // 瞬斩：贯穿全屏的弧形居合刀光（宽绯红电晕 + 锐利纯白核心 + 火星飞溅）
    ctx.rotate(side * -0.34)
    ctx.shadowColor = '#ff124d'
    ctx.shadowBlur = 28
    ctx.beginPath()
    ctx.moveTo(-w * 0.72, 18 * burst)
    ctx.quadraticCurveTo(0, -68 * burst, w * 0.72, -14 * burst)
    ctx.quadraticCurveTo(0, -32 * burst, -w * 0.72, 18 * burst)
    ctx.fillStyle = '#ff124d'
    ctx.fill()

    ctx.shadowBlur = 12
    ctx.beginPath()
    ctx.moveTo(-w * 0.68, 12 * burst)
    ctx.quadraticCurveTo(0, -58 * burst, w * 0.68, -10 * burst)
    ctx.quadraticCurveTo(0, -45 * burst, -w * 0.68, 12 * burst)
    ctx.fillStyle = '#ffffff'
    ctx.fill()

    // 飞溅火星
    ctx.shadowColor = '#ff4f82'
    ctx.shadowBlur = 10
    for (const [vx, vy, spd, rot] of sparks) {
      const px = vx * (1 - burst) * w * 0.28
      const py = vy * (1 - burst) * h * 0.26
      ctx.save()
      ctx.translate(px, py)
      ctx.rotate(rot)
      ctx.fillStyle = spd > 0.85 ? '#ffffff' : '#ff3d74'
      ctx.fillRect(-10 * spd * burst, -1.6, 20 * spd * burst, 3.2)
      ctx.restore()
    }
  } else {
    // 受击斜裂线
    ctx.rotate(side * 0.42)
    ctx.shadowColor = hue
    ctx.shadowBlur = 22
    for (const color of [hue, '#ffffff']) {
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.ellipse(0, 0, w * 0.64, (color === hue ? 11 : 3) * burst, 0, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  ctx.restore()
}

let updateAvatar
let frames = 0
let elapsed = 0

function frame(now) {
  const dt = Math.min(0.08, (now - last) / 1000)
  last = now
  time += dt
  elapsed += dt
  frames++
  if (elapsed > 2) {
    if (frames < 73 && ratio > 0.76) {
      ratio = Math.max(0.75, ratio * 0.84)
      renderer.setPixelRatio(ratio)
    }
    elapsed = frames = 0
  }

  driftX += (mouseX - driftX) * dt * 3.8
  driftY += (mouseY - driftY) * dt * 3.8
  weather(dt, time)

  freeze = Math.max(0, freeze - dt)
  fovKick *= Math.pow(0.001, dt)
  if (mode === 'fight' && !freeze) battle(dt)
  if (burst > 0 && mode === 'fight') setFxState(Math.max(phase === 'flash' ? 0.35 : 0, burst * 0.85), hue === '#40fcff' ? 0x40fcff : 0xff1658)

  // 更干脆利落的拔刀切镜缓动（~0.85s 完成推进）
  zoom = clamp(zoom + (mode === 'home' ? -1.18 : 1.18) * dt)
  const z = smooth(zoom)
  const a = camera.aspect
  const homeZ = portrait ? Math.max(6.65, 2.82 / a) : Math.max(4.34, 3.97 / a)
  const fightZ = Math.max(3.87, 4.63 / a)

  const dash = phase === 'cut' ? smooth(clamp((0.44 - timer) * 4.8)) : 0
  const pos = (side || 1) * (1 - 2 * dash)

  // 按打击类型区分震屏频率与方向
  let shakeX = 0
  let shakeY = 0
  if (burst > 0) {
    if (impactType === 'slash') {
      shakeX = burst * 0.1 * Math.sin(time * 125)
      shakeY = burst * 0.055 * Math.cos(time * 98)
    } else if (impactType === 'parry') {
      shakeX = burst * 0.068 * Math.sin(time * 150)
      shakeY = burst * 0.025 * Math.sin(time * 110)
    } else {
      shakeX = burst * 0.08 * Math.sin(time * 62)
      shakeY = burst * 0.075 * Math.cos(time * 54)
    }
  }

  ronin.position.set(
    mix(portrait ? Math.max(0.425, a * 0.87) : Math.min(1.49, a * homeZ * 0.18), pos * 1.05, z),
    0.003,
    -4 * z + 0.48 * Math.sin(dash * Math.PI)
  )
  ronin.rotation.y = mix(-0.89 + 0.042 * Math.sin(time * 1.3), -0.85 * pos, z)
  // 冲刺瞬斩前倾动势
  ronin.rotation.z = phase === 'cut' ? -pos * 0.18 * Math.sin(dash * Math.PI) : 0
  const turn = z * (1 - pos) * .5
  // Turn around the actual hilt in actor space, keeping both rigs right-handed.
  blade.rotation.set(0, turn * 1.76, -swing * 1.24, 'YXZ')
  blade.position.copy(grip).applyQuaternion(blade.quaternion).negate().add(grip)
  const split = phase === 'cut' ? clamp((.44 - timer) / .44) : 0
  animateParts(time, Math.sin(dash * Math.PI), turn, split, side)

  oni.visible = mode !== 'home' && phase !== 'approach'
  const lunge = phase === 'flash' ? clamp(1 - timer / 0.28) ** 2 : phase === 'hurt' ? timer / 0.68 : 0
  oni.position.set(-side * (0.99 - lunge * 1.32 - .99 * smooth(clamp(split * 2.2))), 1.21 + .26 * Math.sin(split * Math.PI) + 0.074 * Math.sin(time * 4), -4.35 + lunge * 0.23)
  oni.rotation.y = side * 0.48
  oni.rotation.z = Math.sin(time * 2) * 0.13
  alertLight.visible = phase !== 'cut'
  alertLight.material.opacity = phase === 'flash' ? 1 : 0.45

  // 首屏双向视差 + 切镜推进 + FOV 微脉冲
  const targetFov = 40 + fovKick + Math.sin(z * Math.PI) * 2.8
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov = targetFov
    camera.updateProjectionMatrix()
  }
  camera.position.set(
    driftX * 0.36 * (1 - z) + shakeX,
    mix(1.09, 1.34, z) - driftY * 0.16 * (1 - z) + shakeY,
    mix(homeZ, fightZ - 4, z)
  )
  camera.lookAt(0, mix(portrait ? 1.17 : 1.22, 1.09, z), -4 * z)

  if (phase === 'flash' || phase === 'open' || phase === 'ready') {
    const touch = matchMedia('(pointer:coarse),(max-width:700px)').matches
    if (touch) $('#cue').textContent = phase === 'ready' ? '青光亮起时点「反」' : phase === 'flash' ? '反！' : '斩！'
    $('#guard').classList.toggle('pulse-guard', mode === 'fight' && phase === 'flash')
    $('#slash').classList.toggle('pulse-slash', mode === 'fight' && phase === 'open')
  } else {
    $('#guard').classList.remove('pulse-guard')
    $('#slash').classList.remove('pulse-slash')
  }

  updateAvatar?.(dt)
  renderer.render(scene, camera)
  effects()
  requestAnimationFrame(frame)
}

load().then(async () => {
  if (new URLSearchParams(location.search).has('vrm')) {
    try {
      updateAvatar = await (await import('./vrm.js')).replaceRonin('/avatar.vrm', ronin, blade, scene)
    } catch (e) {
      console.warn('VRM 加载失败，使用默认武士', e)
    }
  }
  $('#play').disabled = false
  requestAnimationFrame(frame)
})

