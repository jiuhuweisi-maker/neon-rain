import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Reflector } from 'three/addons/objects/Reflector.js'

// 统一深邃夜景雾色与天幕基调，避免远景天空发灰割裂
const FOG_HEX = 0x07152e
const FOG_VEC = new T.Vector3(0.025, 0.082, 0.18)

export const scene = new T.Scene()
export const camera = new T.PerspectiveCamera(40, 1, 0.06, 90)
export const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
renderer.setClearColor(0x050b1d, 1)
document.querySelector('#stage').append(renderer.domElement)

scene.background = new T.Color(0x050b1d)
scene.fog = new T.FogExp2(FOG_HEX, 0.044)

// 独立角色/武器/敌人层级，确保 three-vrm 替换不破坏原有结构
export const ronin = new T.Group()
export const oni = new T.Group()
export const blade = new T.Group()
scene.add(ronin, oni)
const scarf = new T.Group()
scarf.name = 'Scarf'
const halves = [new T.Group(), new T.Group()]
halves[0].name = 'OniLeft'
halves[1].name = 'OniRight'
oni.add(...halves)
ronin.add(blade, scarf)
export const grip = new T.Vector3(-.405, .82, .27)
let ribbon, rest
export function animateParts(time, dash, turn, split, side) {
  if (ribbon && scarf.visible) {
    // Anchor at the collar. Bend both the solid and its shared outline geometry.
    const attr = ribbon.attributes.position
    for(let j=0;j<attr.count;j++){
      const x=rest[3*j], weight=Math.max(0,x/1.75)
      const wave=Math.sin(time*5.6-x*4.7)
      attr.setY(j,rest[3*j+1]+weight*(.096*wave+.19*dash))
      attr.setZ(j,rest[3*j+2]+weight*(.08*Math.cos(time*4-x*3)-.23*dash))
    }
    attr.needsUpdate=true
    scarf.rotation.y=turn*2.16
    scarf.position.set(.14*Math.sin(scarf.rotation.y),0,.14*(Math.cos(scarf.rotation.y)-1))
  }
  for(let j=0;j<2;j++){
    const part=halves[j], sign=j*2-1
    part.position.set(sign*split*.49,sign*side*split*.23-.8*split**2,split*sign*.18)
    part.rotation.set(split*.42,sign*split*.6,-sign*split*.95)
    part.scale.setScalar(1-T.MathUtils.smoothstep(split,.67,1))
  }
}

// 共享动态特效 uniform，供战斗瞬间驱动刀光/受击/弹反脉冲
const fxUniforms = {
  uFlash: { value: 0 },
  uFlashColor: { value: new T.Color(0x40fcff) },
  uTime: { value: 0 }
}

const actorRimPrimary = { value: new T.Color(0x0ff0ff) }
const actorRimSecondary = { value: new T.Color(0xff1461) }
let currentBladeHex = 0xff0d54
let currentTipHex = 0xffe4ec
let visorGlow = null

const THEME_CONFIG = {
  default: {
    blade: 0xff0d54,
    tip: 0xffe4ec,
    visor: 0xff0d54,
    rimPrimary: 0x0ff0ff,
    rimSecondary: 0xff1461,
    accent: 0xff195b,
    skyGlow: 0x16d0f0,
    alleyGlow: [0x0895c7, 0x16e4ff, 0x1cd8ff]
  },
  A: {
    blade: 0x2df6ff,
    tip: 0xdfffff,
    visor: 0x3ef8ff,
    rimPrimary: 0x3cfaff,
    rimSecondary: 0x1688ff,
    accent: 0x2df6ff,
    skyGlow: 0x2df6ff,
    alleyGlow: [0x0988cc, 0x2df6ff, 0x45faff]
  },
  B: {
    blade: 0xff1654,
    tip: 0xffe8ef,
    visor: 0xff3a72,
    rimPrimary: 0xff5a8a,
    rimSecondary: 0xff1048,
    accent: 0xff1654,
    skyGlow: 0xff2c6a,
    alleyGlow: [0xa61248, 0xff2864, 0xff5284]
  }
}

// 远景垂直渐变天幕（深夜黑靛 -> 地平线幽青）
const skyGeo = new T.PlaneGeometry(90, 48)
const skyMat = new T.ShaderMaterial({
  depthWrite: false,
  fog: false,
  uniforms: {
    uThemeTint: { value: new T.Color(0x16d0f0) }
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform vec3 uThemeTint;
    varying vec2 vUv;
    void main() {
      float h = clamp(vUv.y, 0.0, 1.0);
      vec3 horizon = mix(vec3(0.032, 0.145, 0.255), uThemeTint * 0.26, 0.55);
      vec3 mid = vec3(0.014, 0.046, 0.132);
      vec3 zenith = vec3(0.006, 0.014, 0.052);
      vec3 col = mix(horizon, mid, smoothstep(0.0, 0.42, h));
      col = mix(col, zenith, smoothstep(0.32, 0.95, h));
      // 中央巷口主题余晕
      float core = exp(-pow((vUv.x - 0.5) * 3.6, 2.0) - pow((h - 0.22) * 3.1, 2.0));
      col += uThemeTint * core * 0.34;
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }
  `
})
const sky = new T.Mesh(skyGeo, skyMat)
sky.position.set(0, 15, -56)
scene.add(sky)

// 三阶赛璐珞着色器（区分主体角色与街巷建筑）
function createToonMaterial(isActor) {
  return new T.ShaderMaterial({
    vertexColors: true,
    uniforms: {
      uFogColor: { value: FOG_VEC },
      uIsActor: { value: isActor ? 1.0 : 0.0 },
      uFlash: fxUniforms.uFlash,
      uFlashColor: fxUniforms.uFlashColor,
      uRimPrimary: actorRimPrimary,
      uRimSecondary: actorRimSecondary
    },
    vertexShader: `
      varying vec3 vN;
      varying vec3 vP;
      varying vec3 vC;
      void main() {
        vN = normalize(normalMatrix * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vP = wp.xyz;
        vC = color.rgb;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uFogColor;
      uniform float uIsActor;
      uniform float uFlash;
      uniform vec3 uFlashColor;
      uniform vec3 uRimPrimary;
      uniform vec3 uRimSecondary;
      varying vec3 vN;
      varying vec3 vP;
      varying vec3 vC;
      void main() {
        vec3 n = normalize(vN);
        // 双面材质的背面法线校正
        if (!gl_FrontFacing) n = -n;

        vec3 vView = normalize(mat3(viewMatrix) * (cameraPosition - vP));
        vec3 lightDir = normalize(vec3(-0.62, 0.78, 0.36));
        float ndl = dot(n, lightDir);

        // 窄带宽抗锯齿三阶赛璐珞明暗分阶
        float s1 = smoothstep(0.08, 0.14, ndl);
        float s2 = smoothstep(0.54, 0.61, ndl);
        // 暗部注入冷靛蓝阴影色，避免发灰并强化主角剪影对比
        vec3 shadowTint = uIsActor > 0.5 ? vec3(0.22, 0.26, 0.46) : vec3(0.26, 0.30, 0.50);
        vec3 midTint = vec3(0.86, 0.90, 1.02);
        vec3 hiTint = uIsActor > 0.5 ? vec3(1.26, 1.30, 1.36) : vec3(1.18, 1.22, 1.28);
        vec3 tone = mix(shadowTint, midTint, s1);
        tone = mix(tone, hiTint, s2 * (uIsActor > 0.5 ? 1.0 : 0.45));
        vec3 c = vC * tone;

        // 角色双侧硬边轮廓光（支持选角主题色联动）
        float ndv = max(0.0, dot(n, vView));
        float celRim = smoothstep(0.50, 0.66, 1.0 - ndv);
        float sideMix = smoothstep(-0.22, 0.32, n.x);
        vec3 rimCyan = uIsActor > 0.5 ? uRimPrimary : vec3(0.06, 0.94, 1.0);
        vec3 rimMagenta = uIsActor > 0.5 ? uRimSecondary : vec3(1.0, 0.08, 0.38);
        vec3 rimColor = mix(rimCyan, rimMagenta, sideMix);
        float rimStrength = uIsActor > 0.5 ? 0.72 : 0.24;
        c += rimColor * (celRim * rimStrength + step(0.76, abs(n.x)) * (uIsActor > 0.5 ? 0.075 : 0.025));

        // 顶部冷雨天光微染
        c += vec3(0.012, 0.042, 0.085) * max(0.0, n.y) * (uIsActor > 0.5 ? 1.0 : 0.65);

        // 角色甲胄与漆面斗笠硬边高光
        if (uIsActor > 0.5) {
          vec3 halfVec = normalize(lightDir + vView);
          float spec = smoothstep(0.83, 0.88, max(0.0, dot(n, halfVec)));
          c += mix(uRimPrimary, uRimSecondary, sideMix) * spec * 0.42;
          // 弹反/瞬斩瞬间给角色边沿叠加一瞬能光
          c += uFlashColor * celRim * uFlash * 0.92;
        } else {
          // 街巷背景压暗，让视觉重心牢牢落在左侧标题与右侧武士
          if (abs(vP.x) > 2.0 || vP.z < -8.5) {
            c *= 0.34;
          } else {
            c *= 0.72;
          }
          // 远景建筑轻微抬暗防死黑
          c += vec3(0.008, 0.020, 0.045) * (1.-smoothstep(-34.0,-6.0,vP.z));
        }

        float dist = distance(cameraPosition, vP);
        float fog = smoothstep(uIsActor > 0.5 ? 7.5 : 4.5, 42.0, dist);
        c = mix(c, uFogColor, fog * (uIsActor > 0.5 ? 0.42 : 0.88));

        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }
    `
  })
}

const actorToon = createToonMaterial(true)
const alleyToon = createToonMaterial(false)

// 主体自发光（武士面罩/太刀刃/鬼面眼睛），高纯度并支持瞬态增亮
const actorLit = new T.ShaderMaterial({
  vertexColors: true,
  uniforms: {
    uFogColor: { value: FOG_VEC },
    uFlash: fxUniforms.uFlash,
    uFlashColor: fxUniforms.uFlashColor
  },
  vertexShader: `
    varying vec3 vP;
    varying vec3 vC;
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vP = wp.xyz;
      vC = color.rgb;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: `
    uniform vec3 uFogColor;
    uniform float uFlash;
    uniform vec3 uFlashColor;
    varying vec3 vP;
    varying vec3 vC;
    void main() {
      vec3 c = vC * (1.16 + uFlash * 0.45);
      c = mix(c, uFlashColor * 1.35, uFlash * 0.32);
      float dist = distance(cameraPosition, vP);
      float fog = smoothstep(10.0, 44.0, dist);
      c = mix(c, uFogColor, fog * 0.25);
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }
  `
})

// 太刀刃专属自发光材质（支持按选角主题完整覆盖原顶点色）
const katanaLit = new T.ShaderMaterial({
  vertexColors: true,
  uniforms: {
    uFogColor: { value: FOG_VEC },
    uFlash: fxUniforms.uFlash,
    uFlashColor: fxUniforms.uFlashColor,
    uBladeColor: { value: new T.Color(0xff0d54) },
    uBladeOverride: { value: 0.0 }
  },
  vertexShader: `
    varying vec3 vP;
    varying vec3 vC;
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vP = wp.xyz;
      vC = color.rgb;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: `
    uniform vec3 uFogColor;
    uniform float uFlash;
    uniform vec3 uFlashColor;
    uniform vec3 uBladeColor;
    uniform float uBladeOverride;
    varying vec3 vP;
    varying vec3 vC;
    void main() {
      vec3 baseC = mix(vC, uBladeColor, uBladeOverride);
      vec3 c = baseC * (1.18 + uFlash * 0.48);
      c = mix(c, uFlashColor * 1.35, uFlash * 0.34);
      float dist = distance(cameraPosition, vP);
      float fog = smoothstep(10.0, 44.0, dist);
      c = mix(c, uFogColor, fog * 0.25);
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }
  `
})

// 街巷自发光（窗口、贩卖机灯箱、霓虹边条）：抑制前景右侧贩卖机过曝抢镜并融入距离雾
const street=new T.Group(), pulse={value:0}
scene.add(street)
// 供 line-kit.js 共享的只读全局特效 uniform
export const worldFx = {
  uTime: fxUniforms.uTime,
  uFogColor: { value: FOG_VEC },
  uPulse: pulse,
  uFlash: fxUniforms.uFlash,
  uAccentColor: { value: new T.Color(0xff195b) }
}
const alleyLit = new T.ShaderMaterial({
  vertexColors: true,
  uniforms: {
    pulse,
    uFogColor: { value: FOG_VEC }
  },
  vertexShader: `
    varying vec3 vP;
    varying vec3 vC;
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vP = wp.xyz;
      vC = color.rgb;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: `
    uniform float pulse;
    uniform vec3 uFogColor;
    varying vec3 vP;
    varying vec3 vC;
    void main() {
      vec3 c = vC * (0.84+pulse*.85);
      // 前景两侧尤其是右侧自动贩卖机过亮灯箱柔化压暗，避免吞掉武士剪影
      float fgSide = smoothstep(-4.8, -1.8, vP.z) * smoothstep(1.9, 2.55, abs(vP.x));
      c *= mix(1.0, 0.42, fgSide);
      float dist = distance(cameraPosition, vP);
      float fog = smoothstep(6.0, 40.0, dist);
      c = mix(c, uFogColor, fog * 0.72);
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }
  `
})

// 为硬边低模生成按位置合并的平滑描边法线，消除棱角裂口
function addOutlineNormals(geometry) {
  const pos = geometry.attributes.position
  const norm = geometry.attributes.normal
  if (!pos || !norm) return
  const map = new Map()
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 1000)},${Math.round(pos.getY(i) * 1000)},${Math.round(pos.getZ(i) * 1000)}`
    let acc = map.get(key)
    if (!acc) {
      acc = [0, 0, 0]
      map.set(key, acc)
    }
    acc[0] += norm.getX(i)
    acc[1] += norm.getY(i)
    acc[2] += norm.getZ(i)
  }
  const out = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 1000)},${Math.round(pos.getY(i) * 1000)},${Math.round(pos.getZ(i) * 1000)}`
    const acc = map.get(key)
    const len = Math.hypot(acc[0], acc[1], acc[2]) || 1
    out[i * 3] = acc[0] / len
    out[i * 3 + 1] = acc[1] / len
    out[i * 3 + 2] = acc[2] / len
  }
  geometry.setAttribute('aOutlineNormal', new T.BufferAttribute(out, 3))
}

function createEdgeMaterial(thickness) {
  return new T.ShaderMaterial({
    side: T.BackSide,
    uniforms: {
      uThickness: { value: thickness },
      uFogColor: { value: FOG_VEC }
    },
    vertexShader: `
      attribute vec3 aOutlineNormal;
      uniform float uThickness;
      varying float vDist;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        float dist = length(mvPos.xyz);
        vDist = dist;
        vec3 n = normalize(normalMatrix * aOutlineNormal);
        float w = clamp(dist * 0.0025, 0.0052, 0.0125) * uThickness;
        mvPos.xyz += n * w;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uFogColor;
      varying float vDist;
      void main() {
        float fog = smoothstep(8.0, 42.0, vDist);
        vec3 c = mix(vec3(0.015, 0.020, 0.065), uFogColor, fog * 0.55);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }
    `
  })
}

const edgeRonin = createEdgeMaterial(1.0)
const edgeOni = createEdgeMaterial(0.95)
const edgeKatana = createEdgeMaterial(0.62)

export async function load({ classicActors = true } = {}) {
  const glb = await new GLTFLoader().loadAsync('/rain.glb')
  for (const mesh of [...glb.scene.children]) {
    const name = mesh.name
    const isScarf = name.startsWith('Scarf')
    if (!classicActors && (isScarf || name.startsWith('Ronin') || name.startsWith('Oni'))) continue
    if(isScarf){
      ribbon=mesh.geometry
      rest=ribbon.attributes.position.array.slice()
    }
    const isRonin = isScarf || name.startsWith('Ronin')
    const isKatana = name.startsWith('Katana')
    const isOni = name.startsWith('Oni')
    const isActor = isRonin || isKatana || isOni
    const isLight = name.endsWith('Light')
    const group = isScarf ? scarf : isRonin ? ronin : isKatana ? blade : isOni ? halves[Number(name.startsWith('OniRight'))] : scene

    if (isLight) {
      mesh.material = isKatana ? katanaLit : isActor ? actorLit : alleyLit
    } else {
      mesh.material = isActor ? actorToon : alleyToon
    }

    // Move both baked sign boxes with their canvas faces. The two boxes
    // have different dimensions (model.py); wall and vent meshes stay put.
    if (!classicActors && /^(Alley|Horizon)(Solid|Light)$/.test(name)) {
      const pos=mesh.geometry.attributes.position
      for (let i=0;i<pos.count;i++) {
        const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i), sign=Math.sign(x)
        const dx=x-sign*2.63, dy=y-4.46
        if (Math.abs(Math.abs(dx)-(isLight?.443:.4675))>.001 ||
            Math.abs(Math.abs(dy)-(isLight?1.553:1.59))>.001) continue
        const center=-1.25-8.5*Math.round((-1.25-z)/8.5)
        const dz=z-center, a=-sign*.49
        pos.setXYZ(i,sign*2.98+dx*.80*Math.cos(a)+dz*Math.sin(a),
          5.46+dy*.76,center+.32+dz*Math.cos(a)-dx*.80*Math.sin(a))
      }
      mesh.geometry.computeBoundingSphere()
    }
    // The baked street and horizon share the same overhead wire layout.
    // Re-route cables longitudinally along the two facades, outside the lanes.
    if (!classicActors && (name==='AlleySolid' || name==='HorizonSolid')) {
      const pos=mesh.geometry.attributes.position
      for (let i=0;i<pos.count;i++) {
        const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i)
        if (Math.abs(x)>2.89 || y<3.68 || y>5.45) continue
        const t=Math.round((1-Math.abs(x)/2.87)*8)/16
        if (Math.abs(Math.abs(x)-2.87*(1-2*t))>.019) continue
        const k=Math.round((y+5.2*t*(1-t)-5)/.211)
        if (k<0 || k>2 || Math.abs(y+5.2*t*(1-t)-5-k*.211)>.019) continue
        const dz=3+.28*k-z, block=Math.round(dz/17)
        const along=(dz-17*block)/3
        if (Math.abs(Math.min(along,1-along)-t)>.007) continue
        const sign=(block+k)%2 ? -1 : 1
        pos.setXYZ(i,sign*(2.95+.06*k)+.1*x,y+1.55,z-3*along)
      }
      mesh.geometry.computeBoundingSphere()
    }
    if(name.startsWith('Alley'))street.add(mesh)
    else group.add(mesh)

    if (isActor && !isLight && mesh.geometry) {
      addOutlineNormals(mesh.geometry)
      const edgeMat = isKatana ? edgeKatana : isOni ? edgeOni : edgeRonin
      const outline = new T.Mesh(mesh.geometry, edgeMat)
      outline.name = `${name}Outline`
      mesh.add(outline)
    }
  }
}

function texture(size, draw) {
  const el = document.createElement('canvas')
  el.width = el.height = size
  draw(el.getContext('2d'), size)
  const map = new T.CanvasTexture(el)
  map.colorSpace = T.SRGBColorSpace
  return map
}

const halo = texture(128, c => {
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
  for (const [k, a] of [[0, 1], [0.12, 0.62], [0.36, 0.2], [0.72, 0.035], [1, 0]]) {
    g.addColorStop(k, `rgba(255,255,255,${a})`)
  }
  c.fillStyle = g
  c.fillRect(0, 0, 128, 128)
})

function glow(parent, x, y, z, color, w, h, opacity) {
  const s = new T.Sprite(
    new T.SpriteMaterial({
      map: halo,
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: T.AdditiveBlending
    })
  )
  s.position.set(x, y, z)
  s.scale.set(w, h, 1)
  parent.add(s)
  return s
}

const cyan = 0x00f6ff
const magenta = 0xff0d54

// 巷尾三层主题逆光，收敛中心过曝白斑，保留深邃空气感
const alleyGlows = [
  glow(scene, 0, 2.2, -26, 0x0895c7, 24, 20, 0.42),
  glow(scene, 0, 1.8, -17, 0x16e4ff, 12.5, 10.5, 0.36),
  glow(scene, 0, 0.8, -12, 0x1cd8ff, 9.5, 4.2, 0.28)
]

// 贩卖机冷青氛围光（适当收窄亮度，不抢武士主体）
for (const [x, z] of [[2.78, -9.16], [-2.77, -4.08], [2.77, -16.4]]) {
  glow(street, x, 1.75, z, cyan, 3.0, 3.2, x > 0 && z > -10 ? 0.14 : 0.32)
}

// 霓虹灯牌：深色底板 + 双层细框 + 清晰汉字内辉光，大幅收窄外晕防糊白
for (let j = 1; j < 10; j += 2) {
  for (const i of [-1, 1]) {
    const x = i * 2.63
    const z = 3 - j * 4.25 + 0.19
    const pink = (j + i) % 4
    const word = ['歌舞伎町', '電脳都市', '深夜食堂', 'ラーメン', '新宿駅前'][(j + (i < 0 ? 1 : 0)) % 5]
    const map = texture(512, (c, s) => {
      c.scale(4, 1)
      c.fillStyle = pink ? '#660024' : '#002c4d'
      c.fillRect(0, 0, 128, s)
      c.strokeStyle = pink ? '#ff2b6f' : '#33eeff'
      c.lineWidth = 4
      c.strokeRect(5, 6, 118, 500)
      c.strokeStyle = '#ffffff'
      c.lineWidth = 1.6
      c.strokeRect(10, 12, 108, 488)
      c.font = '900 92px "Yu Gothic","Microsoft YaHei",sans-serif'
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.shadowColor = pink ? '#ff185a' : '#26f0ff'
      c.shadowBlur = 10
      c.fillStyle = '#ffffff'
      Array.from(word).forEach((l, k) => c.fillText(l, 64, 86 + 114 * k))
    })
    const panel = new T.Mesh(new T.PlaneGeometry(0.883, 3.105), new T.MeshBasicMaterial({ map }))
    panel.position.set(x, 4.46, z)
    ;(j<8?street:scene).add(panel)
    glow(j<8?street:scene, x, 4.5, z + 0.08, pink ? magenta : cyan, 3.0, 5.2, 0.36)
  }
}

// 武士面罩微光
visorGlow = glow(ronin, 0, 1.74, 0.2, magenta, 0.5, 0.24, 0.44)

// 太刀连续刀光（20 节细腻光晕 + 刀尖高亮，消除原先分散圆点串珠感）
const bladeGlows = []
for (let j = 0; j < 20; j++) {
  const t = j / 19
  const u = 0.16 + t * 1.46
  const x = -0.405 - 0.89 * u
  const y = 0.82 - 0.43 * u + 0.056 * u * u
  const z = 0.27 + 0.18 * u
  const g = glow(blade, x, y, z, j > 16 ? 0xffa6be : magenta, 0.32 + t * 0.12, 0.19 + t * 0.05, 0.22 + t * 0.14)
  bladeGlows.push({ sprite: g, baseOpacity: 0.22 + t * 0.14 })
}
const bladeTipGlow = glow(blade, -1.85, 0.27, 0.56, 0xffe4ec, 0.42, 0.26, 0.42)
bladeGlows.push({ sprite: bladeTipGlow, baseOpacity: 0.42 })

export const alertLight = glow(oni, 0, 0.06, 0.3, 0xff1038, 2.8, 2.8, 0.55)

// 世界坐标驱动的湿润柏油路积水倒影（镜头视差/推进/震屏时水洼稳固钉在地面）
const shader = {
  ...Reflector.ReflectorShader,
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uTime: fxUniforms.uTime,
    uScroll: {value:0},
    uChorus: {value:0},
    uPolish: {value:0},
    uCool: {value:new T.Color()},
    uWarm: {value:new T.Color()},
    uFogColor: { value: FOG_VEC }
  },
  vertexShader: Reflector.ReflectorShader.vertexShader
    .replace('varying vec4 vUv;', 'varying vec4 vUv;\nvarying vec3 vWorldPos;')
    .replace(
      'vUv = textureMatrix * vec4( position, 1.0 );',
      'vUv = textureMatrix * vec4( position, 1.0 );\n\t\t\tvWorldPos = ( modelMatrix * vec4( position, 1.0 ) ).xyz;'
    ),
  fragmentShader: Reflector.ReflectorShader.fragmentShader
    .replace('varying vec4 vUv;', 'varying vec4 vUv;\nvarying vec3 vWorldPos;\nuniform float uTime;\nuniform float uScroll;\nuniform float uChorus; uniform float uPolish; uniform vec3 uCool,uWarm;\nuniform vec3 uFogColor;')
    .replace(
      'void main()',
      `
      float hash21(vec2 p) {
        return fract(sin(dot(mod(p, 512.0), vec2(41.3, 289.1))) * 4375.5453);
      }
      float vnoise(vec2 p) {
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        vec2 i = floor(p);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      void main()`
    )
    .replace(
      /vec4 base = texture2DProj[^;]+;\s*gl_FragColor = [^;]+;/,
      `
      vec2 wp = vWorldPos.xz - vec2(0.,uScroll);
      float macro = vnoise(wp * vec2(0.55, 0.32));
      float detail = vnoise(wp * vec2(3.4, 2.2)) - 0.5;
      float puddle = smoothstep(0.36, 0.64, macro + 0.16 * detail);

      // 雨点落在积水上的轻微高频波纹
      float rippleA = sin(length(fract(wp * 0.9 + vec2(0.13, 0.41)) - 0.5) * 46.0 - uTime * 9.0);
      float rippleB = sin(length(fract(wp * 1.15 + vec2(0.67, 0.19)) - 0.5) * 52.0 - uTime * 11.0 + 2.1);
      float microWave = (rippleA + rippleB) * 0.0028 * puddle;

      float rough = (vnoise(wp * vec2(14.0, 26.0)) - 0.5);
      vec2 projUv = vUv.xy / vUv.w;
      vec2 distort = vec2(rough * 0.011, rough * 0.022) * (1.0 - 0.72 * puddle) + vec2(microWave, microWave * 0.7);
      vec3 ref = texture2D(tDiffuse, clamp(projUv + distort, 0.002, 0.998)).rgb;

      // High preset: elongated local bloom in the mirror only. Smooth
      // rough pavement more than still water. Never sample chart pixels.
      if(uPolish>.5){
        vec2 p=projUv+distort;
        vec2 blur=vec2(.0017,.012)*(1.-.64*puddle);
        vec3 spread=(texture2D(tDiffuse,clamp(p+blur,.002,.998)).rgb+
                     texture2D(tDiffuse,clamp(p-blur,.002,.998)).rgb+
                     texture2D(tDiffuse,clamp(p+vec2(-blur.x,blur.y)*2.,.002,.998)).rgb+
                     texture2D(tDiffuse,clamp(p-vec2(-blur.x,blur.y)*2.,.002,.998)).rgb)*.25;
        ref=mix(ref,spread,.44-.34*puddle)+max(spread-.18,vec3(0.))*.36;
        float shore=abs(macro+.16*detail-.5);
        float aa=max(.007,fwidth(shore));
        ref+=vec3(.02,.055,.07)*(1.-smoothstep(.0,aa+.022,shore));
      }
      // 菲涅尔反射权重 + 柏油路微粒质感
      vec3 viewDir = normalize(cameraPosition - vWorldPos);
      float fresnel = pow(1.0 - clamp(viewDir.y, 0.0, 1.0), 3.0);
      float grain = hash21(floor(gl_FragCoord.xy)) * 0.45 + 0.55;
      vec3 asphalt = vec3(0.006, 0.013, 0.036) * grain * (1.0 - puddle * 0.35);

      float reflectMix = clamp(0.24 + 0.52 * puddle + 0.28 * fresnel, 0.18, 0.88);
      vec3 col = asphalt + ref * reflectMix;
      vec3 tint = .55*mix(uCool,uWarm,step(0.,vWorldPos.x));
      // Keep the animated reflections outside the playable strip.
      float rim = smoothstep(2.08,2.28,abs(vWorldPos.x));
      float streak = max(0.,1.-abs(fract((vWorldPos.z-uScroll)*.125)-.5)*5.);
      col += rim*uChorus*(ref*.58+tint*(.16+.34*puddle+.44*streak*streak));

      // 巷道中心冷青积水微光与距离雾融合
      float centerGlow = exp(-pow(wp.x * 0.48, 2.0)) * (1.-smoothstep(-24.0,-2.0,vWorldPos.z));
      col += vec3(0.015, 0.11, 0.18) * centerGlow * (0.45 + 0.55 * puddle);
      float dist = distance(cameraPosition, vWorldPos);
      float fog = smoothstep(5.5, 42.0, dist);
      col = mix(col, uFogColor, fog * 0.86);

      gl_FragColor = vec4(col, 1.0);`
    )
}

const road = new Reflector(new T.PlaneGeometry(8, 52), {
  shader,
  textureWidth: innerWidth<700?448:768,
  textureHeight: innerWidth<700?384:512,
  multisample: 0
})
road.rotation.x = -Math.PI / 2
road.position.z = -15
scene.add(road)

// 双层景深斜雨幕（近中景青白明亮雨丝 + 远景细密氛围雨帘，右侧混入少量洋红折射）
function buildRainLayer(count, zMin, zMax, xSpread, lenMin, lenMax, opacity, magentaRatio) {
  const pos = new Float32Array(count * 6)
  const col = new Float32Array(count * 6)
  const c = new T.Color()
  for (let i = 0; i < count; i++) {
    const j = i * 6
    const x = Math.random() * xSpread * 2 - xSpread
    const y = Math.random() * 8.8
    const z = zMin + Math.random() * (zMax - zMin)
    const len = lenMin + Math.random() * (lenMax - lenMin)
    pos[j] = x
    pos[j + 1] = y
    pos[j + 2] = z
    pos[j + 3] = x + len * 0.12
    pos[j + 4] = y + len
    pos[j + 5] = z

    const isPink = x > 0.3 && Math.random() < magentaRatio
    c.setHex(isPink ? 0xff7da8 : 0x9de6ff)
    // 顶部略暗、底部略亮增强下落动势
    col[j] = c.r
    col[j + 1] = c.g
    col[j + 2] = c.b
    col[j + 3] = c.r * 0.45
    col[j + 4] = c.g * 0.45
    col[j + 5] = c.b * 0.45
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(pos, 3))
  geo.setAttribute('color', new T.BufferAttribute(col, 3))
  const mat = new T.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: T.AdditiveBlending
  })
  const lines = new T.LineSegments(geo, mat)
  scene.add(lines)
  return { geo, pos, mat }
}

const rainNear = buildRainLayer(900, -7.5, 4.2, 4.6, 0.14, 0.32, 0.42, 0.24)
const rainFar = buildRainLayer(1100, -24, -5.5, 5.2, 0.09, 0.22, 0.22, 0.16)

// 自定义 Shader 水花涟漪：扩张过程中按 sin(age * PI) 平滑淡入淡出，无硬闪消失
const ringCount = 90
const ringGeo = new T.RingGeometry(0.9, 1.0, 20)
const ringSeeds = new Float32Array(ringCount)
for (let i = 0; i < ringCount; i++) ringSeeds[i] = i * 0.137
ringGeo.setAttribute('aSeed', new T.InstancedBufferAttribute(ringSeeds, 1))

const ringMat = new T.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: T.AdditiveBlending,
  uniforms: {
    uTime: fxUniforms.uTime
  },
  vertexShader: `
    attribute float aSeed;
    uniform float uTime;
    varying float vAlpha;
    varying float vSide;
    void main() {
      float age = fract(uTime * 1.65 + aSeed);
      vAlpha = sin(age * 3.14159265) * 0.44;
      vec4 wp = instanceMatrix * vec4(position, 1.0);
      vSide = wp.x;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: `
    varying float vAlpha;
    varying float vSide;
    void main() {
      vec3 c = mix(vec3(0.42, 0.88, 1.0), vec3(1.0, 0.35, 0.62), smoothstep(0.6, 2.2, vSide) * 0.5);
      gl_FragColor = vec4(c, vAlpha);
      #include <colorspace_fragment>
    }
  `
})
const rings = new T.InstancedMesh(ringGeo, ringMat, ringCount)
scene.add(rings)

const dummy = new T.Object3D()
dummy.rotation.x = -Math.PI / 2

const haze=new T.Color()
export function atmosphere(palette,level){
  const u=road.material.uniforms
  u.uCool.value.setHex(palette[0])
  u.uWarm.value.setHex(palette[1])
  haze.copy(u.uCool.value).lerp(u.uWarm.value,.5)
  FOG_VEC.set(.025+.16*haze.r*level,.082+.14*haze.g*level,.18+.14*haze.b*level)
  u.uFogColor.value.copy(FOG_VEC)
  scene.fog.color.setHex(FOG_HEX).lerp(haze,.075*level)
  rainNear.mat.color.setHex(0xffffff).lerp(u.uCool.value,.42*level)
  rainFar.mat.color.setHex(0xffffff).lerp(u.uWarm.value,.52*level)
}
export function rainBudget(low){
  road.material.uniforms.uPolish.value=low?0:1
  rainNear.geo.setDrawRange(0,low?600:1800)
  rainFar.geo.setDrawRange(0,low?800:2200)
  rings.count=low?30:ringCount
  road.getRenderTarget().setSize(low?320:innerWidth<700?448:768,low?256:innerWidth<700?384:512)
}
function updateRainLayer(layer, dt, speed) {
  const arr = layer.pos
  for (let j = 0; j < Math.min(arr.length,layer.geo.drawRange.count*3); j += 6) {
    const dy = arr[j + 1] < -0.1 ? 8.9 : -dt * speed
    arr[j + 1] += dy
    arr[j + 4] += dy
    arr[j] += dy * 0.12
    arr[j + 3] += dy * 0.12
  }
  layer.geo.attributes.position.needsUpdate = true
}

export function weather(dt, t, intensity=0) {
  fxUniforms.uTime.value = t
  updateRainLayer(rainNear, dt, 11.8*(1+.27*intensity))
  updateRainLayer(rainFar, dt, 8.2*(1+.18*intensity))
  for (let i = 0; i < rings.count; i++) {
    const cycle = t * 1.65 + ringSeeds[i]
    const age = cycle % 1
    const stepIdx = Math.floor(cycle)
    dummy.position.set(Math.sin(i * 179 + stepIdx * 13.7) * 2.35, 0.006, 3.2 - (i % 24) * 0.42)
    dummy.scale.setScalar(0.015 + 0.125 * age)
    dummy.updateMatrix()
    rings.setMatrixAt(i, dummy.matrix)
  }
  rings.instanceMatrix.needsUpdate = true
}

// 供选角与首屏主题联动：实时切换太刀/面罩/轮廓主光配色
export function setTheme(actorId = 'default') {
  const cfg = THEME_CONFIG[actorId] || THEME_CONFIG.default
  currentBladeHex = cfg.blade
  currentTipHex = cfg.tip
  actorRimPrimary.value.setHex(cfg.rimPrimary)
  actorRimSecondary.value.setHex(cfg.rimSecondary)
  worldFx.uAccentColor.value.setHex(cfg.accent)
  katanaLit.uniforms.uBladeColor.value.setHex(cfg.blade)
  katanaLit.uniforms.uBladeOverride.value = actorId === 'default' ? 0.0 : 1.0
  skyMat.uniforms.uThemeTint.value.setHex(cfg.skyGlow)
  alleyGlows.forEach((g, i) => g.material.color.setHex(cfg.alleyGlow[i] ?? cfg.skyGlow))
  if (visorGlow) visorGlow.material.color.setHex(cfg.visor)
  for (let i = 0; i < bladeGlows.length - 1; i++) {
    bladeGlows[i].sprite.material.color.setHex(i > 16 ? cfg.tip : cfg.blade)
  }
  bladeTipGlow.material.color.setHex(cfg.tip)
}

// 供战斗流程调用：驱动太刀刀光与角色轮廓光瞬态充能（模块级复用 Color，零每帧 GC）
const _fxBoost = new T.Color()
const _fxBase = new T.Color()
const _fxTip = new T.Color()
const _fxMixed = new T.Color()
const _fxTipMixed = new T.Color()

export function setFxState(flashAmount, slashColorHex = 0x40fcff) {
  fxUniforms.uFlash.value = flashAmount
  fxUniforms.uFlashColor.value.setHex(slashColorHex)
  _fxBoost.setHex(slashColorHex)
  _fxBase.setHex(currentBladeHex)
  _fxTip.setHex(currentTipHex)
  _fxMixed.copy(_fxBase).lerp(_fxBoost, Math.min(1, flashAmount * 0.9))
  _fxTipMixed.copy(_fxTip).lerp(_fxBoost, flashAmount * 0.45)
  for (let i = 0; i < bladeGlows.length; i++) {
    const item = bladeGlows[i]
    item.sprite.material.opacity = Math.min(0.95, item.baseOpacity + flashAmount * 0.42)
    if (i < bladeGlows.length - 1) {
      item.sprite.material.color.copy(i > 16 ? _fxTipMixed : _fxMixed)
    }
  }
}

// Eight 4.25 m blocks per tile. Copies share geometry, textures and shader uniforms.
export function makeLoop(){
  // The mirror only needs architecture and signs. Do not redraw rain, HUD VFX or distant outlines.
  for (const panel of [...street.children,...scene.children]) {
    if (panel.isMesh && panel.material.map && panel.geometry.parameters?.height===3.105) {
      const sign=Math.sign(panel.position.x)
      panel.rotation.y=-sign*.49
      panel.position.x=sign*2.98+.205*Math.sin(panel.rotation.y)
      panel.position.y=5.46
      panel.position.z+=.32+.205*Math.cos(panel.rotation.y)-.19
      panel.scale.set(.80,.76,1)
    }
  }
  const tiles=[street,street.clone(),street.clone()]
  road.getReflectionCamera(camera).layers.set(2)
  for (const tile of tiles) tile.traverse(o=>{if(o.isMesh)o.layers.enable(2)})
  sky.layers.enable(2)
  for(const m of scene.children)if(m.name.startsWith('Horizon'))m.layers.enable(2)
  const sprites=tiles.flatMap(t=>t.children.filter(o=>o.isSprite||o.material?.map))
  const bladeLights=blade.children.filter(m=>m.isSprite)
  bladeLights.forEach((s,i)=>{if(i%3!==0 && i!==20)s.visible=false;else s.scale.multiplyScalar(1.45)})
  // Optical zoom on scenery in camera space. Never transform the playfield.
  const scenery=new T.Group(), lens=new T.Matrix4()
  scenery.matrixAutoUpdate=false
  scenery.add(...tiles)
  scene.add(scenery)
  const panels=street.children.filter(m=>m.isMesh&&m.material.map)
  return (distance,energy,running,intensity,breath)=>{
    scenery.matrix.copy(camera.matrixWorld).multiply(lens.makeScale(1+breath,1+breath,1)).multiply(camera.matrixWorldInverse)
    scenery.matrixWorldNeedsUpdate=true
    road.material.uniforms.uChorus.value=intensity
    pulse.value=energy
    street.position.z=distance%34
    for(let i=1;i<3;i++){
      tiles[i].visible=running && (i===1||street.position.z>22)
      tiles[i].position.z=street.position.z-i*34
    }
    for(const p of panels){
      const glint=1+energy*.38+intensity*.82
      if(p.position.x<0) p.material.color.setRGB(glint,glint+.18*intensity,glint+.3*intensity)
      else p.material.color.setRGB(glint+.38*intensity,glint+.04*intensity,glint+.14*intensity)
    }
    for(const s of sprites){
      const z=s.position.z+s.parent.position.z
      s.visible=z<(s.isSprite?3:6)&&z>(s.isSprite?-12:-37)
      if(s.isSprite && s.scale.y>5) {
        s.position.x=Math.sign(s.position.x)*3.02
        s.position.y=5.46
        s.scale.x=2.15
        s.material.opacity=.26+.21*intensity
      }
    }
    road.material.uniforms.uScroll.value=distance
    road.material.uniforms.uTime.value=fxUniforms.uTime.value
  }
}

export function makeStride(){
  // Back-plate insignia is visible from the chase camera, under the scarf.
  const insignia = texture(256,c=>{
    c.translate(128,128);c.rotate(Math.PI/4)
    c.strokeStyle='#43f8ff';c.lineWidth=13;c.strokeRect(-74,-74,148,148)
    c.rotate(-Math.PI/4);c.fillStyle='#efffff'
    c.transform(1,0,-.34,1,0,0)
    for(let i=-1;i<=1;i++)c.fillRect(i*31-9,-48,18,96)
  })
  const badge=new T.Mesh(new T.PlaneGeometry(.284,.268),new T.MeshBasicMaterial({map:insignia,transparent:true,depthWrite:false}))
  badge.rotation.y=Math.PI
  badge.position.set(0,1.26,-.25)
  ronin.add(badge)
  const limbs=[]
  for(const sign of [-1,1]){
    const id='Ronin'+(sign<0?'right':'left')
    const pivot=(parent,x,y,z)=>{
      const p=new T.Group()
      p.position.set(x,y,z)
      parent.add(p)
      return p
    }
    const hip=pivot(ronin,sign*.14,.97,0)
    const knee=pivot(hip,sign*.12,-.43,-sign*.16+.06)
    const arm=pivot(ronin,sign*.265,1.425,0)
    ronin.updateMatrixWorld(true)
    for(const m of [...ronin.children]){
      if(!m.name.startsWith(id))continue
      const target=m.name.includes('UpperLeg')?hip:/Foot|LowerLeg/.test(m.name)?knee:arm
      target.attach(m)
    }
    limbs.push({sign,hip,knee,arm})
  }
  return (phase,weight,state=null)=>{
    const ant=state?.anticipation||0
    const slash=state?.slashT||0
    const squash=state?.landSquash||0
    const swingBurst=slash>0&&slash<=.34?Math.sin((slash/.34)*Math.PI):0
    const follow=slash>.34?Math.sin((1-Math.min(1,(slash-.34)/.66))*Math.PI*.5)*.45:0
    for(const {sign,hip,knee,arm} of limbs){
      const s=sign*Math.sin(phase)
      hip.rotation.x=(-.32+.85*s)*weight-squash*.42
      knee.rotation.x=(.34+.95*Math.max(0,-sign*Math.cos(phase)))*weight+squash*.68
      if(sign>0){
        arm.rotation.x=-.78*s*weight
      }else{
        // 右臂（持刀侧）同步蓄力/挥斩/回弹
        arm.rotation.x=(-.55*ant+1.15*swingBurst-.35*follow)*weight
      }
    }
  }
}
