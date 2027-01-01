import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

// 统一与 jiuhuweisi.com 暗夜态（#0d111a）一脉相承的克制深邃雨夜雾色
const FOG_HEX = 0x0b1220
const FOG_VEC = new T.Vector3(0.043, 0.070, 0.125)

export const scene = new T.Scene()
export const camera = new T.PerspectiveCamera(40, 1, 0.06, 90)
export const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
renderer.setClearColor(0x090e19, 1)
document.querySelector('#stage').append(renderer.domElement)

scene.background = new T.Color(0x090e19)
scene.fog = new T.FogExp2(FOG_HEX, 0.046)

// Shared root for cast and weapon socket.
export const ronin = new T.Group()
export const blade = new T.Group()
scene.add(ronin)
ronin.add(blade)
export const grip = new T.Vector3(-.405, .82, .27)
const fxUniforms = {
  uFlash: { value: 0 },
  uFlashColor: { value: new T.Color(0x40fcff) },
  uTime: { value: 0 }
}

const actorRimPrimary = { value: new T.Color(0x0ff0ff) }
const actorRimSecondary = { value: new T.Color(0xff1461) }
let currentBladeHex = 0xff0d54
let currentTipHex = 0xffe4ec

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

// 克制、深邃、有空气层次的雨夜东京远景（对齐 jiuhuweisi.com 暗夜气质：仅有深调雨雾与远景平顶高楼轮廓，绝无彩虹光锥/抢戏巨环）
const skyGeo = new T.PlaneGeometry(116, 58)
const skyMat = new T.ShaderMaterial({
  depthWrite: false,
  fog: false,
  uniforms: {
    uThemeTint: { value: new T.Color(0x38bdf8) },
    uTime: fxUniforms.uTime,
    uPulse: { value: 0 },
    uFever: { value: 0 }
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
    uniform float uTime;
    uniform float uPulse;
    uniform float uFever;
    varying vec2 vUv;

    float hash11(float p) {
      return fract(sin(p * 127.1 + 311.7) * 43758.5453123);
    }
    float hash21(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }
    float vnoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
        mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
        f.y
      );
    }

    void main() {
      float h = clamp(vUv.y, 0.0, 1.0);
      float x = vUv.x;

      // 沉静克制的深靛雨夜天空渐变（#050811 天顶 -> #0b1220 中空 -> #152236 低空雨雾）
      vec3 zenith = vec3(0.016, 0.024, 0.048);
      vec3 midSky = vec3(0.036, 0.056, 0.102);
      vec3 mistHorizon = mix(vec3(0.075, 0.118, 0.188), vec3(0.088, 0.138, 0.215), 0.35 + 0.15 * uFever);
      vec3 col = mix(mistHorizon, midSky, smoothstep(0.18, 0.44, h));
      col = mix(col, zenith, smoothstep(0.40, 0.88, h));

      // 极细腻缓慢流动的暗夜雨云层（无任何彩色霓虹光锥）
      float cloud = vnoise(vec2(x * 7.5 + uTime * 0.015, h * 9.0)) * 0.65
                  + vnoise(vec2(x * 16.0 - uTime * 0.022, h * 18.0)) * 0.35;
      float cloudMask = smoothstep(0.24, 0.46, h) * (1.0 - smoothstep(0.50, 0.84, h));
      col += vec3(0.026, 0.044, 0.076) * cloud * cloudMask;

      // 低空漫射城市雨雾微光（极柔和冷灰蓝，烘托远景高楼剪影）
      float mistBand = exp(-pow((h - 0.245) * 9.5, 2.0));
      col += vec3(0.038, 0.068, 0.112) * mistBand * (0.75 + 0.12 * uPulse + 0.14 * uFever);

      // 远层平顶都市高楼群（规整现代建筑剪影，带阶梯屋顶机房与极隐约空气透视）
      float bxFar = floor(x * 56.0);
      float fxFar = fract(x * 56.0);
      float baseH = 0.225 + hash11(bxFar * 1.91 + 0.3) * 0.125;
      // 少量错落高楼与小幅屋顶设备箱（写实平顶，杜绝廉价尖三角）
      float isTall = step(0.76, hash11(bxFar * 3.17));
      float hFar = baseH + isTall * 0.048;
      float roofBox = step(0.28, fxFar) * step(fxFar, 0.72) * step(0.55, hash11(bxFar + 4.1)) * 0.011;
      float topFar = hFar + roofBox;
      if (h < topFar) {
        // 建筑主体融于远景雨雾：底部雾浓略亮、顶部偏深
        float bFog = smoothstep(topFar, 0.17, h);
        vec3 towerCol = mix(vec3(0.022, 0.034, 0.062), mistHorizon * 0.78, bFog * 0.62);
        // 极克制稀疏写字楼远窗微光（淡暖白与冷银白，不闪烁不扎眼）
        vec2 wCell = vec2(fract(fxFar * 4.0), fract(h * 260.0));
        vec2 wId = vec2(floor(x * 224.0), floor(h * 260.0));
        float isWin = step(0.28, wCell.x) * step(wCell.x, 0.72) * step(0.38, wCell.y) * step(wCell.y, 0.68);
        float lit = step(0.88, hash21(wId + vec2(5.3, 2.7))) * step(h, hFar - 0.006);
        vec3 wTint = hash21(wId) > 0.42 ? vec3(0.58, 0.74, 0.90) : vec3(0.86, 0.78, 0.64);
        towerCol += wTint * isWin * lit * (0.24 * (1.0 - bFog * 0.5));
        // 极细天际冷银顶缘（一像素微弱天光勾边）
        float skyEdge = smoothstep(0.0028, 0.0, topFar - h);
        towerCol += vec3(0.10, 0.18, 0.28) * skyEdge * 0.55;
        col = towerCol;
      }

      // 少量极微小的楼顶航空警示红点（真实东京夜空克制细节）
      float beaconTower = step(0.86, hash11(bxFar * 3.17));
      float beaconD = length(vec2((fxFar - 0.5) * 0.9, (h - (topFar + 0.006)) * 42.0));
      float beacon = exp(-beaconD * beaconD * 32.0) * beaconTower * (0.55 + 0.45 * sin(uTime * 1.8 + bxFar));
      col += vec3(0.82, 0.20, 0.28) * beacon * 0.42;

      // 近层深邃剪影楼群（增加前景到远景的三段纵深）
      float bxNear = floor(x * 34.0);
      float fxNear = fract(x * 34.0);
      float hNear = 0.205 + hash11(bxNear * 2.73 + 7.0) * 0.078;
      if (h < hNear) {
        float nFog = smoothstep(hNear, 0.16, h);
        vec3 nCol = mix(vec3(0.014, 0.022, 0.042), mistHorizon * 0.65, nFog * 0.48);
        vec2 wCell = vec2(fract(fxNear * 3.0), fract(h * 190.0));
        vec2 wId = vec2(floor(x * 102.0), floor(h * 190.0));
        float isWin = step(0.30, wCell.x) * step(wCell.x, 0.70) * step(0.38, wCell.y) * step(wCell.y, 0.66);
        float lit = step(0.90, hash21(wId + vec2(13.0, 4.0))) * step(h, hNear - 0.006);
        nCol += vec3(0.62, 0.78, 0.94) * isWin * lit * 0.22;
        col = nCol;
      }

      // 地平线柔雾再次轻覆，与场景指数雾无缝咬合
      float lowVeil = smoothstep(0.275, 0.175, h);
      col = mix(col, mistHorizon * 0.82, lowVeil * 0.58);

      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }
  `
})
const sky = new T.Mesh(skyGeo, skyMat)
sky.position.set(0, 17, -56)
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
      varying vec3 vNW;
      void main() {
        vN = normalize(normalMatrix * normal);
        vNW = normalize(mat3(modelMatrix) * normal);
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
      varying vec3 vNW;

      float hash21(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        vec3 n = normalize(vN);
        vec3 nw = normalize(vNW);
        if (!gl_FrontFacing) { n = -n; nw = -nw; }

        vec3 vView = normalize(mat3(viewMatrix) * (cameraPosition - vP));
        vec3 lightDir = normalize(vec3(-0.55, 0.82, 0.36));
        float ndl = dot(n, lightDir);

        // 窄带宽抗锯齿三阶赛璐珞明暗分阶
        float s1 = smoothstep(0.08, 0.14, ndl);
        float s2 = smoothstep(0.54, 0.61, ndl);
        vec3 shadowTint = uIsActor > 0.5 ? vec3(0.22, 0.26, 0.46) : vec3(0.24, 0.29, 0.42);
        vec3 midTint = vec3(0.86, 0.90, 1.00);
        vec3 hiTint = uIsActor > 0.5 ? vec3(1.26, 1.30, 1.36) : vec3(1.08, 1.12, 1.18);
        vec3 tone = mix(shadowTint, midTint, s1);
        tone = mix(tone, hiTint, s2 * (uIsActor > 0.5 ? 1.0 : 0.35));
        vec3 c = vC * tone;

        float ndv = max(0.0, dot(n, vView));
        float celRim = smoothstep(0.50, 0.66, 1.0 - ndv);
        float sideMix = smoothstep(-0.22, 0.32, n.x);

        if (uIsActor > 0.5) {
          vec3 rimColor = mix(uRimPrimary, uRimSecondary, sideMix);
          c += rimColor * (celRim * 0.72 + step(0.76, abs(n.x)) * 0.075);
          c += vec3(0.012, 0.042, 0.085) * max(0.0, n.y);
          vec3 halfVec = normalize(lightDir + vView);
          float spec = smoothstep(0.83, 0.88, max(0.0, dot(n, halfVec)));
          c += rimColor * spec * 0.42;
          c += uFlashColor * celRim * uFlash * 0.92;
        } else {
          // ===== 建筑去塑料平板感：深石板湿润微质感 + 垂直雨痕 + 地面/檐口 AO + 克制湿面菲涅尔高光 =====
          float desat = dot(c, vec3(0.30, 0.59, 0.11));
          // 统一压入冷静建筑夜色调（深石板蓝灰，彻底告别大面积艳粉/艳绿塑料墙）
          vec3 slate = vec3(desat * 0.44, desat * 0.54, desat * 0.72);
          c = mix(c, slate, 0.78);

          // 世界坐标驱动的微混凝土颗粒 + 潮湿雨水竖向流痕（打破纯色平板）
          vec2 wallUv = abs(nw.x) > 0.5 ? vec2(vP.z, vP.y) : vec2(vP.x, vP.y);
          float grain = vnoise(wallUv * vec2(11.0, 11.0)) * 0.18 - 0.09;
          float panelSeam = smoothstep(0.94, 1.0, abs(sin(wallUv.x * 3.14159 * 1.15))) * 0.22;
          float dampStreak = smoothstep(0.46, 0.82, vnoise(vec2(wallUv.x * 5.2, wallUv.y * 0.75)));
          // 卷帘门横向细槽增强微立体明暗
          float louver = sin(vP.y * 28.0) * 0.06 * smoothstep(0.3, 0.9, abs(nw.x)) * step(vP.y, 2.75);

          // 地面溅湿暗脚 AO + 顶檐压暗 AO，让墙面立刻“立起来”
          float groundAo = mix(0.44, 1.0, smoothstep(0.0, 1.35, vP.y));
          float eaveAo = mix(1.0, 0.68, smoothstep(3.6, 5.6, vP.y));
          float depthAtten = abs(vP.x) > 2.0 ? 0.56 : 0.72;
          c = c * (depthAtten * groundAo * eaveAo * (1.0 + grain + louver - panelSeam));

          // 湿面菲涅尔反光（雨夜金属/湿混凝土微冷光，含蓄且有材质层次）
          float fresnel = pow(1.0 - ndv, 3.2);
          vec3 halfVec = normalize(normalize(vec3(-0.35, 0.65, 0.55)) + vView);
          float wetSpec = pow(max(0.0, dot(n, halfVec)), 28.0) * (0.28 + 0.72 * dampStreak);
          // 左极淡冰蓝 / 右极淡冷紫灰反射（克制到不抢谱面）
          vec3 envTint = vP.x < 0.0 ? vec3(0.24, 0.52, 0.76) : vec3(0.46, 0.34, 0.62);
          c += envTint * (fresnel * 0.22 + wetSpec * 0.26);
          // 建筑水平檐口与空调外机顶面承接微弱雨夜天光，勾出清晰层次
          c += vec3(0.032, 0.056, 0.095) * max(0.0, nw.y) * (0.7 + 0.4 * dampStreak);
        }

        float dist = distance(cameraPosition, vP);
        float fog = smoothstep(uIsActor > 0.5 ? 7.5 : 5.5, 42.0, dist);
        c = mix(c, uFogColor, fog * (uIsActor > 0.5 ? 0.40 : 0.88));

        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }
    `
  })
}

const actorToon = createToonMaterial(true)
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

const edgeKatana = createEdgeMaterial(0.62)

// 现代街区动态材质引用（用于音乐节拍微呼吸与副歌柔和联动）
const modernAccentIceMats = []
const modernAccentRoseMats = []
const modernWarmCoveMats = []
let alleyEnvMap = null
let architecturalNoiseTex = null

function getAlleyEnvMap() {
  if (alleyEnvMap) return alleyEnvMap
  try {
    const pmrem = new T.PMREMGenerator(renderer)
    const room = new RoomEnvironment()
    alleyEnvMap = pmrem.fromScene(room, 0.04).texture
    room.dispose()
    pmrem.dispose()
  } catch {
    alleyEnvMap = null
  }
  return alleyEnvMap
}

function getArchitecturalNoiseTex() {
  if (architecturalNoiseTex) return architecturalNoiseTex
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const ctx = c.getContext('2d')
  const img = ctx.createImageData(256, 256)
  for (let i = 0; i < img.data.length; i += 4) {
    // Subtle dark architectural concrete / damp micro-variation (roughness multiplier 0.72..1.0)
    const n = 188 + Math.floor(Math.random() * 64)
    img.data[i] = img.data[i + 1] = img.data[i + 2] = n
    img.data[i + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  // Soft vertical rain-damp streaks
  ctx.fillStyle = 'rgba(130, 130, 130, 0.16)'
  for (let k = 0; k < 24; k++) {
    ctx.fillRect((k * 37) % 256, 0, 3 + (k % 5), 256)
  }
  architecturalNoiseTex = new T.CanvasTexture(c)
  architecturalNoiseTex.wrapS = architecturalNoiseTex.wrapT = T.RepeatWrapping
  architecturalNoiseTex.repeat.set(4, 4)
  return architecturalNoiseTex
}

// 为现代东京商业街区精工 PBR 材质做暗夜雨景平衡校准（吸收强角色粉色轮廓光、突出石板冷调与暖橱窗层次）
function tuneModernAlleyMaterial(meshName, mat) {
  const env = getAlleyEnvMap()
  const noise = getArchitecturalNoiseTex()
  mat.fog = true

  if (meshName.includes('ConcreteDark')) {
    mat.color.setHex(0x161f30)
    mat.roughness = 0.62
    mat.metalness = 0.08
    mat.roughnessMap = noise
    if (env) { mat.envMap = env; mat.envMapIntensity = 0.24 }
  } else if (meshName.includes('ConcreteMid')) {
    mat.color.setHex(0x222f46)
    mat.roughness = 0.56
    mat.metalness = 0.12
    mat.roughnessMap = noise
    if (env) { mat.envMap = env; mat.envMapIntensity = 0.28 }
  } else if (meshName.includes('AnodizedMetal') || meshName.includes('SignFrame')) {
    mat.color.setHex(0x1b2638)
    mat.roughness = 0.30
    mat.metalness = 0.78
    if (env) { mat.envMap = env; mat.envMapIntensity = 0.55 }
  } else if (meshName.includes('BrushedSteel')) {
    mat.color.setHex(0x6e85a6)
    mat.roughness = 0.22
    mat.metalness = 0.88
    if (env) { mat.envMap = env; mat.envMapIntensity = 0.72 }
  } else if (meshName.includes('WarmWood')) {
    mat.color.setHex(0x4a2f22)
    mat.roughness = 0.52
    mat.metalness = 0.04
    mat.roughnessMap = noise
    if (env) { mat.envMap = env; mat.envMapIntensity = 0.22 }
  } else if (meshName.includes('WetGranite')) {
    mat.color.setHex(0x1b263a)
    mat.roughness = 0.46
    mat.metalness = 0.10
    mat.roughnessMap = noise
    if (env) { mat.envMap = env; mat.envMapIntensity = 0.44 }
  } else if (meshName.includes('SidewalkTile')) {
    mat.color.setHex(0x131d2e)
    mat.roughness = 0.50
    mat.metalness = 0.08
    mat.roughnessMap = noise
    if (env) { mat.envMap = env; mat.envMapIntensity = 0.34 }
  } else if (meshName.includes('DarkFoliage')) {
    mat.color.setHex(0x18382e)
    mat.roughness = 0.72
    mat.metalness = 0.0
  } else if (meshName.includes('FacadeGlass')) {
    mat.color.setHex(0x12263e)
    mat.roughness = 0.16
    mat.metalness = 0.14
    mat.transparent = true
    mat.opacity = 0.28
    mat.depthWrite = false
    if (env) { mat.envMap = env; mat.envMapIntensity = 0.65 }
  } else if (meshName.includes('RailGlass')) {
    mat.color.setHex(0x224368)
    mat.roughness = 0.28
    mat.metalness = 0.12
    mat.transparent = true
    mat.opacity = 0.32
    mat.depthWrite = false
    if (env) { mat.envMap = env; mat.envMapIntensity = 0.62 }
  } else if (meshName.includes('WarmInterior')) {
    mat.color.setHex(0x3a2a1e)
    mat.emissive.setHex(0xc98b52)
    mat.emissiveIntensity = 0.58
    mat.roughness = 0.78
    mat.metalness = 0.0
  } else if (meshName.includes('SoftWarmCove')) {
    mat.color.setHex(0xffe0b8)
    mat.emissive.setHex(0xf0b26e)
    mat.emissiveIntensity = 1.25
    mat.roughness = 0.35
    modernWarmCoveMats.push(mat)
  } else if (meshName.includes('CoolInterior')) {
    mat.color.setHex(0x19314c)
    mat.emissive.setHex(0x4a8ebd)
    mat.emissiveIntensity = 0.52
    mat.roughness = 0.68
    mat.metalness = 0.0
  } else if (meshName.includes('UpperWinWarm')) {
    mat.color.setHex(0x2b241d)
    mat.emissive.setHex(0xba8d5c)
    mat.emissiveIntensity = 0.42
    mat.roughness = 0.32
  } else if (meshName.includes('UpperWinCool')) {
    mat.color.setHex(0x172b42)
    mat.emissive.setHex(0x4882ad)
    mat.emissiveIntensity = 0.38
    mat.roughness = 0.32
  } else if (meshName.includes('UpperWinDark')) {
    mat.color.setHex(0x0b1526)
    mat.roughness = 0.12
    mat.metalness = 0.25
    if (env) { mat.envMap = env; mat.envMapIntensity = 0.68 }
  } else if (meshName.includes('AccentIce')) {
    mat.color.setHex(0x70cff8)
    mat.emissive.setHex(0x3cb2eb)
    mat.emissiveIntensity = 1.35
    modernAccentIceMats.push(mat)
  } else if (meshName.includes('AccentRose')) {
    mat.color.setHex(0xe87b9c)
    mat.emissive.setHex(0xd4507a)
    mat.emissiveIntensity = 1.15
    modernAccentRoseMats.push(mat)
  } else if (meshName.includes('LampGlow')) {
    mat.color.setHex(0xeef6ff)
    mat.emissive.setHex(0xcce4ff)
    mat.emissiveIntensity = 1.95
  }
  mat.needsUpdate = true
}

// 现代极简东京竖式灯箱招牌（精准嵌入 Blender SignFrame 正反面：|x|=2.96, y=5.05, j=1,3,5,7）
function buildModernBladeSigns(parent) {
  const wordsLeft  = ['渋谷雨夜', '深夜珈琲', '音律唱片', '現代画廊']
  const wordsRight = ['表参道', '雨夜書店', '光影茶房', '都市夜曲']
  const subLeft    = ['SHIBUYA', 'COFFEE', 'RECORDS', 'GALLERY']
  const subRight   = ['OMOTESANDO', 'BOOKS', 'LOUNGE', 'STUDIO']
  const planeGeo = new T.PlaneGeometry(0.60, 2.26)
  for (const side of [-1, 1]) {
    for (let idx = 0; idx < 4; idx++) {
      const j = idx * 2 + 1
      const zc = 4.0 - (j + 0.5) * 4.25
      const x = side * 2.96
      const warm = (j + (side < 0 ? 0 : 1)) % 2 === 1
      const word = side < 0 ? wordsLeft[idx] : wordsRight[idx]
      const sub = side < 0 ? subLeft[idx] : subRight[idx]
      const map = texture(512, (c, s) => {
        c.scale(3.6, 1)
        const w = s / 3.6
        // Frosted dark slate glass panel matching jiuhuweisi.com
        const g = c.createLinearGradient(0, 0, 0, s)
        g.addColorStop(0, warm ? '#1b141e' : '#0f1828')
        g.addColorStop(1, '#0b101b')
        c.fillStyle = g
        c.fillRect(0, 0, w, s)
        // Hairline architectural border
        c.strokeStyle = warm ? 'rgba(232,120,152,0.58)' : 'rgba(92,196,240,0.58)'
        c.lineWidth = 2.4
        c.strokeRect(8, 10, w - 16, s - 20)
        // Minimal top accent bar
        c.fillStyle = warm ? 'rgba(232,120,152,0.85)' : 'rgba(92,196,240,0.85)'
        c.fillRect(22, 26, w - 44, 4)
        // Crisp refined Japanese vertical lettering
        c.font = '700 66px "Yu Gothic","Hiragino Sans","Microsoft YaHei",sans-serif'
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.shadowColor = warm ? 'rgba(232,120,152,0.38)' : 'rgba(92,196,240,0.38)'
        c.shadowBlur = 7
        c.fillStyle = '#e6eef8'
        const chars = Array.from(word)
        const stepY = chars.length <= 3 ? 112 : 92
        const startY = chars.length <= 3 ? 128 : 102
        chars.forEach((ch, k) => c.fillText(ch, w * 0.5, startY + stepY * k))
        // Tiny restrained English subtitle at bottom
        c.shadowBlur = 0
        c.font = '600 15px "Inter",sans-serif'
        c.fillStyle = 'rgba(186,208,232,0.55)'
        c.fillText(sub, w * 0.5, s - 36)
      })
      const mat = new T.MeshBasicMaterial({ map, fog: true })
      const front = new T.Mesh(planeGeo, mat)
      front.position.set(x, 5.05, zc + 0.068)
      front.userData.modernSign = true
      parent.add(front)
      // Subtle ambient lamp halo around sign
      glow(parent, x, 5.05, zc + 0.14, warm ? 0xc4547c : 0x3f9fd0, 1.5, 2.7, 0.10)
    }
  }
  // Soft streetlamp pools high along the modern L-lamps (y=5.76)
  for (const side of [-1, 1]) {
    for (let j = 0; j < 8; j++) {
      if ((j + (side < 0 ? 0 : 1)) % 2 !== 0) continue
      const zc = 4.0 - (j + 0.5) * 4.25 + 1.85
      glow(parent, side * 2.15, 5.74, zc, 0xa8d4f8, 1.65, 1.15, 0.14)
    }
  }
}

export async function load() {
  const loader = new GLTFLoader()
  const [sword, alleyGlb] = await Promise.all([
    loader.loadAsync((import.meta.env.BASE_URL || './') + 'models/katana.glb'),
    loader.loadAsync((import.meta.env.BASE_URL || './') + 'models/modern-alley.glb')
  ])
  for (const mesh of [...sword.scene.children]) {
    const light = mesh.name.endsWith('Light')
    mesh.material = light ? katanaLit : actorToon
    blade.add(mesh)
    if (!light) {
      addOutlineNormals(mesh.geometry)
      const outline = new T.Mesh(mesh.geometry, edgeKatana)
      outline.name = mesh.name + 'Outline'
      mesh.add(outline)
    }
  }
  const alleyRoot = alleyGlb.scene
  alleyRoot.name = 'ModernAlleyRoot'
  alleyRoot.traverse(o => {
    if (!o.isMesh) return
    o.castShadow = false
    o.receiveShadow = false
    o.matrixAutoUpdate = false
    o.updateMatrix()
    const mats = Array.isArray(o.material) ? o.material : [o.material]
    for (const m of mats) {
      if (m && m.isMeshStandardMaterial) tuneModernAlleyMaterial(o.name, m)
      // Keep matte facades in shadow, preserving neon and wet reflections.
      if (m?.isMeshStandardMaterial && !m.transparent && !m.emissive.getHex()) {
        m.color.multiplyScalar(.66)
        m.envMapIntensity *= .72
      }
    }
  })
  street.add(alleyRoot)
  buildModernBladeSigns(street)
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

const magenta = 0xff0d54

// 克制收敛的巷尾冷灰蓝雨雾微光（消除原本刺眼亮青光斑）
const alleyGlows = [
  glow(scene, 0, 2.0, -26, 0x1b3352, 22, 18, 0.16),
  glow(scene, 0, 1.6, -17, 0x26486e, 11, 9, 0.12),
  glow(scene, 0, 0.8, -12, 0x2a527a, 8.5, 3.6, 0.08)
]

// 赛道外缘极克制低矮微光律动细灯条（仅贴近路面作为节奏氛围，绝不抢谱面与音符视觉焦点）
const EQ_PER_SIDE = 16
const eqCount = EQ_PER_SIDE * 2
const eqGeo = new T.BoxGeometry(0.042, 1.0, 0.28)
eqGeo.translate(0, 0.5, 0)
const eqMat = new T.MeshBasicMaterial({
  color: 0xffffff,
  transparent: true,
  opacity: 0.28,
  depthWrite: false,
  blending: T.AdditiveBlending
})
const eqBars = new T.InstancedMesh(eqGeo, eqMat, eqCount)
eqBars.frustumCulled = false
eqBars.renderOrder = 9
const _eqDummy = new T.Object3D()
const _eqCol = new T.Color()
for (let i = 0; i < eqCount; i++) {
  const isRight = i >= EQ_PER_SIDE
  const idx = i % EQ_PER_SIDE
  _eqDummy.position.set(isRight ? 2.24 : -2.24, 0.15, 0.4 - idx * 1.45)
  _eqDummy.scale.set(1, 0.12, 1)
  _eqDummy.updateMatrix()
  eqBars.setMatrixAt(i, _eqDummy.matrix)
  _eqCol.setHex(isRight ? 0x9b6692 : 0x3b9fd4).lerp(new T.Color(0x6c82b8), (idx % 4) * 0.18)
  eqBars.setColorAt(i, _eqCol)
}
eqBars.instanceMatrix.needsUpdate = true
if (eqBars.instanceColor) eqBars.instanceColor.needsUpdate = true
scene.add(eqBars)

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
      // 菲涅尔反射权重 + 柏油路微粒质感 + 轻量程序化霓虹倒影条纹（即使手机关掉二遍镜面依然炫酷！）
      vec3 viewDir = normalize(cameraPosition - vWorldPos);
      float fresnel = pow(1.0 - clamp(viewDir.y, 0.0, 1.0), 3.0);
      float grain = hash21(floor(gl_FragCoord.xy)) * 0.45 + 0.55;
      vec3 asphalt = vec3(0.006, 0.013, 0.036) * grain * (1.0 - puddle * 0.35);

      float reflectMix = clamp(0.24 + 0.52 * puddle + 0.28 * fresnel, 0.18, 0.88);
      vec3 col = asphalt + ref * reflectMix;
      vec3 tint = .62*mix(uCool,uWarm,step(0.,vWorldPos.x));
      // Keep the animated neon reflections & streaks vibrant outside the playable strip.
      float rim = smoothstep(2.04,2.24,abs(vWorldPos.x));
      float streak = max(0.,1.-abs(fract((vWorldPos.z-uScroll)*.1176)-.5)*4.2);
      float streak2 = max(0.,1.-abs(fract((vWorldPos.z-uScroll)*.235+.3)-.5)*5.5);
      col += rim * tint * (0.20 + 0.36 * puddle) * (0.45 + 0.55 * streak * streak + 0.30 * streak2);
      col += rim*uChorus*(ref*.58+tint*(.22+.38*puddle+.52*streak*streak));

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
const _origRoadBeforeRender = road.onBeforeRender
let _mirrorEnabled = true
road.onBeforeRender = function(...args) {
  if (_mirrorEnabled) _origRoadBeforeRender.apply(this, args)
}
export function setMirrorEnabled(on) { _mirrorEnabled = !!on }
scene.add(road)

// 纯 GPU 顶点着色器双层景深斜雨幕（0 CPU 顶点遍历与 VBO 帧上传，稳跑 120Hz）
function buildRainLayer(count, zMin, zMax, xSpread, lenMin, lenMax, opacity, magentaRatio, baseSpeed) {
  const pos = new Float32Array(count * 6)
  const col = new Float32Array(count * 6)
  const tip = new Float32Array(count * 2)
  const c = new T.Color()
  for (let i = 0; i < count; i++) {
    const j = i * 6
    const x = Math.random() * xSpread * 2 - xSpread
    const y = Math.random() * 8.9
    const z = zMin + Math.random() * (zMax - zMin)
    const len = lenMin + Math.random() * (lenMax - lenMin)
    pos[j] = x; pos[j + 1] = y; pos[j + 2] = z
    pos[j + 3] = x; pos[j + 4] = y; pos[j + 5] = z
    tip[i * 2] = 0
    tip[i * 2 + 1] = len

    const isPink = x > 0.3 && Math.random() < magentaRatio
    c.setHex(isPink ? 0xc2b6dc : 0xb6d2ea)
    col[j] = c.r; col[j + 1] = c.g; col[j + 2] = c.b
    col[j + 3] = c.r * 0.45; col[j + 4] = c.g * 0.45; col[j + 5] = c.b * 0.45
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(pos, 3))
  geo.setAttribute('color', new T.BufferAttribute(col, 3))
  geo.setAttribute('aLen', new T.BufferAttribute(tip, 1))
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: {
      uFall: { value: 0 },
      uOpacity: { value: opacity },
      uTint: { value: new T.Color(0xffffff) }
    },
    vertexShader: `
      attribute vec3 color;
      attribute float aLen;
      uniform float uFall;
      varying vec3 vCol;
      void main() {
        float yBase = mod(position.y - uFall, 8.9) - 0.1;
        float xShift = (yBase - position.y) * 0.12;
        vec3 p = vec3(position.x + xShift + aLen * 0.12, yBase + aLen, position.z);
        vCol = color;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform vec3 uTint;
      varying vec3 vCol;
      void main() {
        gl_FragColor = vec4(vCol * uTint, uOpacity);
      }
    `
  })
  const lines = new T.LineSegments(geo, mat)
  lines.frustumCulled = false
  scene.add(lines)
  return { geo, mat, baseSpeed }
}

const rainNear = buildRainLayer(900, -7.5, 4.2, 4.6, 0.14, 0.32, 0.42, 0.24, 11.8)
const rainFar = buildRainLayer(1100, -24, -5.5, 5.2, 0.09, 0.22, 0.22, 0.16, 8.2)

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
  rainNear.mat.uniforms.uTint.value.setHex(0xffffff).lerp(u.uCool.value,.42*level)
  rainFar.mat.uniforms.uTint.value.setHex(0xffffff).lerp(u.uWarm.value,.52*level)
  skyMat.uniforms.uFever.value = level
  // Sync subtle arch strips & modern street accent trims softly to character theme palette during chorus
  for (const m of modernAccentIceMats) m.emissive.setHex(0x3cb2eb).lerp(u.uCool.value, 0.35 * level)
  for (const m of modernAccentRoseMats) m.emissive.setHex(0xd4507a).lerp(u.uWarm.value, 0.35 * level)
}
let eqBarsEnabled = true
let currentQualityTier = 'high'
export function rainBudget(tier){
  // Supports both boolean (legacy lowQuality) and string ('low' | 'medium' | 'high')
  const isLow = tier === true || tier === 'low'
  const isMed = tier === 'medium'
  currentQualityTier = isLow ? 'low' : isMed ? 'medium' : 'high'
  // 仅高画质启用 4-tap 路面模糊，中/低画质直出清爽反射显著减负 GPU
  road.material.uniforms.uPolish.value = currentQualityTier === 'high' ? 1 : 0
  rainNear.geo.setDrawRange(0, isLow ? 520 : isMed ? 1000 : 1800)
  rainFar.geo.setDrawRange(0, isLow ? 640 : isMed ? 1000 : 2200)
  rings.count = isLow ? 16 : isMed ? 36 : ringCount
  eqBarsEnabled = !isLow
  if (!eqBarsEnabled) eqBars.visible = false
  road.getRenderTarget().setSize(
    isLow ? 288 : isMed ? 448 : innerWidth < 700 ? 512 : 768,
    isLow ? 224 : isMed ? 352 : innerWidth < 700 ? 416 : 512
  )
}

export function weather(dt, t, intensity=0) {
  fxUniforms.uTime.value = t
  rainNear.mat.uniforms.uFall.value = (rainNear.mat.uniforms.uFall.value + dt * rainNear.baseSpeed * (1 + .27 * intensity)) % 8.9
  rainFar.mat.uniforms.uFall.value = (rainFar.mat.uniforms.uFall.value + dt * rainFar.baseSpeed * (1 + .18 * intensity)) % 8.9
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
  const tiles=[street,street.clone(),street.clone()]
  road.getReflectionCamera(camera).layers.set(2)
  for (const tile of tiles) tile.traverse(o=>{
    if (o.isMesh && !o.name.includes('FacadeGlass') && !o.name.includes('RailGlass')) o.layers.enable(2)
  })
  sky.layers.enable(2)
  const bladeLights=blade.children.filter(m=>m.isSprite)
  bladeLights.forEach((s,i)=>{if(i%3!==0 && i!==20)s.visible=false;else s.scale.multiplyScalar(1.45)})
  // Optical zoom on scenery in camera space. Never transform the playfield.
  const scenery=new T.Group(), lens=new T.Matrix4()
  scenery.matrixAutoUpdate=false
  scenery.add(...tiles)
  scene.add(scenery)
  return (distance,energy,running,intensity,breath)=>{
    scenery.matrix.copy(camera.matrixWorld).multiply(lens.makeScale(1+breath,1+breath,1)).multiply(camera.matrixWorldInverse)
    scenery.matrixWorldNeedsUpdate=true
    road.material.uniforms.uChorus.value=intensity
    pulse.value=energy
    street.position.z=distance%34
    for(let i=1;i<3;i++){
      // The second tile extends into the lobby mist; medium/low skips the 3rd clone during gameplay.
      tiles[i].visible=i===1 || (currentQualityTier === 'high' && running && street.position.z>22)
      tiles[i].position.z=street.position.z-i*34
    }
    // Gentle musical breathing on modern architectural accents (restrained so track notes always pop!)
    {
      const iceE = 1.38 + energy * 0.37 + intensity * 0.65
      const roseE = 1.18 + energy * 0.32 + intensity * 0.56
      const coveE = 1.15 + energy * 0.16 + intensity * 0.22
      for (const m of modernAccentIceMats) m.emissiveIntensity = iceE
      for (const m of modernAccentRoseMats) m.emissiveIntensity = roseE
      for (const m of modernWarmCoveMats) m.emissiveIntensity = coveE
    }
    road.material.uniforms.uScroll.value=distance
    road.material.uniforms.uTime.value=fxUniforms.uTime.value
    skyMat.uniforms.uPulse.value = energy
    // Update subtle low-profile track-edge equalizer ticks (never steals focus from notes)
    eqBars.visible = eqBarsEnabled && running
    if (eqBars.visible) {
      const tNow = fxUniforms.uTime.value
      const baseOp = 0.18 + 0.14 * energy + 0.10 * intensity
      eqMat.opacity = Math.min(0.42, baseOp)
      for (let i = 0; i < eqCount; i++) {
        const isRight = i >= EQ_PER_SIDE
        const idx = i % EQ_PER_SIDE
        const wave = 0.5 + 0.5 * Math.sin(tNow * 6.0 - idx * 0.62 + (isRight ? 1.4 : 0))
        const wave2 = 0.5 + 0.5 * Math.cos(tNow * 3.5 + idx * 0.95)
        const h = 0.08 + (0.14 + 0.22 * energy + 0.20 * intensity) * (0.35 + 0.45 * wave + 0.20 * wave2)
        _eqDummy.position.set(isRight ? 2.24 : -2.24, 0.15, 0.4 - idx * 1.45)
        _eqDummy.scale.set(1, h, 1)
        _eqDummy.updateMatrix()
        eqBars.setMatrixAt(i, _eqDummy.matrix)
      }
      eqBars.instanceMatrix.needsUpdate = true
    }
  }
}
