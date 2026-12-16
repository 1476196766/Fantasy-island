/**
 * ============================================================
 *  奇幻岛屿 · 海洋场景
 *  晴天天空 + 热带海面（water.js）+ 水下沙洲 / 珊瑚礁 / 海草
 *  度假沙滩岛（沙滩、湿沙带、浪花线、椰林、木栈桥、商店）
 * ============================================================
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OCEAN, SKY, SEA, ISLAND } from './config.js'
import { rand, randInt, pick, makeSandTexture, clamp } from './utils.js'
import { createSea, createSeabedMaterial, createShoal, getWaveHeight, setStormK as setWaterStorm } from './water.js'
import {
  thunder, setRainLevel, unlockAudio, tsunamiRoar,
  startAmbience, setStormAudio, setWaveLevel, gullCry, gullCrySad, whaleSong, waveCrash,
  audioDebug,
} from './audio.js'
import { createShellField } from './shells.js'
import { createPebbleField, createCoralStickField, createCrabField } from './beachProps.js'
import { BOAT_LEN, BOAT_HALF_W } from './boat.js'
import { makePalm, makeSeagrassGeo, makeKelpGeo, getPalmMaterial, getBroadleafMaterial } from './flora.js'
import { createShopVilla } from './villa.js'
import { dressCoast } from './coastModels.js'
import { reef } from './reef.js'
import { createHomeIsland, HOME } from './homeIsland.js'
import { PinkOctopus } from './creatures.js'

/** 生成柔和光斑纹理 */
function makeGlowTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.35, 'rgba(255,255,255,0.45)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  const tex = new THREE.CanvasTexture(c)
  tex.needsUpdate = true
  return tex
}

/** 柔边云朵贴图：底部带淡蓝阴影、上层亮白蓬松团，看起来有体积 */
function makeCloudTexture(variant = 0) {
  const W = 512
  const H = 256
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')
  ctx.clearRect(0, 0, W, H)

  // 云团布局：中间大、两侧收小，整体宽扁（积云）
  const puffs = []
  const n = 16 + variant * 4
  for (let i = 0; i < n; i++) {
    const t = i / n
    const x = 70 + t * (W - 140) + rand(-26, 26)
    // 中间高、两端低
    const arch = Math.sin(t * Math.PI)
    const y = H * 0.62 - arch * rand(28, 78) + rand(-10, 10)
    const r = rand(26, 46) + arch * rand(18, 42)
    puffs.push({ x, y, r })
  }

  // 1) 底部阴影（偏冷灰蓝，压住云底）
  for (const p of puffs) {
    const g = ctx.createRadialGradient(p.x, p.y + p.r * 0.34, 0, p.x, p.y + p.r * 0.34, p.r * 1.02)
    g.addColorStop(0, `rgba(176,198,220,${rand(0.16, 0.30)})`)
    g.addColorStop(0.6, `rgba(190,210,230,${rand(0.06, 0.14)})`)
    g.addColorStop(1, 'rgba(200,220,240,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(p.x, p.y + p.r * 0.34, p.r * 1.02, 0, Math.PI * 2)
    ctx.fill()
  }
  // 2) 主体白团
  for (const p of puffs) {
    const g = ctx.createRadialGradient(p.x, p.y - p.r * 0.14, 0, p.x, p.y - p.r * 0.14, p.r)
    g.addColorStop(0, `rgba(255,255,255,${rand(0.55, 0.85)})`)
    g.addColorStop(0.55, `rgba(252,254,255,${rand(0.26, 0.5)})`)
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(p.x, p.y - p.r * 0.14, p.r, 0, Math.PI * 2)
    ctx.fill()
  }
  // 3) 顶部受光高光
  for (const p of puffs) {
    if (Math.random() < 0.5) continue
    const g = ctx.createRadialGradient(p.x, p.y - p.r * 0.42, 0, p.x, p.y - p.r * 0.42, p.r * 0.6)
    g.addColorStop(0, 'rgba(255,255,255,0.72)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(p.x, p.y - p.r * 0.42, p.r * 0.6, 0, Math.PI * 2)
    ctx.fill()
  }

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

/** 包装 GLTFLoader.load 为 Promise */
function loadGLB(loader, url) {
  return new Promise((resolve, reject) => {
    loader.load(url, resolve, undefined, reject)
  })
}

/**
 * 创建整个海洋世界
 */
export function createOcean(scene) {
  // 岛上商店位置（GLB 加载后写入，engine 通过 shopPos getter 读取）
  let shopPosOut = null
  // 商店别墅的矩形占地（人物步行时用来挡墙，避免穿模）
  let shopBoxOut = null
  const coastProps = []
  let coastShop = null, homeIsland = null
  // 石子小路中线（[x, z] 点列），椰树 / 遮阳伞布置时要避开
  let pathXZ = null
  function distToPathPt(x, z) {
    if (!pathXZ) return Infinity
    let best = Infinity
    for (let i = 0; i < pathXZ.length - 1; i++) {
      const ax = pathXZ[i][0], az = pathXZ[i][1]
      const bx = pathXZ[i + 1][0], bz = pathXZ[i + 1][1]
      const vx = bx - ax, vz = bz - az
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)))
      best = Math.min(best, Math.hypot(x - (ax + vx * t), z - (az + vz * t)))
    }
    return best
  }

  // 太阳方位（必须在太阳/灯光创建前声明：初始化阶段就要摆好，否则会滞留在原点挡住视野）
  const sunDirV = new THREE.Vector3(0.16, 0.92, -0.44).normalize()
  let lastDayF = 1
  let lastNightK = 0
  let lastLowSun = 0

  // ==================== 天空穹顶 ====================
  const skyUniforms = {
    uDayTop: { value: new THREE.Color(SKY.dayTop) },
    uDayHorizon: { value: new THREE.Color(SKY.dayHorizon) },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color('#fff6d8') },
  }
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1100, 40, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uDayTop;
        uniform vec3 uDayHorizon;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        varying vec3 vWorldPos;

        void main() {
          vec3 dir = normalize(vWorldPos - cameraPosition);
          float h = clamp(dir.y, 0.0, 1.0);
          // 天顶 → 地平线：三段式渐变，越靠海平线越亮（水汽散射）
          vec3 col = mix(uDayHorizon, uDayTop, pow(h, 0.34));
          // 只在紧贴海平线的一层保留水汽白，天空上方才够蓝
          col = mix(col, uDayHorizon * 1.03, pow(1.0 - h, 16.0) * 0.92);
          // 太阳光晕
          float s = max(dot(dir, uSunDir), 0.0);
          col += uSunColor * (pow(s, 340.0) * 3.4 + pow(s, 24.0) * 0.28 + pow(s, 5.0) * 0.06);
          // 轻微色散抖动，消除渐变色带
          col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.006;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  )
  sky.frustumCulled = false
  scene.add(sky)

  // ==================== 太阳 ====================
  const sunMesh = new THREE.Mesh(
    new THREE.SphereGeometry(9, 20, 14),
    new THREE.MeshBasicMaterial({ color: 0xfffbe8, fog: false })
  )
  scene.add(sunMesh)
  const sunGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: makeGlowTexture(),
      color: 0xfff3c8,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  )
  sunGlow.scale.setScalar(170)
  scene.add(sunGlow)

  // ==================== 云（柔边贴图板，多种形状 / 高度 / 远近） ====================
  const cloudTextures = [makeCloudTexture(0), makeCloudTexture(1), makeCloudTexture(2)]
  const clouds = []
  const CLOUD_COUNT = 34
  for (let i = 0; i < CLOUD_COUNT; i++) {
    const mat = new THREE.SpriteMaterial({
      map: pick(cloudTextures),
      transparent: true,
      opacity: rand(0.42, 0.86),
      depthWrite: false,
      fog: false,
      // 越远的云越淡，天空才有纵深
    })
    // 交给 objectShaders.js：云的专属着色器（边缘极缓慢地翻滚）
    mat.userData.oshKind = 'cloud'
    const sp = new THREE.Sprite(mat)
    const a = rand(Math.PI * 2)
    const r = rand(180, 900)
    // 高低错落：低云大片、高云细长
    const y = rand(90, 330)
    sp.position.set(Math.cos(a) * r, y, Math.sin(a) * r)
    const s = rand(110, 300) * (y > 230 ? 1.25 : 1)
    sp.scale.set(s, s * rand(0.34, 0.52), 1)
    sp.userData = {
      speed: rand(1.2, 5.0),
      baseOpacity: mat.opacity,
      bob: rand(0, Math.PI * 2),
      baseY: y,
    }
    scene.add(sp)
    clouds.push(sp)
  }

  // ==================== 风暴云穹（海啸前压到头顶的乌云） ====================
  /* 34 片云 sprite 只够晴天点缀：它们又薄又散，风暴时只是「变灰」，
     天空还是亮的，压不出「天要塌下来」的感觉。
     这里再包一层半球形云壳，用 5 层 fbm 噪声画出翻滚的云团，
     强度跟着 stormK 淡入 —— 乌云从头顶一路堆到海平线，
     闪电时整片云层从内部透亮。 */
  const canopyUniforms = {
    uTime: { value: 0 },
    uStorm: { value: 0 },
    uFlash: { value: 0 },
  }
  const stormCanopy = new THREE.Mesh(
    new THREE.SphereGeometry(900, 56, 30, 0, Math.PI * 2, 0, Math.PI * 0.60),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: canopyUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uStorm;
        uniform float uFlash;
        varying vec3 vDir;

        float hash31(vec3 p) {
          p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }
        // 三维值噪声：直接在球面方向上采样，云团才是「团」而不是被
        // 平面投影拉成的一条条横带（视线接近水平时平面投影会拉爆）
        float noise3(vec3 x) {
          vec3 i = floor(x), f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(hash31(i + vec3(0.0, 0.0, 0.0)), hash31(i + vec3(1.0, 0.0, 0.0)), f.x),
                mix(hash31(i + vec3(0.0, 1.0, 0.0)), hash31(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
            mix(mix(hash31(i + vec3(0.0, 0.0, 1.0)), hash31(i + vec3(1.0, 0.0, 1.0)), f.x),
                mix(hash31(i + vec3(0.0, 1.0, 1.0)), hash31(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
            f.z);
        }
        float fbm3(vec3 p) {
          float v = 0.0, a = 0.5;
          for (int i = 0; i < 3; i++) { v += a * noise3(p); p *= 2.07; a *= 0.5; }
          return v / 0.875;
        }

        void main() {
          vec3 d = normalize(vDir);
          float t = uTime;
          vec3 sp = d * 2.6;
          // 慢的一层是整片云墙，快的一层只算一次噪声做翻滚的细节
          //（全屏 3D 噪声很吃填充率，细节层不再叠 fbm）
          float n1 = fbm3(sp + vec3(t * 0.013, t * 0.004, t * 0.009));
          float n2 = noise3(sp * 5.2 - vec3(t * 0.026, -t * 0.009, t * 0.019));
          float dens = n1 * 0.78 + n2 * 0.22;

          /* fbm 的值集中在 0.42~0.60，阈值必须落在这个区间里，
             否则 smoothstep 恒为 0，云整片消失。 */
          float cover = mix(0.38, 0.475, uStorm);
          float a = smoothstep(cover - 0.07, cover + 0.07, dens);
          // 再叠一层大尺度的「云墙」：头顶要连成片，而不是碎棉絮
          float wall = smoothstep(0.42, 0.58, n1) * uStorm;
          a = clamp(a * 1.45 + wall * 0.50, 0.0, 1.0);
          // 贴近海平线淡出，避免看出半球的边缘；抬头看时云更厚
          a *= smoothstep(0.0, 0.15, d.y);
          a *= 0.72 + 0.28 * smoothstep(0.10, 0.80, d.y);
          a *= uStorm;

          // 云底颜色：薄处透出铅灰，厚处压到近黑
          vec3 thin  = vec3(0.19, 0.195, 0.215);
          vec3 thick = vec3(0.032, 0.034, 0.040);
          vec3 col = mix(thin, thick, smoothstep(0.35, 0.72, dens));
          col *= 0.78 + 0.40 * n2;            // 云团自身的明暗起伏

          // 闪电：整片云被从内部点亮，云厚的地方透光更强
          float lit = uFlash * (0.30 + 0.95 * smoothstep(0.38, 0.80, dens));
          col += vec3(0.60, 0.72, 0.94) * lit;

          gl_FragColor = vec4(col, a);
        }
      `,
    })
  )
  stormCanopy.frustumCulled = false
  stormCanopy.renderOrder = 1        // 画在天空穹顶之后、其他物体之前
  stormCanopy.visible = false
  scene.add(stormCanopy)

  // ==================== 主光照（晴天热带正午） ====================
  // 太阳主光：偏暖白，负责珊瑚/船体/棕榈的明暗与投影
  const sunLight = new THREE.DirectionalLight(0xfff3d6, 3.1)
  sunLight.position.set(60, 90, -40)
  scene.add(sunLight)

  // 天空半球光：上方海蓝、下方沙色反射，让暗部有色彩而不是死黑
  const hemi = new THREE.HemisphereLight(0xbfe8ff, 0xe8d7a8, 0.85)
  scene.add(hemi)

  // 冷色补光（来自海面方向的反射）
  const fill = new THREE.DirectionalLight(0x9fdcff, 0.5)
  fill.position.set(-50, 24, -30)
  scene.add(fill)

  // 环境底光，避免阴影里出现纯黑
  const amb = new THREE.AmbientLight(0xa8d8f0, 0.42)
  scene.add(amb)

  // 沙底反弹光（自下而上的暖色，模拟浅滩沙地反光）
  const bounce = new THREE.DirectionalLight(0xffe9c4, 0.5)
  bounce.position.set(10, -30, 25)
  scene.add(bounce)

  // 大气雾：远处珊瑚与海面自然融入海平线（仅影响受光材质）
  scene.fog = new THREE.Fog(new THREE.Color(SEA.horizon), OCEAN.fogNear, OCEAN.fogFar)

  // ==================== 星空 / 月亮 ====================
  const starGeo = (() => {
    const N = 900
    const pos = new Float32Array(N * 3)
    for (let i = 0; i < N; i++) {
      // 只在地平线以上撒星，避免海面以下出现亮点
      const u = Math.random()
      const y = 0.06 + u * 0.94
      const r = Math.sqrt(Math.max(0, 1 - y * y))
      const a = Math.random() * Math.PI * 2
      const R = 1000
      pos[i * 3] = Math.cos(a) * r * R
      pos[i * 3 + 1] = y * R
      pos[i * 3 + 2] = Math.sin(a) * r * R
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    return g
  })()
  const starMat = new THREE.PointsMaterial({
    color: 0xffffff, size: 2.6, sizeAttenuation: false,
    transparent: true, opacity: 0, depthWrite: false, fog: false,
    blending: THREE.AdditiveBlending,
  })
  // 交给 objectShaders.js：星星的专属着色器（每颗星独立相位闪烁）
  starMat.userData.oshKind = 'star'
  const stars = new THREE.Points(starGeo, starMat)
  stars.frustumCulled = false
  scene.add(stars)

  const moonMesh = new THREE.Mesh(
    new THREE.SphereGeometry(11, 20, 14),
    new THREE.MeshBasicMaterial({ color: 0xf2f6ff, fog: false })
  )
  scene.add(moonMesh)
  const moonGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture(), color: 0xdce8ff, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  }))
  moonGlow.scale.setScalar(150)
  scene.add(moonGlow)

  // ----- 昼夜配色表 -----
  const C = {
    dayTop: new THREE.Color('#0f66b8'),
    dayHor: new THREE.Color('#bfe7f2'),
    duskTop: new THREE.Color('#3c3a86'),
    duskHor: new THREE.Color('#ff8a4e'),
    nightTop: new THREE.Color('#050a1e'),
    nightHor: new THREE.Color('#152241'),
    sunDay: new THREE.Color('#fff6d8'),
    sunDusk: new THREE.Color('#ff9c50'),
    moon: new THREE.Color('#9fb8e8'),
    fogDay: new THREE.Color(SEA.horizon),
    fogDusk: new THREE.Color('#e9a074'),
    fogNight: new THREE.Color('#101c34'),
  }
  const _c1 = new THREE.Color()
  const _c2 = new THREE.Color()
  const _c3 = new THREE.Color()

  // ==================== 风暴 / 海啸 ====================
  let stormK = 0            // 0 晴 → 1 末日风暴
  let stormTarget = 0
  let flashK = 0            // 闪电照亮系数（衰减）
  let boltTimer = 2.5
  let bolt = null           // 闪电管道 mesh
  let boltT = 0
  let chainT = 0            // 连锁闪电的延迟
  let rain = null           // 暴雨粒子
  let rainVel = null
  let waveWall = null       // 海啸巨浪墙
  let waveWallT = -1

  // 环境音调度（海鸥 / 鲸鱼 / 巨浪 / 雨声）
  let gullTimer = 3.5
  let whaleTimer = 18
  let stormAudioAcc = 0
  let crashTimer = 2.4
  const moonDirV = new THREE.Vector3(0.4, 0.8, -0.45).normalize()

  /**
   * 应用昼夜状态
   * @param {number} k 0~1 的一整天进度（0.8 天黑 → 1.0 天亮）
   * 白天 120s / 夜晚 30s：太阳用非匀速相位穿越地平线，保证循环处不跳变
   */
  function applyCycle(k) {
    const kk = ((k % 1) + 1) % 1
    // 相位：白天走完半个周期（0→0.5），夜晚压缩在剩下 20% 时间里走完（0.5→1）
    const w = kk <= 0.8 ? kk * 0.625 : 0.5 + (kk - 0.8) * 2.5
    const ang = w * Math.PI * 2
    const elev = Math.sin(ang)                 // >0 白天
    const az = Math.cos(ang)                   // 日出在 +x，日落在 -x

    const dayF = clamp((elev + 0.04) / 0.34, 0, 1)
    const nightK = clamp(-elev / 0.28, 0, 1)
    // 低日照（日出/日落）强度：靠近地平线时最大
    const lowSun = clamp(1 - Math.abs(elev) / 0.30, 0, 1) * clamp((elev + 0.10) / 0.14, 0, 1)
    lastDayF = dayF
    lastNightK = nightK
    homeIsland?.villa?.group.userData.building?.setNight(nightK)
    coastShop?.userData.building?.setNight(nightK)
    lastLowSun = lowSun

    // 太阳方位：拉扁一点，让它在岛正上方的天幕里横移
    sunDirV.set(az * 0.82 + 0.08, elev, -0.42).normalize()
    sunMesh.position.copy(sunDirV).multiplyScalar(960)
    sunGlow.position.copy(sunDirV).multiplyScalar(950)
    const sunUp = elev > -0.02
    sunMesh.visible = sunUp
    sunGlow.visible = sunUp
    sunGlow.scale.setScalar(170 + lowSun * 120)
    sunMesh.material.color.copy(C.sunDay).lerp(C.sunDusk, lowSun)

    // 月亮：太阳的对面
    moonDirV.set(-az * 0.6 - 0.1, Math.max(0.22, -elev * 0.9 + 0.2), -0.45).normalize()
    moonMesh.position.copy(moonDirV).multiplyScalar(930)
    moonGlow.position.copy(moonDirV).multiplyScalar(920)
    const moonVis = nightK > 0.02
    moonMesh.visible = moonVis
    moonGlow.visible = moonVis
    moonGlow.material.opacity = nightK * 0.75

    // 星空
    starMat.opacity = Math.pow(nightK, 0.7) * 0.95
    stars.visible = nightK > 0.02
    stars.position.set(sky.position.x, 0, sky.position.z)

    // 天空颜色：白天 → 火烧云 → 夜空
    const duskK = lowSun * clamp(1 - nightK * 1.4, 0, 1)
    _c1.copy(C.dayTop).lerp(C.duskTop, duskK).lerp(C.nightTop, nightK)
    _c2.copy(C.dayHor).lerp(C.duskHor, duskK).lerp(C.nightHor, nightK)
    skyUniforms.uDayTop.value.copy(_c1)
    skyUniforms.uDayHorizon.value.copy(_c2)
    // 太阳光晕颜色跟着偏橙
    skyUniforms.uSunColor.value.copy(C.sunDay).lerp(C.sunDusk, lowSun)
    skyUniforms.uSunDir.value.copy(sunDirV)

    // 主光：白天太阳 / 夜晚月光（夜间也保留足够亮度，保证场景清晰可见）
    const lightDir = elev > 0.02 ? sunDirV : moonDirV
    sunLight.position.copy(lightDir).multiplyScalar(120)
    _c3.copy(C.sunDay).lerp(C.sunDusk, lowSun).lerp(C.moon, nightK)
    sunLight.color.copy(_c3)
    sunLight.intensity = 0.55 + dayF * 2.55 - lowSun * 0.55 + nightK * 0.45

    // 天光和海面反光分开调，保留夜间能见度与黄昏暖色轮廓。
    hemi.intensity = 0.69 + dayF * 0.48
    hemi.color.setHex(0xbde6ff).lerp(_c1.setHex(0x506ba5), nightK)
    hemi.groundColor.setHex(0x87c9c7).lerp(_c2.setHex(0x203750), nightK)
    fill.intensity = 0.32 + dayF * 0.17
    amb.intensity = 0.28 + dayF * 0.06
    bounce.color.setHex(0xffedcf).lerp(_c1.setHex(0xffa570), duskK).lerp(C.moon, nightK)
    bounce.intensity = 0.24 + dayF * 0.16 + duskK * 0.32
    floorLight.intensity = 1.1 + dayF * 0.8
    floorFill.intensity = 0.7 + dayF * 0.4

    // 雾：夜里压深压冷，否则远处会泛白
    scene.fog.color.copy(C.fogDay).lerp(C.fogDusk, duskK).lerp(C.fogNight, nightK)

    // 海面 / 海底
    sea.setNight(nightK)
    seabedMat.uniforms.uLight.value = 0.62 * (1 - nightK * 0.3)
    // 焦散是阳光在水底的亮带，夜里要淡出，否则会像一条条发光白线
    seabedMat.uniforms.uCaustic.value.set(SEA.caustic).multiplyScalar(Math.max(0, 1 - nightK))

    // 云：白天纯白、火烧云橘红、夜里压成灰蓝
    const cloudTint = new THREE.Color('#ffffff')
      .lerp(new THREE.Color('#ff9a5c'), lowSun * 0.95)
      .lerp(new THREE.Color('#2b3a58'), nightK * 0.85)
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i]
      c.material.color.copy(cloudTint)
      c.material.opacity = c.userData.baseOpacity * (1 - nightK * 0.45)
    }
    // 火烧云：低空的云再多染一层橙红
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i]
      if (c.userData.baseY < 210) {
        c.material.color.lerp(new THREE.Color('#ff6a3a'), lowSun * 0.55)
      }
    }

    // ---------- 风暴（海啸）：乌云蔽日、天色铅灰 ----------
    // 注意：暴雨天也要保证「看得清」——压暗与起雾都要留有余地，
    // 否则玩家视野一片糊，分不清岛和船。所以这里比纯末日风更亮一档。
    if (stormK > 0.001) {
      const s = stormK
      sunLight.intensity *= 1 - s * 0.68
      hemi.intensity *= 1 - s * 0.34
      amb.intensity *= 1 - s * 0.24
      fill.intensity *= 1 - s * 0.22
      floorLight.intensity *= 1 - s * 0.30
      floorFill.intensity *= 1 - s * 0.30
      scene.fog.color.lerp(_c3.set('#4f5b66'), s * 0.80)
      scene.fog.near = OCEAN.fogNear - s * 70
      scene.fog.far = OCEAN.fogFar - s * 250
      skyUniforms.uDayTop.value.lerp(_c1.set('#333c49'), s * 0.90)
      skyUniforms.uDayHorizon.value.lerp(_c2.set('#5c6772'), s * 0.85)
      skyUniforms.uSunColor.value.multiplyScalar(1 - s * 0.85)
      /* 风暴时这几片 sprite 云要「退场」：它们是白云，浮在云穹上就是
         一块块刺眼的亮斑。让它们淡出变暗，把天空整个交给云穹。 */
      const stormTint = _c1.set('#ffffff').lerp(_c2.set('#1d232b'), s * 0.96)
      for (const c of clouds) {
        c.material.color.copy(stormTint)
        c.material.opacity = c.userData.baseOpacity * (1 - nightK * 0.45) * (1 - s * 0.55)
      }
      // 海底也暗下来：乌云遮住阳光
      seabedMat.uniforms.uLight.value *= 1 - s * 0.45
      seabedMat.uniforms.uCaustic.value.multiplyScalar(1 - s * 0.85)
    }

    // ---------- 闪电：白光瞬间照亮全场 ----------
    // 风暴里本来就压得很暗，补光给太猛会整屏过曝 —— 只剩一片白，
    // 反而看不出「雷雨天」。这里只求「一瞬间看清轮廓」，不追求亮。
    if (flashK > 0.001) {
      const f = flashK
      sunLight.intensity += f * 1.9
      hemi.intensity += f * 1.25
      amb.intensity += f * 0.95
      scene.fog.color.lerp(_c1.set('#cfe0f2'), f * 0.34)
      skyUniforms.uDayHorizon.value.lerp(_c2.set('#dbe9f8'), f * 0.48)
      // 云被从内部照亮，整片天一起白一下，比只亮地面更像「雷」
      for (let i = 0; i < clouds.length; i++) {
        clouds[i].material.color.lerp(_c2.set('#dbe9f8'), f * 0.7)
      }
    }
  }

  // ==================== 海面（water.js） ====================
  const sea = createSea(scene)
  const seaMesh = sea.mesh

  // ==================== 海底 ====================
  const floorGroup = new THREE.Group()
  scene.add(floorGroup)

  const seabedMat = createSeabedMaterial()

  // 海底沙地（起伏很浅，保证珊瑚“贴着沙底”）
  const floor = new THREE.Mesh(new THREE.CircleGeometry(OCEAN.floorRadius, 96), seabedMat)
  floor.rotation.x = -Math.PI / 2
  floor.position.y = OCEAN.floorDepth
  {
    const pos = floor.geometry.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i)
      const d = Math.sqrt(x * x + y * y) / OCEAN.floorRadius
      const bump =
        Math.sin(x * 0.05) * Math.cos(y * 0.043) * 0.55 +
        Math.sin(x * 0.17 + 2.1) * Math.cos(y * 0.14 - 1.2) * 0.22
      pos.setZ(i, bump * Math.max(0, 1 - d * 1.1))
    }
    floor.geometry.computeVertexNormals()
  }
  floorGroup.add(floor)

  // 岛周水下沙洲在沙滩建好之后再挂（要用到同一条海岸线曲线 coastScale）

  // 水下补光：让珊瑚、鱼群色彩通透
  const floorLight = new THREE.PointLight(0xdff6ff, 2.2, 480, 1.4)
  floorLight.position.set(0, -1.6, 0)
  scene.add(floorLight)
  const floorFill = new THREE.PointLight(0xfff0d4, 0.9, 380, 1.3)
  floorFill.position.set(150, -2.2, 110)
  scene.add(floorFill)

  // 固定晴天正午：灯光与太阳全部就位后再立刻摆好太阳
  // （否则开屏/暂停时 update() 不执行，太阳球与光晕会滞留在原点挡住镜头）
  // 初始化：上午偏正午（此处 sea / seabedMat / 灯光都已就绪）
  applyCycle(0.30)

  const scatterRadius = OCEAN.floorRadius * 0.62

  // ==================== 珊瑚礁生成器 ====================
  const v3 = new THREE.Vector3()
  const q = new THREE.Quaternion()
  const s3 = new THREE.Vector3()
  const m4 = new THREE.Matrix4()
  const eul = new THREE.Euler()

  /** 枝状珊瑚（鹿角/树枝）：多级分叉，末端收细 */
  function makeBranchCoral(seedBranches = 6, height = 1.1) {
    const parts = []
    const trunk = new THREE.CylinderGeometry(0.10, 0.17, height, 7)
    trunk.translate(0, height / 2, 0)
    parts.push(trunk)
    const addBranch = (x0, y0, z0, len, rad, rotZ, rotY) => {
      const br = new THREE.CylinderGeometry(rad * 0.45, rad, len, 6)
      br.translate(0, len / 2, 0)
      const m = new THREE.Matrix4()
        .makeTranslation(x0, y0, z0)
        .multiply(new THREE.Matrix4().makeRotationY(rotY))
        .multiply(new THREE.Matrix4().makeRotationZ(rotZ))
      br.applyMatrix4(m)
      parts.push(br)
      // 顶端小球（珊瑚虫触手聚成的小帽）
      const tip = new THREE.SphereGeometry(rad * 0.55, 6, 5)
      tip.translate(0, len, 0)
      tip.applyMatrix4(m)
      parts.push(tip)
      return { x0, y0, z0, len }
    }
    for (let i = 0; i < seedBranches; i++) {
      const a = (i / seedBranches) * Math.PI * 2 + rand(-0.4, 0.4)
      const len = rand(height * 0.45, height * 0.85)
      const y0 = rand(height * 0.35, height * 0.8)
      addBranch(
        Math.cos(a) * 0.08, y0, Math.sin(a) * 0.08,
        len, rand(0.055, 0.085), rand(0.35, 0.85), a
      )
      // 二级小叉
      if (Math.random() < 0.6) {
        addBranch(
          Math.cos(a) * 0.2, y0 + len * 0.55, Math.sin(a) * 0.2,
          len * 0.55, 0.045, rand(0.5, 1.0), a + rand(-0.6, 0.6)
        )
      }
    }
    return mergeGeometries(parts, false)
  }

  /** 脑纹珊瑚：圆润带沟槽 */
  function makeBrainCoral() {
    const g = new THREE.IcosahedronGeometry(0.9, 3)
    const pos = g.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
      const n =
        Math.sin(x * 7.5) * Math.cos(z * 6.2) * 0.075 +
        Math.sin(y * 8.5 + x * 3.4) * 0.05
      pos.setXYZ(i, x * (1 + n), y * (0.66 + n * 0.45), z * (1 + n))
    }
    g.computeVertexNormals()
    return g
  }

  /** 管状海绵：一丛中空圆管 */
  function makeTubeCoral() {
    const parts = []
    for (let i = 0; i < 9; i++) {
      const tx = rand(-0.34, 0.34)
      const ty = rand(0.28, 0.55)
      const tz = rand(-0.34, 0.34)
      const h = rand(0.55, 1.15)
      const tube = new THREE.CylinderGeometry(0.055, 0.085, h, 7, 1, true)
      tube.translate(tx, ty + h / 2, tz)
      tube.rotateZ(rand(-0.3, 0.3))
      tube.rotateX(rand(-0.3, 0.3))
      parts.push(tube)
      const lip = new THREE.TorusGeometry(0.058, 0.019, 5, 9)
      lip.rotateX(Math.PI / 2)
      lip.translate(tx, ty + h, tz)
      parts.push(lip)
      const base = new THREE.SphereGeometry(0.09, 6, 5)
      base.translate(tx, ty, tz)
      parts.push(base)
    }
    return mergeGeometries(parts, false)
  }

  /** 扇形软珊瑚（海扇）：薄片带褶皱 */
  function makeFanCoral() {
    const g = new THREE.CircleGeometry(1.0, 14, Math.PI * 0.08, Math.PI * 0.84)
    const pos = g.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i)
      const n = Math.sin(x * 4.5) * 0.16 + Math.sin(y * 7.5) * 0.08
      pos.setXYZ(i, x * (1 + n * 0.5), y, n * 0.55)
    }
    g.computeVertexNormals()
    return g
  }

  /** 海葵：短柱 + 一圈触手 */
  function makeAnemone() {
    const parts = []
    const base = new THREE.CylinderGeometry(0.30, 0.24, 0.42, 12)
    base.translate(0, 0.21, 0)
    parts.push(base)
    const n = 14
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2
      const len = rand(0.30, 0.52)
      const tent = new THREE.CylinderGeometry(0.014, 0.045, len, 5)
      tent.translate(0, len / 2, 0)
      const m = new THREE.Matrix4()
        .makeTranslation(Math.cos(a) * 0.22, 0.40, Math.sin(a) * 0.22)
        .multiply(new THREE.Matrix4().makeRotationY(-a))
        .multiply(new THREE.Matrix4().makeRotationZ(rand(0.45, 0.9)))
      tent.applyMatrix4(m)
      parts.push(tent)
    }
    return mergeGeometries(parts, false)
  }

  /** 海星（五角，平贴沙面） */
  function makeStarfish() {
    const shape = new THREE.Shape()
    const arms = 5
    for (let i = 0; i <= arms * 2; i++) {
      const a = (i / (arms * 2)) * Math.PI * 2 - Math.PI / 2
      const r = i % 2 === 0 ? 0.42 : 0.16
      const x = Math.cos(a) * r
      const y = Math.sin(a) * r
      if (i === 0) shape.moveTo(x, y)
      else shape.lineTo(x, y)
    }
    shape.closePath()
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.07, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 })
    g.rotateX(-Math.PI / 2)
    return g
  }

  /** 海胆：球 + 长刺 */
  function makeUrchin() {
    const parts = []
    parts.push(new THREE.SphereGeometry(0.16, 10, 8))
    for (let i = 0; i < 26; i++) {
      const a = rand(Math.PI * 2)
      const b = Math.acos(rand(-1, 1))
      const len = rand(0.16, 0.30)
      const spike = new THREE.ConeGeometry(0.02, len, 4)
      spike.translate(0, len / 2, 0)
      const m = new THREE.Matrix4()
        .makeRotationY(a)
        .multiply(new THREE.Matrix4().makeRotationZ(b))
      spike.applyMatrix4(m)
      parts.push(spike)
    }
    return mergeGeometries(parts, false)
  }

  // ---- 材质：受光 + 顶点色深浅（同一株内有明暗层次） ----
  const swayMaterials = []
  /**
   * 珊瑚/水生植物材质。
   * glow：自发光系数。水下植物被青绿色水体盖住会整体褪色，
   * 这里把顶点色本身补回到自发光通道，颜色才能透过水面「亮」出来。
   */
  function coralMaterial(side = THREE.FrontSide, glow = 0.34, sway = true) {
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.03,
      side,
      flatShading: false,
    })
    mat.userData.uTime = { value: 0 }
    mat.userData.uGlow = { value: glow }
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = mat.userData.uTime
      shader.uniforms.uGlow = mat.userData.uGlow
      // 轻微水下摆动（按实例世界坐标错相位）
      if (sway) {
        shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader
        shader.vertexShader = shader.vertexShader.replace(
          '#include <begin_vertex>',
          /* glsl */ `
          #include <begin_vertex>
          #ifdef USE_INSTANCING
            vec3 iPos = instanceMatrix[3].xyz;
            float ph = iPos.x * 0.31 + iPos.z * 0.23;
            float amp = max(transformed.y, 0.0) * 0.05;
            transformed.x += sin(uTime * 1.15 + ph) * amp;
            transformed.z += cos(uTime * 0.95 + ph * 1.4) * amp * 0.8;
          #endif
          `
        )
      }
      shader.fragmentShader = 'uniform float uGlow;\n' + shader.fragmentShader
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
        #include <emissivemap_fragment>
        totalEmissiveRadiance += vColor.rgb * uGlow;
        `
      )
    }
    swayMaterials.push(mat)
    return mat
  }

  /** 顶点色：底部深、顶部亮 + 随机斑驳，制造体积感 */
  function addDepthColors(geo, base = 0.42, top = 1.0) {
    const pos = geo.attributes.position
    const n = pos.count
    const colors = new Float32Array(n * 3)
    let minY = Infinity, maxY = -Infinity
    for (let i = 0; i < n; i++) {
      const y = pos.getY(i)
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
    const span = Math.max(0.001, maxY - minY)
    for (let i = 0; i < n; i++) {
      const h = (pos.getY(i) - minY) / span
      let g = base + (top - base) * h
      g *= 0.86 + Math.random() * 0.22
      if (g > 1) g = 1
      colors[i * 3] = g
      colors[i * 3 + 1] = g * 0.995
      colors[i * 3 + 2] = g
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    return geo
  }

  // 珊瑚色板：热带高饱和（粉 / 珊瑚橙 / 奶黄 / 薄荷 / 青 / 紫 / 玫红）
  const PALETTE = {
    branch: ['#ff7fa2', '#ff8f6b', '#ffc36b', '#ffe066', '#6fe0b8', '#4fc9d6', '#b18cf2', '#e07bff', '#ff6f91', '#9ae06b'],
    brain: ['#f0788f', '#e8703a', '#f0a83c', '#8fce6b', '#4bbf9a', '#4aa8c9', '#8a7ddb', '#c46ee0', '#f4d06f'],
    tube: ['#ffb15c', '#5fcf9a', '#8fe07a', '#ffd27a', '#63d6cf', '#7bc8f0', '#c3a5f5', '#ff8fa8'],
    fan: ['#ffd166', '#ff9f68', '#ff8fb1', '#8ecdf5', '#c2a8f7', '#7ee6c4', '#a7e07a'],
    anemone: ['#ff8fb1', '#ffa8c9', '#b7f07a', '#8fe6d2', '#ffd479', '#c9a2ff'],
    weed: ['#2f8f4e', '#3fa85c', '#54bd6a', '#2d7f5e', '#63c47a'],
    rock: ['#8d8b7a', '#7d8375', '#9a8e79', '#6f7a72', '#8a8172'],
  }

  /**
   * 成簇种植：同一片礁区里混种不同珊瑚，密集自然（而不是全图均匀撒点）
   * @param {Array<{geo:THREE.BufferGeometry, mat:THREE.Material, color:string, min:number, max:number, yBias:number}>} kinds
   */
  function plantReef(spec, options = {}) {
    const {
      geometry, colors, count, size, yBias = 0,
      side = THREE.FrontSide, sway = true, ground = null,
    } = options
    const geo = addDepthColors(geometry.clone())
    geometry.computeBoundingBox()
    const geoH = Math.max(0.25, geometry.boundingBox.max.y - geometry.boundingBox.min.y)
    const baked = ['antler','plate','sponge','fan'].includes(geometry.name)
    const mat = coralMaterial(baked ? THREE.DoubleSide : side, options.glow ?? 0.34, sway)
    const inst = new THREE.InstancedMesh(geo, mat, count)
    inst.frustumCulled = false
    for (let i = 0; i < count; i++) {
      const p = spec()
      let s = rand(size[0], size[1])
      const gy = ground ? ground(p) : OCEAN.floorDepth
      if (ground) {
        // 浅滩上按水深限高：水生植物不能捅出水面太多
        // cap < 1 → 水底留白；cap > 1 → 允许叶尖微微露出水面（近岸草垫的自然状态）
        const depth = Math.max(0.1, OCEAN.seaLevel - gy)
        s = Math.min(s, (depth * (options.cap ?? 0.88)) / geoH)
      }
      v3.set(p.x, gy + s * (baked ? -.035 : yBias) + (p.yOff ?? 0), p.z)
      eul.set(rand(-0.08, 0.08), rand(Math.PI * 2), rand(-0.08, 0.08))
      q.setFromEuler(eul)
      s3.set(s * rand(0.9, 1.15), s * rand(0.85, 1.2), s * rand(0.9, 1.15))
      m4.compose(v3, q, s3)
      inst.setMatrixAt(i, m4)
      const tint = new THREE.Color(pick(colors))
      if (options.bright) tint.multiplyScalar(options.bright)
      inst.setColorAt(i, tint)
    }
    inst.instanceMatrix.needsUpdate = true
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true
    floorGroup.add(inst)
    return inst
  }

  // 礁区中心：绕岛分布在中近景（避开沙滩正下方），让玩家一开局就能看到彩色礁盘
  const reefClusters = []
  for (let i = 0; i < 26; i++) {
    const a = rand(Math.PI * 2)
    const r = rand(28, 330)
    const x = Math.cos(a) * r
    const z = Math.sin(a) * r
    // 避开岛体
    if (Math.hypot(x - ISLAND.x, z - ISLAND.z) < ISLAND.beachRadius + 18) continue
    reefClusters.push({ x, z, r: rand(8, 22) })
  }
  // 船开局附近再补两片醒目的礁盘
  reefClusters.push({ x: 16, z: 22, r: 12 }, { x: -22, z: 4, r: 9 }, { x: 6, z: -26, r: 10 })

  const pickCluster = () => {
    const c = pick(reefClusters)
    const a = rand(Math.PI * 2)
    const r = Math.sqrt(Math.random()) * c.r
    return {
      x: c.x + Math.cos(a) * r,
      z: c.z + Math.sin(a) * r,
      yOff: rand(-0.08, 0.16),
    }
  }
  // 少量散布在礁区之外，避免海床显得空
  const pickScatter = () => {
    const a = rand(Math.PI * 2)
    const r = rand(10, 300)
    return { x: Math.cos(a) * r, z: Math.sin(a) * r, yOff: rand(-0.08, 0.14) }
  }

  plantReef(pickCluster, { geometry: reef('antler',1.2), colors: PALETTE.branch, count: 170, size: [1.0, 2.6], yBias: 0.45 })
  plantReef(pickCluster, { geometry: reef('plate',.8), colors: PALETTE.brain, count: 110, size: [0.8, 2.1], yBias: 0.32 })
  plantReef(pickCluster, { geometry: reef('sponge',1.1), colors: PALETTE.tube, count: 105, size: [1.0, 2.2], yBias: 0.5 })
  plantReef(pickCluster, { geometry: reef('fan',1.18), colors: PALETTE.fan, count: 80, size: [1.1, 2.3], yBias: 0.85, side: THREE.DoubleSide })
  plantReef(pickScatter, { geometry: reef('antler',.9), colors: PALETTE.branch, count: 70, size: [0.8, 1.8], yBias: 0.45 })
  plantReef(pickScatter, { geometry: makeAnemone(), colors: PALETTE.anemone, count: 60, size: [0.9, 1.9], yBias: 0.2 })
  plantReef(pickScatter, { geometry: makeUrchin(), colors: ['#5b4b8a', '#7a5f9e', '#4d5f8a', '#8a5f6e'], count: 45, size: [0.9, 1.8], yBias: 0.15, sway: false })
  plantReef(pickScatter, { geometry: makeStarfish(), colors: ['#ff8f5c', '#ff6f91', '#ffc26b', '#8fa5f2'], count: 40, size: [0.9, 1.9], yBias: 0.06, sway: false })

  // ---------- 礁石（受光岩石，带一点苔绿） ----------
  {
    const stoneGeo = addDepthColors(new THREE.DodecahedronGeometry(1, 1), 0.55, 1.0)
    const stoneMat = coralMaterial()
    stoneMat.onBeforeCompile = () => {}
    const stoneCount = 120
    const stones = new THREE.InstancedMesh(stoneGeo, stoneMat, stoneCount)
    stones.frustumCulled = false
    for (let i = 0; i < stoneCount; i++) {
      const p = Math.random() < 0.7 ? pickCluster() : pickScatter()
      const s = rand(0.5, 2.6)
      v3.set(p.x, OCEAN.floorDepth + s * 0.26, p.z)
      eul.set(rand(Math.PI), rand(Math.PI), rand(Math.PI))
      q.setFromEuler(eul)
      s3.set(s * rand(0.85, 1.4), s * rand(0.55, 0.95), s * rand(0.85, 1.4))
      m4.compose(v3, q, s3)
      stones.setMatrixAt(i, m4)
      stones.setColorAt(i, new THREE.Color(pick(PALETTE.rock)))
    }
    stones.instanceMatrix.needsUpdate = true
    if (stones.instanceColor) stones.instanceColor.needsUpdate = true
    floorGroup.add(stones)
  }

  // ---------- 海草（程序化、随水流摆动） ----------
  const seaWeeds = []
  const weedMat = new THREE.MeshStandardMaterial({
    color: '#2f9e52',
    roughness: 0.8,
    side: THREE.DoubleSide,
  })
  for (let i = 0; i < 110; i++) {
    const h = rand(1.6, 3.8)
    const g = new THREE.PlaneGeometry(0.18, h, 1, 8)
    const pos = g.attributes.position
    for (let k = 0; k < pos.count; k++) {
      const yy = pos.getY(k) / h + 0.5
      const width = 1 - yy * 0.85
      pos.setX(k, pos.getX(k) * width)
      pos.setZ(k, Math.sin(yy * 3.0) * 0.12)
    }
    g.computeVertexNormals()
    const weed = new THREE.Mesh(g, weedMat)
    const a = rand(Math.PI * 2)
    const r = rand(6, 280)
    weed.position.set(Math.cos(a) * r, OCEAN.floorDepth + h * 0.5, Math.sin(a) * r)
    weed.rotation.y = rand(Math.PI * 2)
    weed.userData = { phase: rand(Math.PI * 2), speed: rand(0.8, 1.6), amp: rand(0.16, 0.3) }
    floorGroup.add(weed)
    seaWeeds.push(weed)
  }

  // ---------- 水下光斑（焦散在地面的柔光） ----------
  const godRays = []
  const rayTex = makeGlowTexture()
  for (let i = 0; i < 14; i++) {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: rayTex, color: 0xd6fff6, transparent: true, opacity: rand(0.06, 0.16), depthWrite: false })
    )
    const a = rand(Math.PI * 2)
    const r = rand(15, scatterRadius)
    sp.position.set(Math.cos(a) * r, OCEAN.floorDepth + rand(0.8, 2.2), Math.sin(a) * r)
    sp.scale.set(rand(3, 7), rand(5, 11), 1)
    sp.renderOrder = 5
    floorGroup.add(sp)
    godRays.push(sp)
  }
  godRays.forEach((sp) => { sp.userData.base = sp.material.opacity })

  // ==================== 度假沙滩岛 ====================
  const ISLAND_POS = new THREE.Vector3(ISLAND.x, 0, ISLAND.z)
  const islandGroup = new THREE.Group()
  // 家（第二座岛）/ 粉红章鱼 / 玩家位置（供栅栏门感应、夜间灯光使用）
  // 家岛引用在首次昼夜计算前初始化。
  const homePlayerPos = new THREE.Vector3(0, 0, 0)
  const octopuses = []
  const crabFields = []   // 两座岛沙滩上的螃蟹群（每帧要驱动爬行动画）
  scene.add(islandGroup)

  const beachSandMat = new THREE.MeshStandardMaterial({
    map: makeSandTexture(8, 512),
    color: '#eddcba',
    roughness: 0.95,
  })
  const wetSandMat = new THREE.MeshStandardMaterial({ color: '#d6c39c', roughness: 0.6 })

  // 沙滩（轻微起伏的圆形沙盘）
  // 海岸线扰动：多频正弦叠加，把正圆沙滩打散成自然海湾
  const coastScale = (a) =>
    1 +
    0.085 * Math.sin(a * 3 + 1.1) +
    0.055 * Math.sin(a * 5 + 2.3) +
    0.032 * Math.sin(a * 9 + 0.7) +
    0.018 * Math.sin(a * 13 + 4.1)
  function warpToCoast(geo) {
    const pos = geo.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), yy = pos.getY(i)
      const r = Math.sqrt(x * x + yy * yy)
      if (r < 1e-4) continue
      const a = Math.atan2(yy, x)
      const k = coastScale(a)
      pos.setX(i, x * k)
      pos.setY(i, yy * k)
    }
    pos.needsUpdate = true
  }

  const beachGeo = new THREE.CircleGeometry(ISLAND.beachRadius, 96, 0, Math.PI * 2)
  warpToCoast(beachGeo)
  const beach = new THREE.Mesh(beachGeo, beachSandMat)
  beach.rotation.x = -Math.PI / 2
  beach.position.copy(ISLAND_POS)
  beach.position.y = 0.14
  {
    const pos = beach.geometry.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i)
      const d = Math.sqrt(x * x + y * y) / ISLAND.beachRadius
      const bump =
        Math.sin(x * 0.22) * Math.cos(y * 0.19) * 0.18 +
        Math.sin(x * 0.55 + 1.2) * 0.06
      pos.setZ(i, bump * Math.max(0, 1 - d * 0.9))
    }
    beach.geometry.computeVertexNormals()
  }
  islandGroup.add(beach)

  /* 岛周水下沙洲（近岸透亮青绿的关键）。
   * 放在沙滩之后建：它必须套用同一条海岸线曲线 coastScale，
   * 否则圆台顶部的标准圆和起伏的沙滩边缘错开，
   * 中间就会漏出一圈深水 + 一圈露在水面的沙色「黄边」。 */
  const shoal = createShoal(seabedMat, coastScale)
  floorGroup.add(shoal)

  // 湿沙带（水线附近颜色更深，制造潮湿感）
  const wetGeo = new THREE.RingGeometry(ISLAND.beachRadius - 2.6, ISLAND.beachRadius + 0.4, 96)
  warpToCoast(wetGeo)
  const wetRing = new THREE.Mesh(wetGeo, wetSandMat)
  wetRing.rotation.x = -Math.PI / 2
  wetRing.position.copy(ISLAND_POS)
  wetRing.position.y = 0.145
  islandGroup.add(wetRing)

  /* 这里原本还有一圈「浪花线」贴片（RingGeometry + 白点贴图，y=0.08）。
   * 但家岛没有这个东西——家岛的水线白沫完全由海面着色器的拍岸浪画出来。
   * 多一张静态白点环之后，商店岛岸边就多出一圈固定宽度的奶白色领子，
   * 两座岛的水沙衔接看起来就不一样了（家岛干净、商店岛发白）。
   * 统一按家岛的做法：删掉贴片，让同一套着色器给两座岛画同一条浪线。 */

  // 草地（岛心绿洲）
  // 旧版是一个 26 边形的大绿饼，边缘一条硬线切在沙滩上非常出戏。
  // 这里用低频噪声把轮廓打散成自然草甸，并用顶点色做出深浅斑块 + 边缘泛黄过渡。
  const GRASS_CX = ISLAND_POS.x + 4
  const GRASS_CZ = ISLAND_POS.z + 3
  const grassGeo = (() => {
    const g = new THREE.CircleGeometry(17, 128, 0, Math.PI * 2)
    const pos = g.attributes.position
    const colors = new Float32Array(pos.count * 3)
    const cDark = new THREE.Color('#59a044')
    const cMid = new THREE.Color('#7ec45c')
    const cLight = new THREE.Color('#b9d97a')
    const tmp = new THREE.Color()
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i)
      const r = Math.hypot(x, y)
      if (r > 1e-4) {
        const a = Math.atan2(y, x)
        const k = 1 + 0.15 * Math.sin(a * 3 + 0.6) + 0.09 * Math.sin(a * 7 + 2.1) + 0.05 * Math.sin(a * 11 + 4.4)
        pos.setX(i, x * k)
        pos.setY(i, y * k)
      }
      const patch = Math.sin(x * 0.29) * Math.cos(y * 0.24) * 0.5 + 0.5
      tmp.copy(cDark).lerp(cMid, 0.35 + patch * 0.65)
      // 外圈偏黄绿，向沙滩自然过渡（不然草地像贴了张圆卡纸）
      tmp.lerp(cLight, Math.max(0, Math.min(1, (r - 11) / 7)) * 0.75)
      colors[i * 3] = tmp.r
      colors[i * 3 + 1] = tmp.g
      colors[i * 3 + 2] = tmp.b
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    return g
  })()
  const grassMatVC = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 })
  const grass = new THREE.Mesh(grassGeo, grassMatVC)
  grass.rotation.x = -Math.PI / 2
  grass.position.set(GRASS_CX, 0.30, GRASS_CZ)
  islandGroup.add(grass)

  // 草丛点缀：用成簇叶片代替原来的“小圣诞树”圆锥
  {
    const tuftMats = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide })
    const kinds = [makeSeagrassGeo(5, 0.55), makeSeagrassGeo(6, 0.40), makeSeagrassGeo(4, 0.75)]
    const greens = ['#5aa843', '#6fbb50', '#84cf5f', '#4e9c3c', '#93d46a']
    const q = new THREE.Quaternion()
    const eul = new THREE.Euler()
    const sv = new THREE.Vector3()
    kinds.forEach((kg, ki) => {
      const n = 46
      const inst = new THREE.InstancedMesh(kg, tuftMats, n)
      inst.frustumCulled = false
      for (let i = 0; i < n; i++) {
        const a = rand(Math.PI * 2)
        const r = Math.sqrt(Math.random()) * 16.5
        sv.set(GRASS_CX + Math.cos(a) * r, 0.30, GRASS_CZ + Math.sin(a) * r)
        eul.set(0, rand(Math.PI * 2), rand(-0.1, 0.1))
        q.setFromEuler(eul)
        // 商店占位 / 石子路面上不长草
        const inShop = Math.abs(sv.x - (ISLAND_POS.x - 6.5)) < 10.1 && Math.abs(sv.z - (ISLAND_POS.z + 4)) < 6.5
        const s = inShop || distToPathPt(sv.x, sv.z) < 1.2 ? 0.001 : rand(0.75, 1.55)
        const m4 = new THREE.Matrix4().compose(sv, q, new THREE.Vector3(s, s, s))
        inst.setMatrixAt(i, m4)
        inst.setColorAt(i, new THREE.Color(pick(greens)))
      }
      inst.instanceMatrix.needsUpdate = true
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true
      islandGroup.add(inst)
    })
  }

  // 木栈桥（从沙滩伸向海面，参考图同款）
  {
    const pier = new THREE.Group()
    const woodMat = new THREE.MeshStandardMaterial({ color: '#b98b5c', roughness: 0.85 })
    const woodDark = new THREE.MeshStandardMaterial({ color: '#8d6239', roughness: 0.9 })
    const startZ = ISLAND_POS.z - ISLAND.beachRadius + 4
    const plankCount = 26
    for (let i = 0; i < plankCount; i++) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.14, 0.62), i % 3 === 0 ? woodDark : woodMat)
      plank.position.set(0, 0.30, -i * 0.7)
      plank.rotation.y = rand(-0.015, 0.015)
      pier.add(plank)
    }
    // 桥柱
    for (let i = 0; i < 7; i++) {
      for (const s of [1, -1]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 4.4, 8), woodDark)
        post.position.set(s * 2.3, -1.5, -i * 3.4 - 1)
        pier.add(post)
        // 栏柱
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.9, 7), woodMat)
        rail.position.set(s * 2.3, 0.8, -i * 3.4 - 1)
        pier.add(rail)
      }
      // 栏杆
      const bar = new THREE.Mesh(new THREE.BoxGeometry(4.7, 0.08, 0.08), woodMat)
      bar.position.set(0, 1.2, -i * 3.4 - 1)
      pier.add(bar)
    }
    // 桥头小木箱与木桶
    const crate = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.0, 1.1), woodMat)
    crate.position.set(-1.7, 0.85, startZ - 14)
    crate.rotation.y = 0.3
    pier.add(crate)
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.55, 1.1, 12), woodDark)
    barrel.position.set(1.8, 0.9, startZ - 15)
    pier.add(barrel)
    pier.position.set(ISLAND_POS.x - 2, 0, startZ)
    islandGroup.add(pier)
  }

  const islandAnchor = { pos: ISLAND_POS }
  const islandDecor = { group: islandGroup, anchor: islandAnchor, loaded: false }

  // ---------- 水下沙洲斜面高度（浅滩植物要站在斜坡上，不能悬空 / 不能蹿出水面） ----------
  const shoalTopR = ISLAND.beachRadius * 1.02
  const shoalBotR = ISLAND.shoalRadius
  function shoalY(x, z) {
    const r = Math.hypot(x - ISLAND_POS.x, z - ISLAND_POS.z)
    if (r <= shoalTopR) return OCEAN.seaLevel
    if (r >= shoalBotR) return OCEAN.floorDepth
    return OCEAN.floorDepth * ((r - shoalTopR) / (shoalBotR - shoalTopR))
  }

  // ==================== 椰林（程序化：弯曲树干 + 羽状复叶 + 椰子） ====================
  {
    const shopC = { x: ISLAND_POS.x - 6.5, z: ISLAND_POS.z + 4 }
    // 石子小路中线（提前定义：椰树不能种在路中间）
    const PATH_XZ = [
      [-3.0, ISLAND_POS.z - 33],
      [-4.6, ISLAND_POS.z - 24],
      [-3.2, ISLAND_POS.z - 15],
      [-6.0, ISLAND_POS.z - 8],
      [shopC.x, shopC.z - 6.2],
    ]
    pathXZ = PATH_XZ
    const placed = []
    let guard = 0
    while (placed.length < 27 && guard < 1200) {
      guard++
      const a = rand(Math.PI * 2)
      const r = Math.sqrt(rand(0.10, 1)) * (ISLAND.beachRadius - 8) + 5
      const x = ISLAND_POS.x + Math.cos(a) * r
      const z = ISLAND_POS.z + Math.sin(a) * r
      // 避开商店别墅
      if (Math.abs(x-shopC.x)<14 && Math.abs(z-shopC.z)<10.5) continue
      // 避开栈桥中轴
      if (Math.abs(x - (ISLAND_POS.x - 2)) < 5 && z < ISLAND_POS.z - 20) continue
      // 避开石子小路（树干别长在路面上）
      if (distToPathPt(x, z) < 2.4) continue
      // 别挤在一起
      if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < 4.6)) continue
      placed.push({ x, z })
      const palm = makePalm({ scale: rand(0.85, 1.3) })
      palm.position.set(x, 0.16, z)
      palm.rotation.y = rand(Math.PI * 2)
      islandGroup.add(palm)
    }
  }

  // ==================== 浅滩水下花园（参考图里岛缘五颜六色的水生植物） ====================
  {
    const ground = (p) => shoalY(p.x, p.z)
    // 环形采样：半径靠岸边更密
    const ring = (rMin, rMax, pow = 0.8) => () => {
      const a = rand(Math.PI * 2)
      const r = rMin + Math.pow(Math.random(), pow) * (rMax - rMin)
      return {
        x: ISLAND_POS.x + Math.cos(a) * r,
        z: ISLAND_POS.z + Math.sin(a) * r,
        yOff: rand(-0.04, 0.08),
      }
    }
    // 明快的热带色板（粉 / 珊瑚橙 / 奶黄 / 薄荷 / 青 / 紫 / 玫红）
    const SHORE_PALETTE = [
      '#8cf07a', '#4ede9f', '#3fd7cf', '#63c8f5', '#a98bf5',
      '#e07bff', '#ff8fb1', '#ffb45c', '#ffe066', '#7bf07a',
      '#ff9ef0', '#5ce0c0',
    ]

    /* 浅滩水下花园：低矮、贴地、不过水面。
     * 之前的海草高到 2.5m，从船上往下看整片挡住视野，
     * 现在统一压到「水面以下一点点」，只保留色彩的密度。 */
    // A. 近岸矮草毯：贴着沙洲斜坡铺满，叶尖略低于水面
    plantReef(ring(44, 56, 0.75), {
      geometry: reef('grass',.62), side: THREE.DoubleSide, colors: SHORE_PALETTE,
      bright: 1.6, glow: 0.46, count: 430, size: [0.8, 1.45], yBias: 0, ground, cap: 0.84,
    })
    // B. 主带：1.5~3m 水深里的中矮海草丛（不开花不遮视野）
    plantReef(ring(56, 74, 1.2), {
      geometry: reef('kelp',1.05), side: THREE.DoubleSide, colors: SHORE_PALETTE,
      bright: 1.55, glow: 0.42, count: 520, size: [1.0, 1.8], yBias: 0, ground, cap: 0.86,
    })
    // C. 外圈渐稀
    plantReef(ring(74, 92, 1.6), {
      geometry: reef('grass',1.2), side: THREE.DoubleSide, colors: SHORE_PALETTE,
      bright: 1.45, glow: 0.36, count: 190, size: [0.9, 1.6], yBias: 0, ground, cap: 0.86,
    })
    // 宽叶海带（矮化版，作为色块层次）
    plantReef(ring(56, 78, 1.3), {
      geometry: reef('kelp',1.48),
      colors: ['#ff8fb1', '#ffb45c', '#c78bff', '#6fd6ff', '#8cf07a', '#ff6f91'],
      count: 140, size: [0.9, 1.5], yBias: 0, ground, bright: 1.55, glow: 0.42, cap: 0.86, side: THREE.DoubleSide,
    })
    // 彩色珊瑚丛 / 脑纹珊瑚 / 海葵 / 海扇（贴着沙洲斜坡，都是矮桩）
    plantReef(ring(50, 76, 1.2), { geometry: reef('antler',1.1), colors: PALETTE.branch, bright: 1.45, glow: 0.4, count: 170, size: [0.75, 1.4], yBias: 0.3, ground, cap: 0.82 })
    plantReef(ring(50, 78, 1.2), { geometry: reef('plate',.8), colors: PALETTE.brain, bright: 1.4, glow: 0.38, count: 120, size: [0.7, 1.3], yBias: 0.25, ground, cap: 0.82 })
    plantReef(ring(50, 76, 1.2), { geometry: makeAnemone(), colors: PALETTE.anemone, bright: 1.5, glow: 0.44, count: 130, size: [0.7, 1.4], yBias: 0.15, ground, cap: 0.82 })
    plantReef(ring(52, 80, 1.2), { geometry: reef('fan',1.18), colors: PALETTE.fan, bright: 1.4, glow: 0.38, count: 90, size: [0.85, 1.5], yBias: 0.5, ground, cap: 0.8, side: THREE.DoubleSide })
    // 零星海星点缀（趴在沙上，不自发光免得像灯）
    plantReef(ring(45, 74, 1.3), {
      geometry: makeStarfish(),
      colors: ['#ff8f5c', '#ff6f91', '#ffc26b', '#8fa5f2'],
      count: 70, size: [0.8, 1.4], yBias: 0.04, ground, sway: false, glow: 0.18,
    })
  }

  // ==================== 家岛浅滩水下花园（复制商店岛同款水生植物） ====================
  {
    // 家岛半径是商店岛的 0.9 倍：环形布置按同一比例缩放，植物模型、配色与参数完全沿用商店岛，不做改动
    const HOME_SCALE = HOME.beachRadius / ISLAND.beachRadius
    const homeTopR = HOME.beachRadius * 1.02
    const homeBotR = homeTopR + (ISLAND.shoalRadius - ISLAND.beachRadius * 1.02) * HOME_SCALE
    const ground = (p) => {
      const r = Math.hypot(p.x - HOME.x, p.z - HOME.z)
      if (r <= homeTopR) return OCEAN.seaLevel
      if (r >= homeBotR) return OCEAN.floorDepth
      return OCEAN.floorDepth * ((r - homeTopR) / (homeBotR - homeTopR))
    }
    const ring = (rMin, rMax, pow = 0.8) => () => {
      const a = rand(Math.PI * 2)
      const r = (rMin + Math.pow(Math.random(), pow) * (rMax - rMin)) * HOME_SCALE
      return {
        x: HOME.x + Math.cos(a) * r,
        z: HOME.z + Math.sin(a) * r,
        yOff: rand(-0.04, 0.08),
      }
    }
    const SHORE_PALETTE = [
      '#8cf07a', '#4ede9f', '#3fd7cf', '#63c8f5', '#a98bf5',
      '#e07bff', '#ff8fb1', '#ffb45c', '#ffe066', '#7bf07a',
      '#ff9ef0', '#5ce0c0',
    ]
    // 与商店岛完全相同的九组植物：矮草毯 / 主带海草丛 / 外圈海草 / 宽叶海带 / 珊瑚 / 海葵 / 海扇 / 海星
    plantReef(ring(44, 56, 0.75), {
      geometry: reef('grass',.62), side: THREE.DoubleSide, colors: SHORE_PALETTE,
      bright: 1.6, glow: 0.46, count: 430, size: [0.8, 1.45], yBias: 0, ground, cap: 0.84,
    })
    plantReef(ring(56, 74, 1.2), {
      geometry: reef('kelp',1.05), side: THREE.DoubleSide, colors: SHORE_PALETTE,
      bright: 1.55, glow: 0.42, count: 520, size: [1.0, 1.8], yBias: 0, ground, cap: 0.86,
    })
    plantReef(ring(74, 92, 1.6), {
      geometry: reef('grass',1.2), side: THREE.DoubleSide, colors: SHORE_PALETTE,
      bright: 1.45, glow: 0.36, count: 190, size: [0.9, 1.6], yBias: 0, ground, cap: 0.86,
    })
    plantReef(ring(56, 78, 1.3), {
      geometry: reef('kelp',1.48),
      colors: ['#ff8fb1', '#ffb45c', '#c78bff', '#6fd6ff', '#8cf07a', '#ff6f91'],
      count: 140, size: [0.9, 1.5], yBias: 0, ground, bright: 1.55, glow: 0.42, cap: 0.86, side: THREE.DoubleSide,
    })
    plantReef(ring(50, 76, 1.2), { geometry: reef('antler',1.1), colors: PALETTE.branch, bright: 1.45, glow: 0.4, count: 170, size: [0.75, 1.4], yBias: 0.3, ground, cap: 0.82 })
    plantReef(ring(50, 78, 1.2), { geometry: reef('plate',.8), colors: PALETTE.brain, bright: 1.4, glow: 0.38, count: 120, size: [0.7, 1.3], yBias: 0.25, ground, cap: 0.82 })
    plantReef(ring(50, 76, 1.2), { geometry: makeAnemone(), colors: PALETTE.anemone, bright: 1.5, glow: 0.44, count: 130, size: [0.7, 1.4], yBias: 0.15, ground, cap: 0.82 })
    plantReef(ring(52, 80, 1.2), { geometry: reef('fan',1.18), colors: PALETTE.fan, bright: 1.4, glow: 0.38, count: 90, size: [0.85, 1.5], yBias: 0.5, ground, cap: 0.8, side: THREE.DoubleSide })
    plantReef(ring(45, 74, 1.3), {
      geometry: makeStarfish(),
      colors: ['#ff8f5c', '#ff6f91', '#ffc26b', '#8fa5f2'],
      count: 70, size: [0.8, 1.4], yBias: 0.04, ground, sway: false, glow: 0.18,
    })
  }

  // ==================== 每帧更新 ====================
  const glbWeeds = []
  const colliders = []
  let lastT = performance.now()
  const sunCol = new THREE.Color('#fff6dd')

  // ==================== 风暴 / 海啸系统 ====================
  const RAIN_COUNT = 6500
  function ensureRain() {
    if (rain) return
    const geo = new THREE.BufferGeometry()
    const pos = new Float32Array(RAIN_COUNT * 3)
    rainVel = new Float32Array(RAIN_COUNT)
    for (let i = 0; i < RAIN_COUNT; i++) {
      pos[i * 3] = rand(-90, 90)
      pos[i * 3 + 1] = rand(0, 70)
      pos[i * 3 + 2] = rand(-90, 90)
      rainVel[i] = rand(46, 66)
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    rain = new THREE.Points(geo, new THREE.PointsMaterial({
      // 雨点要细、要淡：太大太亮会在镜头前糊成一片白雾，看不清岛和船
      color: '#a9c0d4', size: 0.07, transparent: true, opacity: 0,
      depthWrite: false, fog: true,
    }))
    rain.frustumCulled = false
    rain.visible = false
    rain.renderOrder = 5
    scene.add(rain)
  }

  /** 闪电：锯齿管道 + 一条分叉 + Bloom 自发光，0.22 秒内闪两下 */
  function strikeBolt(chained = false) {
    const a = rand(0, Math.PI * 2)
    const d = rand(45, 170)
    const bx = camPos.x + Math.cos(a) * d
    const bz = camPos.z + Math.sin(a) * d
    if (bolt) {
      scene.remove(bolt)
      bolt.geometry.dispose()
    }
    const pts = []
    let x = 0, y = 215, z = 0
    pts.push(new THREE.Vector3(0, y, 0))
    while (y > 0) {
      y -= rand(8, 17)
      x += rand(-8, 8)
      z += rand(-8, 8)
      pts.push(new THREE.Vector3(x, Math.max(0, y), z))
    }
    const curve = new THREE.CatmullRomCurve3(pts)
    // 主干加粗到 0.42：远处 100m 外也看得见，不再是一条细白线
    const mainGeo = new THREE.TubeGeometry(curve, 44, 0.42, 5, false)
    // 分叉：从主干中段再劈出一条细枝，闪电才有「撕裂」的形状
    const fi = Math.min(pts.length - 2, Math.max(2, Math.floor(pts.length * rand(0.25, 0.55))))
    const f0 = pts[fi]
    let fx = f0.x, fy = f0.y, fz = f0.z
    const fp = [new THREE.Vector3(fx, fy, fz)]
    for (let i = 0; i < 6; i++) {
      fx += rand(-9, 9)
      fy -= rand(9, 16)
      fz += rand(-9, 9)
      fp.push(new THREE.Vector3(fx, Math.max(0, fy), fz))
      if (Math.random() < 0.22) break
    }
    const forkGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(fp), 16, 0.20, 4, false)
    const geo = mergeGeometries([mainGeo, forkGeo]) || mainGeo
    if (geo !== mainGeo) {
      mainGeo.dispose()
      forkGeo.dispose()
    }
    bolt = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color: '#eaf6ff', transparent: true, opacity: 1,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }))
    bolt.position.set(bx, 0, bz)
    bolt.frustumCulled = false
    scene.add(bolt)
    boltT = 0.24
    flashK = 1.0
    thunder(clamp(d / 180, 0.1, 0.95))
    // 连锁：风暴够猛时，主雷之后 0.1~0.3 秒再补一条
    if (!chained && stormK > 0.5 && Math.random() < 0.38) chainT = rand(0.10, 0.28)
  }

  // ==================== 海啸巨浪（由远及近压过来的水墙） ====================
  const WAVE_T = 9.5         // 秒：从 620m 外压到镜头前
  const WAVE_H = 36          // 浪高
  const WAVE_W = 980         // 浪宽（横贯视野）
  const WAVE_FAR = 620       // 起始距离
  const WAVE_END = 34        // 收尾距离（再往前就开始淡出）
  const waveDir = new THREE.Vector3(0, 0, 1)
  const waveFrom = new THREE.Vector3()

  const WAVE_GLSL = /* glsl */ `
    float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float vn(vec2 p){
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x),
                 mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
    }
    float fbm2(vec2 p){
      float v = 0.0, a = 0.5;
      for (int i = 0; i < 4; i++){ v += a * vn(p); p *= 2.07; a *= 0.5; }
      return v;
    }
  `

  /** 柔边白团贴图（浪尖飞沫） */
  function makeSprayTexture() {
    const S = 128
    const cv = document.createElement('canvas')
    cv.width = cv.height = S
    const ctx = cv.getContext('2d')
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2)
    g.addColorStop(0, 'rgba(255,255,255,0.92)')
    g.addColorStop(0.45, 'rgba(238,252,255,0.55)')
    g.addColorStop(0.78, 'rgba(210,240,250,0.16)')
    g.addColorStop(1, 'rgba(200,235,250,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, S, S)
    const tex = new THREE.CanvasTexture(cv)
    tex.colorSpace = THREE.SRGBColorSpace
    return tex
  }
  let sprayTex = null

  /** 浪面轮廓：v=0 浪底 → v=1 卷檐；y 高度，z 向镜头方向的前伸 */
  function waveProfile(v) {
    const y = Math.pow(v, 1.12) * WAVE_H
    const curl = Math.pow(Math.max(0, (v - 0.70) / 0.30), 2.0)
    return [y, curl * WAVE_H * 0.46]
  }
  const waveArc = (u) => -Math.pow(Math.abs(u - 0.5) * 2, 2.0) * 120

  function buildWaveGeometry() {
    const NX = 150
    const NY = 30
    const pos = []
    const uv = []
    const idx = []
    for (let j = 0; j <= NY; j++) {
      const v = j / NY
      const [y, zl] = waveProfile(v)
      for (let i = 0; i <= NX; i++) {
        const u = i / NX
        pos.push((u - 0.5) * WAVE_W, y, zl + waveArc(u))
        uv.push(u, v)
      }
    }
    for (let j = 0; j < NY; j++) {
      for (let i = 0; i < NX; i++) {
        const a = j * (NX + 1) + i
        const b = a + 1
        const c2 = a + NX + 1
        const d = c2 + 1
        idx.push(a, c2, b, b, c2, d)
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setIndex(idx)
    g.computeVertexNormals()
    return g
  }

  /** 海啸巨浪：一道横贯视野的水墙，从远处一路压到眼前 */
  function spawnWaveWall(dir) {
    if (waveWall) {
      scene.remove(waveWall)
      waveWall.geometry.dispose()
      waveWall.material.dispose()
      waveWall = null
    }
    waveDir.copy(dir || new THREE.Vector3(0, 0, 1))
    waveDir.y = 0
    if (waveDir.lengthSq() < 1e-6) waveDir.set(0, 0, 1)
    waveDir.normalize()

    const geo = buildWaveGeometry()
    const uniforms = { uTime: { value: 0 }, uFade: { value: 0 } }
    const mat = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: true,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main(){
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform float uTime, uFade;
        ${WAVE_GLSL}
        void main(){
          float v = vUv.y;
          float x = vUv.x;

          // 浪顶不是一条直线：用噪声把它啃出起伏，远处看才像真浪
          float crest = 0.865 + 0.135 * (fbm2(vec2(x * 4.5, uTime * 0.10)) - 0.5);
          if (v > crest) discard;

          vec3 cBot  = vec3(0.014, 0.062, 0.105);
          vec3 cMid  = vec3(0.040, 0.195, 0.265);
          vec3 cTop  = vec3(0.18, 0.50, 0.60);
          vec3 cFoam = vec3(0.95, 0.99, 1.00);

          vec3 col = mix(cBot, cMid, smoothstep(0.0, 0.48, v));
          col = mix(col, cTop, smoothstep(0.46, 0.82, v));

          // 往下冲的水流竖纹：高频 + 低频叠起来，明暗拉得很开
          float s1 = fbm2(vec2(x * 62.0, v * 1.2 - uTime * 2.0));
          float s2 = fbm2(vec2(x * 17.0, v * 0.8 - uTime * 0.9));
          float streak = smoothstep(0.32, 0.74, s1 * 0.66 + s2 * 0.34);
          col *= 0.60 + streak * 0.78;
          // 浪身里的白色水脉（气泡感）
          float lace = smoothstep(0.64, 0.88, fbm2(vec2(x * 46.0, v * 3.4 - uTime * 2.6)));
          col = mix(col, cFoam, lace * smoothstep(0.12, 0.72, v) * 0.26);

          // 浪峰白沫：只在最上面一条，且被噪声撕开
          float band = smoothstep(0.80, 0.95, v);
          float foamN = fbm2(vec2(x * 22.0 + uTime * 0.7, v * 8.0 - uTime * 2.8));
          col = mix(col, cFoam, band * smoothstep(0.20, 0.66, foamN + band * 0.42) * 0.96);
          // 浪檐下面的暗影，让浪峰有厚度
          col *= 1.0 - smoothstep(0.70, 0.86, v) * 0.22;
          // 浪脊最亮的一条线
          col = mix(col, cFoam, smoothstep(crest - 0.045, crest, v) * 0.9);

          // 横向柱面明暗：中间亮、两侧暗，看起来是弧面而不是一块板
          col *= 0.70 + 0.30 * (1.0 - pow(abs(x - 0.5) * 2.0, 1.7));

          // 底部融进海面、两侧也略淡，边缘不会出现硬直边
          float a = smoothstep(0.0, 0.08, v);
          a *= 1.0 - smoothstep(0.42, 0.5, abs(x - 0.5));
          gl_FragColor = vec4(col, a * uFade);
        }
      `,
    })

    waveWall = new THREE.Mesh(geo, mat)
    waveWall.frustumCulled = false
    waveWall.rotation.y = Math.atan2(-waveDir.x, -waveDir.z)
    waveFrom.copy(camPos)
    waveWall.position.set(
      waveFrom.x + waveDir.x * WAVE_FAR,
      0,
      waveFrom.z + waveDir.z * WAVE_FAR
    )
    waveWall.visible = true

    // 浪尖飞沫
    if (!sprayTex) sprayTex = makeSprayTexture()
    const spray = []
    for (let i = 0; i < 46; i++) {
      const u = 0.12 + Math.random() * 0.76
      const [y, zl] = waveProfile(0.90 + Math.random() * 0.1)
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: sprayTex,
          transparent: true,
          depthWrite: false,
          opacity: 0.26 + Math.random() * 0.28,
        })
      )
      const s = 12 + Math.random() * 22
      sp.scale.set(s, s * 0.82, 1)
      sp.position.set((u - 0.5) * WAVE_W, y + Math.random() * 7 + 2, zl + waveArc(u) + 3.5)
      sp.userData.baseY = sp.position.y
      sp.userData.ph = Math.random() * Math.PI * 2
      spray.push(sp)
      waveWall.add(sp)
    }
    waveWall.userData.spray = spray
    waveWall.userData.uniforms = uniforms

    scene.add(waveWall)
    waveWallT = 0
  }

  function updateStorm(dt, time) {
    // 强度平滑趋近目标（风暴要来得快，才有压迫感）
    stormK += (stormTarget - stormK) * Math.min(1, dt * 2.2)
    if (Math.abs(stormTarget - stormK) < 0.004) stormK = stormTarget
    setWaterStorm(stormK)
    sea.mesh.material.uniforms.uStorm.value = stormK

    // 乌云穹顶：随风暴淡入，闪电时整片云透亮
    stormCanopy.visible = stormK > 0.008
    if (stormCanopy.visible) {
      canopyUniforms.uTime.value = time
      canopyUniforms.uStorm.value = stormK
      canopyUniforms.uFlash.value = flashK
    }

    // 暴雨粒子
    if (stormK > 0.02) {
      ensureRain()
      rain.visible = true
      rain.material.opacity = stormK * 0.5
      rain.position.set(camPos.x, 0, camPos.z)
      const pos = rain.geometry.attributes.position.array
      for (let i = 0; i < RAIN_COUNT; i++) {
        const v = rainVel[i]
        pos[i * 3 + 1] -= v * dt
        pos[i * 3] += v * 0.16 * dt            // 风斜
        if (pos[i * 3 + 1] < 0) {
          pos[i * 3 + 1] = rand(52, 70)
          pos[i * 3] = rand(-74, 74)
          pos[i * 3 + 2] = rand(-74, 74)
        }
      }
      rain.geometry.attributes.position.needsUpdate = true
    } else if (rain) {
      rain.visible = false
    }

    // ---------- 环境音：雨声 + 浪声跟着风暴一起涨落 ----------
    stormAudioAcc += dt
    if (stormAudioAcc > 0.25) {
      stormAudioAcc = 0
      setStormAudio(stormK)
    }
    // 巨浪拍岸：风暴越猛，拍得越频繁越响
    if (stormK > 0.45) {
      crashTimer -= dt
      if (crashTimer <= 0) {
        waveCrash(Math.min(1, stormK * 0.6 + 0.4))
        crashTimer = rand(2.0, 4.2) * (1.25 - stormK * 0.35)
      }
    } else {
      crashTimer = rand(1.2, 2.6)
    }

    // 闪电调度：乌云一压顶就开始闪（stormK 0.14 起），越猛越频繁
    flashK = Math.max(0, flashK - dt * 4.6)
    if (bolt) {
      boltT -= dt
      if (boltT <= 0) {
        scene.remove(bolt)
        bolt.geometry.dispose()
        bolt = null
      } else {
        // 双闪：亮 → 暗 → 亮
        bolt.material.opacity = boltT > 0.15 ? 1 : (boltT > 0.09 ? 0.25 : 0.85)
      }
    }
    // 连锁闪电：主雷落下后隔 0.1~0.3 秒再补一条，像整片天被撕开
    if (chainT > 0) {
      chainT -= dt
      if (chainT <= 0) {
        chainT = 0
        strikeBolt(true)
      }
    }
    if (stormK > 0.14) {
      boltTimer -= dt
      if (boltTimer <= 0) {
        strikeBolt()
        boltTimer = rand(0.55, 2.4) * (1.25 - stormK * 0.55)
      }
    }

    // 海啸巨浪：从远处一路压到镜头前（越近越大），最后在眼前散掉
    if (waveWallT >= 0 && waveWall) {
      waveWallT += dt
      const k = Math.min(1, waveWallT / WAVE_T)
      if (k >= 1) {
        waveWall.visible = false
        scene.remove(waveWall)
        waveWall.geometry.dispose()
        waveWall.material.dispose()
        waveWall = null
        waveWallT = -1
      } else {
        const d = WAVE_END + (WAVE_FAR - WAVE_END) * (1 - Math.pow(k, 1.12))
        waveWall.position.set(waveFrom.x + waveDir.x * d, 0, waveFrom.z + waveDir.z * d)
        const u = waveWall.userData.uniforms
        u.uTime.value += dt
        // 起步淡入 → 冲过来时全不透明 → 最后 18% 消散
        const fin = Math.min(1, k / 0.10)
        const fout = k > 0.82 ? Math.max(0, 1 - (k - 0.82) / 0.18) : 1
        u.uFade.value = fin * fout
        // 飞沫上飘
        const spray = waveWall.userData.spray
        for (let i = 0; i < spray.length; i++) {
          const sp = spray[i]
          sp.position.y = sp.userData.baseY + Math.sin(time * 0.9 + sp.userData.ph) * 2.4
          sp.material.rotation += dt * 0.25
        }
      }
    }

    // 岸边的拍岸浪线不在这里驱动：两座岛共用海面着色器里的 surge 浪线
    //（north shore 那条随 uStorm 变快变亮的白浪），保证观感一致。
  }

  /** 设置风暴强度 0~1（engine 在海啸警告/登陆/结束时驱动） */
  function setStorm(k) {
    stormTarget = Math.max(0, Math.min(1, k))
    unlockAudio()
  }
  /** 用户点击「进入游戏」后调用：解锁音频并起常驻的海浪环境声 */
  function enableAudio() {
    unlockAudio()
    startAmbience()
    setWaveLevel(0.03)
  }
  /** 海啸登陆瞬间：巨浪墙压向岛屿 */
  function startTsunami(dir) {
    spawnWaveWall(dir)
    // 整面水墙压过来的轰鸣，和视觉上的巨浪同步
    tsunamiRoar()
  }
  function endTsunami() {
    stormTarget = 0
    if (waveWall) waveWall.visible = false
    waveWallT = -1
  }

  function update(time, dayTime) {
    const now = performance.now()
    const dt = Math.min((now - lastT) / 1000, 0.1)
    lastT = now

    // 海草摆动
    for (const w of seaWeeds) {
      w.rotation.z = Math.sin(time * w.userData.speed + w.userData.phase) * w.userData.amp
    }
    for (const w of glbWeeds) {
      w.rotation.z = Math.sin(time * w.userData.speed + w.userData.phase) * w.userData.amp
    }
    // 珊瑚微摆
    for (const m of swayMaterials) m.userData.uTime.value = time
    // 水下光斑呼吸
    for (let i = 0; i < godRays.length; i++) {
      godRays[i].material.opacity = godRays[i].userData.base * (0.75 + 0.25 * Math.sin(time * 0.5 + i))
    }
    // 岸边浪花不再有独立贴片：两座岛的水线全部交给海面着色器

    // ---------- 太阳（固定正午，保留接口） ----------
    // ---------- 昼夜：太阳 / 天空 / 灯光 / 雾 / 海色 一起推进 ----------
    applyCycle(dayTime)
    const dayF = lastDayF

    // 云漂移（缓慢横移 + 轻微上下浮动）；颜色由 applyCycle 统一上色
    for (const c of clouds) {
      c.position.x += c.userData.speed * dt
      if (c.position.x > 940) c.position.x = -940
      c.position.y = c.userData.baseY + Math.sin(time * 0.12 + c.userData.bob) * 5
    }

    // 椰树 / 阔叶树随风轻摆
    getPalmMaterial().userData.uTime.value = time
    getBroadleafMaterial().userData.uTime.value = time

    // 家的栅栏门感应 + 夜间灯具
    if (homeIsland) homeIsland.update(dt, homePlayerPos, lastNightK)

    // 粉红章鱼：装饰物，缓慢摆腕
    for (const oc of octopuses) oc.update(dt, time)

    // 沙滩螃蟹：横着爬 + 摆腿
    for (const cf of crabFields) cf.userData.update?.(dt, time)

    // ---------- 环境音调度：海鸥偶尔叫，鲸鱼偶尔唱 ----------
    gullTimer -= dt
    if (gullTimer <= 0) {
      /* 风暴天海鸥不躲，反而叫得更惨：天越黑，声音越长、越往下掉。
         半强度以上换成「哀鸣」，这是海啸前最直接的生物预警。 */
      if (stormK < 0.5) {
        gullCry()
        gullTimer = rand(8, 20) * (1 + stormK * 1.6)
      } else {
        gullCrySad()
        gullTimer = rand(5, 11) * (1 + stormK * 0.8)
      }
    }
    whaleTimer -= dt
    if (whaleTimer <= 0) {
      whaleSong()
      whaleTimer = rand(40, 90)
    }

    // 海面
    sea.update(time, sunDirV, sunCol, 0.78 * (1 - lastNightK * 0.85))
    seabedMat.uniforms.uTime.value = time

    // 风暴 / 海啸（暴雨 · 闪电 · 巨浪墙）
    updateStorm(dt, time)
  }

  // 相机位置同步（海面 / 海底着色器需要）
  function setBoatState(x, z, yaw) {
    // 剪裁用的尺寸必须和船壳一致：短了船头船尾会漏进海水
    sea.setBoatState(x, z, yaw, BOAT_HALF_W, BOAT_LEN / 2)
  }
  const camPos = new THREE.Vector3(0, 8, 0)
  function setCameraPos(p) {
    camPos.copy(p)
    sea.setCameraPos(p)
    seabedMat.uniforms.uCamPos.value.copy(p)
    // 天空穹顶跟着相机走：穹顶固定在世界原点时，船开远了
    // 远侧的天球会被相机远平面切掉，天上会缺一块变成纯黑。
    sky.position.set(p.x, 0, p.z)
  }

  function getDayInfo() {
    return { dayF: lastDayF }
  }

  // ==================== 环境 GLB 资产加载 ====================
  async function loadEnvironment(loader, baseUrl) {
    try {
      const [rockA, rockB, rockC, weed] = await Promise.all([
        loadGLB(loader, baseUrl + 'rock_a.glb'),
        loadGLB(loader, baseUrl + 'rock_b.glb'),
        loadGLB(loader, baseUrl + 'rock_c.glb'),
        loadGLB(loader, baseUrl + 'seaweed_alt.glb'),
      ])

      function settle(obj, depth) {
        const box = new THREE.Box3().setFromObject(obj)
        obj.position.y += depth - box.min.y
      }
      function shadowify(root) {
        root.traverse((o) => { if (o.isMesh) o.castShadow = true })
      }
      /** 把 GLB 自带的材质转成受光材质，保留贴图（不再整片纯色覆盖） */
      function litMaterials(root, tint = null) {
        root.traverse((m) => {
          if (!m.isMesh) return
          const mats = [].concat(m.material)
          const tintColor = typeof tint === 'function'
            ? new THREE.Color(tint(m) || '#ffffff')
            : (tint ? new THREE.Color(tint) : null)
          for (let i = 0; i < mats.length; i++) {
            const mm = mats[i]
            // 保留 glTF 的法线、ORM、透明裁切及物理材质扩展。只为局部调色复制材质。
            if (tintColor && mm.color) {
              mats[i] = mm.clone()
              mats[i].color.multiply(tintColor)
            }
          }
          m.material = mats.length === 1 ? mats[0] : mats
        })
      }

      // ---------- 礁石（42 块，靠近珊瑚区） ----------
      const rockModels = [rockA.scene, rockB.scene, rockC.scene]
      const rockTints = ['#78806f', '#6d7a6c', '#847d6c', '#67756d', '#7d7465']
      // 每个 GLB 原始尺寸差很多：先量出来，再统一定到「现实尺度的礁石」大小，
      // 否则 1.35 倍缩放会把石头放到 25 米宽、14 米高，直接穿出沙滩。
      const rockNat = rockModels.map((src) => {
        const b = new THREE.Box3().setFromObject(src)
        const w = b.max.x - b.min.x
        const d = b.max.z - b.min.z
        return Math.max(w, d, 0.001)
      })
      for (let i = 0; i < 42; i++) {
        const src = rockModels[i % 3]
        const inst = src.clone(true)
        shadowify(inst)
        litMaterials(inst, pick(rockTints))
        const a = rand(Math.PI * 2)
        // 出生点周围留空：礁石从 40m 外才开始出现，避免挡住船与镜头
        const r = rand(40, 320)
        // 目标宽度 1.8~5.2 米（水下礁石，不抢珊瑚的戏）
        const s = rand(1.8, 5.2) / rockNat[i % 3]
        inst.scale.setScalar(s)
        inst.position.set(Math.cos(a) * r, 0, Math.sin(a) * r)
        inst.rotation.set(rand(-0.3, 0.3), rand(Math.PI * 2), rand(-0.3, 0.3))
        settle(inst, OCEAN.floorDepth)
        floorGroup.add(inst)
      }

      // ---------- 海草（130 根 GLB，随流飘动） ----------
      const weedTints = ['#2f8f4e', '#3fa85c', '#54bd6a', '#2d7f5e', '#63c47a']
      const weedNatH = (() => {
        const b = new THREE.Box3().setFromObject(weed.scene)
        return Math.max(b.max.y - b.min.y, 0.001)
      })()
      for (let i = 0; i < 130; i++) {
        const inst = weed.scene.clone(true)
        shadowify(inst)
        litMaterials(inst, pick(weedTints))
        // 同样按原始高度归一化，保证海草落在 1.4~3 米的现实区间
        inst.scale.setScalar(rand(1.4, 3.0) / weedNatH)
        const a = rand(Math.PI * 2)
        const r = rand(5, 280)
        inst.position.set(Math.cos(a) * r, 0, Math.sin(a) * r)
        inst.rotation.y = rand(Math.PI * 2)
        settle(inst, OCEAN.floorDepth)
        inst.userData = { phase: rand(Math.PI * 2), speed: rand(0.9, 1.7), amp: rand(0.12, 0.22) }
        floorGroup.add(inst)
        glbWeeds.push(inst)
      }

      // ---------- 度假沙滩岛装饰：遮阳伞 + 沙滩躺椅（成对摆放） ----------
      const P = islandAnchor.pos
      const STRIPES = [
        ['#7fc4f2', '#ffffff'], ['#ff9db4', '#ffffff'], ['#ffd166', '#ffffff'],
        ['#63d69d', '#ffffff'], ['#a9b8ff', '#ffffff'],
      ]
      /** 帆布条纹贴图（躺椅 / 伞面共用，做出织物质感） */
      function stripeTex(c1, c2) {
        const c = document.createElement('canvas')
        c.width = 128
        c.height = 128
        const x = c.getContext('2d')
        x.fillStyle = c2
        x.fillRect(0, 0, 128, 128)
        x.fillStyle = c1
        for (let i = 0; i < 8; i++) x.fillRect(i * 16, 0, 8, 128)
        // 一点点布纹噪点
        for (let i = 0; i < 900; i++) {
          x.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`
          x.fillRect(Math.random() * 128, Math.random() * 128, 2, 1)
        }
        const t = new THREE.CanvasTexture(c)
        t.colorSpace = THREE.SRGBColorSpace
        t.wrapS = t.wrapT = THREE.RepeatWrapping
        return t
      }

      const woodMat = new THREE.MeshStandardMaterial({ color: '#c99a63', roughness: 0.72 })
      const woodDark = new THREE.MeshStandardMaterial({ color: '#9c7042', roughness: 0.78 })

      /**
       * 一把帆布沙滩椅（参考用户提供图片）：
       * 木侧梁 + 后撑腿 + 交叉撑杆，蓝白条纹帆布连成座面与陡斜靠背
       */
      function makeLounger(c1, c2) {
        const grp = new THREE.Group()
        const tex = stripeTex(c1, c2)
        tex.repeat.set(3, 3)
        const fabric = new THREE.MeshPhysicalMaterial({
          map: tex, roughness: 0.85, metalness: 0, sheen: 0.6,
          sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.65,
          side: THREE.DoubleSide,
        })
        const wood = woodMat
        const woodD = woodDark

        /** 沿两点放一根圆柱 */
        function rod(x, y0, z0, y1, z1, r, mat, seg = 7) {
          const dy = y1 - y0
          const dz = z1 - z0
          const len = Math.hypot(dy, dz)
          const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat)
          m.position.set(x, (y0 + y1) / 2, (z0 + z1) / 2)
          m.rotation.x = Math.atan2(dz, dy) * -1   // +y 转向 (0, dy, dz)
          grp.add(m)
          return m
        }

        // 两侧主梁：前脚 (y0.05,z0.46) → 椅背顶 (y1.06,z-0.60)
        for (const sx of [1, -1]) {
          rod(sx * 0.30, 0.05, 0.46, 1.06, -0.60, 0.026, wood)
          // 后撑腿
          rod(sx * 0.30, 0.03, -0.80, 0.66, -0.42, 0.024, woodD)
          // 前腿
          rod(sx * 0.30, 0.03, 0.50, 0.55, 0.34, 0.024, woodD)
          // 交叉撑杆（前低 → 后高，与主梁交叉）
          rod(sx * 0.285, 0.10, 0.34, 0.80, -0.30, 0.018, woodD)
        }
        // 前后脚横向木 + 椅背顶横木
        for (const [y, z] of [[0.028, 0.48], [0.028, -0.80]]) {
          const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.62, 6), woodD)
          bar.rotation.z = Math.PI / 2
          bar.position.set(0, y, z)
          grp.add(bar)
        }
        const topBar = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.62, 6), wood)
        topBar.rotation.z = Math.PI / 2
        topBar.position.set(0, 1.06, -0.60)
        grp.add(topBar)

        // 帆布吊面：沿侧梁的曲线条带（座面缓 → 靠背陡），带 UV 让条纹沿布面走
        const pts = [
          [0.355, 0.44], [0.375, 0.16], [0.44, -0.08], [0.74, -0.36], [1.03, -0.575],
        ]
        const W = 0.27
        const pos = []
        const uvs = []
        const idx = []
        for (let i = 0; i < pts.length; i++) {
          const [y, z] = pts[i]
          pos.push(-W, y, z, W, y, z)
          const v = (i / (pts.length - 1)) * 3
          uvs.push(0, v, 1, v)
        }
        for (let i = 0; i < pts.length - 1; i++) {
          const a2 = i * 2
          idx.push(a2, a2 + 2, a2 + 1, a2 + 1, a2 + 2, a2 + 3)
        }
        const cloth = new THREE.BufferGeometry()
        cloth.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
        cloth.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
        cloth.setIndex(idx)
        cloth.computeVertexNormals()
        grp.add(new THREE.Mesh(cloth, fabric))
        return grp
      }

      // 8 组：每把伞下都配一把躺椅，椅子朝海、伞罩住椅子
      for (let i = 0; i < 8; i++) {
        const pal = STRIPES[i % STRIPES.length]
        const a0 = (i / 8) * Math.PI * 2 + rand(-0.18, 0.18)
        const rr = rand(22.5, 30)      // 只放沙滩上（草坪半径 20.5 之外）
        const cx = P.x + Math.cos(a0) * rr
        const cz = P.z + Math.sin(a0) * rr
        // 避开石子路 / 商店正面
        if (distToPathPt(cx, cz) < 3.6 || Math.hypot(cx - (P.x - 6.5), cz - (P.z + 4)) < 13) continue

        const umb = new THREE.Group()
        // 伞杆
        const pole = new THREE.Mesh(
          new THREE.CylinderGeometry(0.05, 0.065, 2.55, 8),
          new THREE.MeshStandardMaterial({ color: '#e6dccb', roughness: 0.6 })
        )
        pole.position.y = 1.275
        umb.add(pole)
        // 伞骨圆环
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.02, 6, 12), woodDark)
        ring.rotation.x = Math.PI / 2
        ring.position.y = 2.35
        umb.add(ring)
        // 伞面（条纹 + 白色伞边），伞尖朝上
        const canopyTex = stripeTex(pal[0], pal[1])
        canopyTex.repeat.set(6, 1)
        const canopy = new THREE.Mesh(
          new THREE.ConeGeometry(1.95, 0.62, 16, 1, true),
          new THREE.MeshPhysicalMaterial({
            map: canopyTex, roughness: 0.84, metalness: 0,
            sheen: 0.8, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.55,
            side: THREE.DoubleSide,
          })
        )
        canopy.position.y = 2.55
        umb.add(canopy)
        const trim = new THREE.Mesh(
          new THREE.TorusGeometry(1.94, 0.035, 6, 24),
          new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 })
        )
        trim.rotation.x = Math.PI / 2
        trim.position.y = 2.245
        umb.add(trim)
        // 伞尖
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.18, 8), woodMat)
        tip.position.y = 2.92
        umb.add(tip)

        // 躺椅：朝岛外（海的方向），放在伞下靠外一侧
        const out = new THREE.Vector2(Math.cos(a0), Math.sin(a0))
        const chair = makeLounger(pal[0], pal[1])
        chair.position.set(cx + out.x * 0.55, 0.02, cz + out.y * 0.55)
        chair.rotation.y = -a0 + Math.PI / 2 - Math.PI / 2   // 靠背朝岛内，面朝海
        chair.rotation.y = -a0
        settle(chair, 0.02)

        umb.position.set(cx, 0.02, cz)
        umb.rotation.y = rand(Math.PI * 2)
        settle(umb, 0.02)
        islandGroup.add(umb, chair)
        const sand = groundY(cx, cz) ?? 0.02
        coastProps.push({ name: 'patio-umbrella', old: umb, width: 3.45, depth: 3.45, yaw: umb.rotation.y, ground: sand - 0.04 })
        chair.position.set(cx + out.x * 1.17, chair.position.y, cz + out.y * 1.17)
        coastProps.push({ name: 'sun-lounger', old: chair, width: 1.03, depth: 2.2, yaw: Math.PI / 2 - a0, ground: (groundY(chair.position.x, chair.position.z) ?? sand) - 0.025 })
      }
      // ---------- 商店：一层蓝白大平房（正面朝向沙滩，门楣上挂大招牌） ----------
      const shopPos = { x: P.x - 6.5, z: P.z + 4 }
      const villa = createShopVilla()
      coastShop = villa
      villa.position.set(shopPos.x, 0.16, shopPos.z)
      islandGroup.add(villa)
      shopPosOut = shopPos
      shopBoxOut = { x: shopPos.x, z: shopPos.z - 0.1, hw: 9.88, hd: 6.03 }

      // 别墅门前的货摊：木箱 + 木桶 + 小货架，强化“这就是商店”的氛围
      {
        const crateMat = new THREE.MeshStandardMaterial({ color: '#c98a4b', roughness: 0.8 })
        const barrelMat = new THREE.MeshStandardMaterial({ color: '#9a6a3c', roughness: 0.82 })
        for (const [cx, cz, s] of [[-7.3, -7.2, 0.9], [-6.2, -7.4, 0.7], [7.3, -7.2, 0.9], [6.2, -7.4, 0.65]]) {
          const crate = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), crateMat)
          crate.position.set(shopPos.x + cx, 0.16 + s / 2, shopPos.z + cz)
          crate.rotation.y = rand(-0.4, 0.4)
          islandGroup.add(crate)
          coastProps.push({ name: s > 0.8 ? 'fish-crate-catch' : 'apple-crate', old: crate, width: s, depth: s, yaw: Math.PI + crate.rotation.y, ground: 0.16 })
        }
        for (const [bx, bz] of [[-10.7, -3.4], [10.7, -3.4]]) {
          const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.95, 12), barrelMat)
          barrel.position.set(shopPos.x + bx, 0.62, shopPos.z + bz)
          islandGroup.add(barrel)
          const hoop = new THREE.Mesh(
            new THREE.TorusGeometry(0.45, 0.035, 6, 16),
            new THREE.MeshStandardMaterial({ color: '#6b5236', roughness: 0.6, metalness: 0.4 })
          )
          hoop.rotation.x = Math.PI / 2
          hoop.position.set(shopPos.x + bx, 0.85, shopPos.z + bz)
          islandGroup.add(hoop)
          coastProps.push({ name: 'rum-barrel', old: barrel, extra: hoop, width: 0.85, depth: 1.35, yaw: Math.PI, ground: 0.16 })
        }
      }

      // ---------- 别墅后院：几块礁石 + 灌木，避免岛心一片空旷 ----------
      {
        // 程序化礁石：二十面体顶点点扰动 → 粗糙的天然石块
        const makeRock = (sz) => {
          const geo = new THREE.IcosahedronGeometry(sz, 1)
          const pos = geo.attributes.position
          const v = new THREE.Vector3()
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i)
            const k = 1 + 0.24 * Math.sin(v.x * 3.1 + v.y * 2.2) * Math.cos(v.z * 2.7 + 1.3)
            v.multiplyScalar(k)
            v.y *= 0.78
            pos.setXYZ(i, v.x, v.y, v.z)
          }
          geo.computeVertexNormals()
          return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
            color: pick(['#8f8b7c', '#7c8274', '#9a9384', '#71786f']),
            roughness: 0.92, flatShading: true,
          }))
        }
        const backRocks = [
          [-13.5, 9.5, 1.6], [-9.2, 12.4, 1.1], [-4.6, 13.2, 2.0],
          [1.2, 11.6, 1.3], [5.4, 13.0, 1.7], [-15.4, 13.6, 0.9],
        ]
        for (const [dx, dz, sz] of backRocks) {
          const rock = makeRock(sz)
          rock.position.set(shopPos.x + dx, 0.16 + sz * 0.22, shopPos.z + dz)
          rock.rotation.set(rand(-0.2, 0.2), rand(Math.PI * 2), rand(-0.2, 0.2))
          islandGroup.add(rock)
        }
        // 后院灌木（深绿团 + 少量花色点缀）
        const bushMat = new THREE.MeshStandardMaterial({ color: '#3f8f4a', roughness: 0.9, flatShading: true })
        const bushMat2 = new THREE.MeshStandardMaterial({ color: '#54a85c', roughness: 0.9, flatShading: true })
        for (let i = 0; i < 14; i++) {
          const a = rand(Math.PI * 2)
          const r = rand(9, 16)
          const bx = shopPos.x + Math.cos(a) * r * 1.15
          const bz = shopPos.z + Math.abs(Math.sin(a)) * r
          const s = rand(0.5, 1.15)
          const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 0), i % 2 ? bushMat : bushMat2)
          bush.position.set(bx, 0.16 + s * 0.55, bz)
          bush.scale.y = rand(0.7, 1.0)
          islandGroup.add(bush)
          if (i % 3 === 0) {
            const flower = new THREE.Mesh(
              new THREE.IcosahedronGeometry(s * 0.22, 0),
              new THREE.MeshStandardMaterial({ color: pick(['#ff8fb1', '#ffd166', '#ff9f68', '#e07bff']), roughness: 0.8 })
            )
            flower.position.set(bx + rand(-0.3, 0.3), 0.16 + s * 0.95, bz + rand(-0.3, 0.3))
            islandGroup.add(flower)
          }
        }
      }

      // ---------- 石子小路：从沙滩水线一路铺到商店门口 ----------
      {
        // 沙滩表面高度（复刻 beach 的起伏公式，石子才不会浮空或陷进沙里）
        const sandY = (wx, wz) => {
          const lx = wx - ISLAND_POS.x
          const ly = -(wz - ISLAND_POS.z)
          const d = Math.sqrt(lx * lx + ly * ly) / ISLAND.beachRadius
          const bump =
            Math.sin(lx * 0.22) * Math.cos(ly * 0.19) * 0.18 +
            Math.sin(lx * 0.55 + 1.2) * 0.06
          return 0.14 + bump * Math.max(0, 1 - d * 0.9)
        }
        // 地面高度：沙滩起伏 + 草地平台（石子要压在草坪上，不能陷到草底下消失）
        const groundY = (wx, wz) => {
          const s = sandY(wx, wz)
          const gx = wx - GRASS_CX
          const gz = wz - GRASS_CZ
          const gr = Math.hypot(gx, gz)
          // 草地是 CircleGeometry 旋转来的，几何 y 对应世界 -z
          const a = Math.atan2(-gz, gx)
          const k =
            1 + 0.15 * Math.sin(a * 3 + 0.6) + 0.09 * Math.sin(a * 7 + 2.1) + 0.05 * Math.sin(a * 11 + 4.4)
          return gr < 17 * k - 0.2 ? Math.max(s, 0.315) : s
        }
        const stoneMats = ['#c9c2b2', '#b8b2a2', '#d5cec0', '#a8a496', '#cfc6b4'].map(
          (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.92, flatShading: true })
        )
        const pathCurve = new THREE.CatmullRomCurve3(
          (pathXZ || []).map(([px, pz]) => new THREE.Vector3(px, 0, pz))
        )
        const stoneGeo = new THREE.CylinderGeometry(1, 1.04, 1, 7)
        const N = 44
        for (let i = 0; i <= N; i++) {
          const t = i / N
          const p = pathCurve.getPoint(t)
          const tan = pathCurve.getTangent(t)
          const side = new THREE.Vector3(-tan.z, 0, tan.x).normalize()
          // 每一排 2 块石板，左右略错开，铺成不规则的石子路
          for (const s of [-1, 1]) {
            if (Math.random() < 0.14) continue   // 偶尔缺一块，别太规整
            const off = s * rand(0.34, 0.5)
            const px = p.x + side.x * off + rand(-0.08, 0.08)
            const pz = p.z + side.z * off + rand(-0.08, 0.08)
            const r = rand(0.24, 0.4)
            const slab = new THREE.Mesh(stoneGeo, pick(stoneMats))
            slab.position.set(px, groundY(px, pz) + 0.045, pz)
            slab.scale.set(r, 0.11, r * rand(0.8, 1.15))
            slab.rotation.y = rand(Math.PI * 2)
            islandGroup.add(slab)
          }
          // 路肩碎石
          if (i % 2 === 0) {
            for (let k = 0; k < 2; k++) {
              const s = Math.random() < 0.5 ? 1 : -1
              const off = s * rand(0.62, 0.95)
              const px = p.x + side.x * off
              const pz = p.z + side.z * off
              const pebble = new THREE.Mesh(stoneGeo, pick(stoneMats))
              pebble.position.set(px, groundY(px, pz) + 0.025, pz)
              const ps = rand(0.07, 0.14)
              pebble.scale.set(ps, 0.05, ps * rand(0.8, 1.2))
              pebble.rotation.y = rand(Math.PI * 2)
              islandGroup.add(pebble)
            }
          }
        }
      }

      // ---------- 水面礁石（露出水面，固体碰撞体 + 浪花） ----------
      const surfaceRocks = [
        { x: -150, z: 40, r: 6.0 },
        { x: 120, z: -80, r: 5.5 },
        { x: 60, z: 180, r: 6.5 },
        { x: -60, z: -140, r: 5.0 },
      ]
      const waterRockTints = ['#8a8578', '#7a7164', '#94897a', '#6f7468']
      for (let ri = 0; ri < surfaceRocks.length; ri++) {
        const rc = surfaceRocks[ri]
        const inst = rockModels[ri % 3].clone(true)
        shadowify(inst)
        litMaterials(inst, waterRockTints[ri % waterRockTints.length])
        inst.scale.setScalar((rc.r * rand(1.5, 1.9)) / rockNat[ri % 3])
        inst.position.set(rc.x, OCEAN.seaLevel + 0.7, rc.z)
        inst.rotation.set(rand(-0.2, 0.2), rand(Math.PI * 2), rand(-0.2, 0.2))
        // 按包围盒把礁石“按”进水里：旧版直接给固定 y，
        // GLB 原点不在底部时会整块悬在水面上方，远看像浮在空中的石头。
        inst.updateMatrixWorld(true)
        const rb = new THREE.Box3().setFromObject(inst)
        const rockH = Math.max(rb.max.y - rb.min.y, 0.5)
        inst.position.y += (OCEAN.seaLevel - rockH * 0.32) - rb.min.y
        scene.add(inst)
        // 礁石周围浪花
        const foamRing = new THREE.Mesh(
          new THREE.RingGeometry(rc.r * 0.9, rc.r * 1.32, 40),
          new THREE.MeshBasicMaterial({
            color: 0xffffff, transparent: true, opacity: 0.26,
            side: THREE.DoubleSide, depthWrite: false,
          })
        )
        foamRing.rotation.x = -Math.PI / 2
        foamRing.position.set(rc.x, OCEAN.seaLevel + 0.12, rc.z)
        foamRing.renderOrder = 11
        scene.add(foamRing)
        colliders.push({ x: rc.x, z: rc.z, r: rc.r })
      }

      islandDecor.loaded = true
    } catch (e) {
      console.warn('环境 GLB 加载失败（保留程序化环境）:', e)
    }
    await dressCoast(loader, baseUrl, homeIsland, coastShop, coastProps, crabFields, islandGroup)
    coastProps.length = 0
  }

  // ==================== 家：斜对面的第二座岛 ====================
  {
    homeIsland = createHomeIsland({
      sandTexture: makeSandTexture(6, 512),
      toward: { x: ISLAND_POS.x, z: ISLAND_POS.z },
    })
    scene.add(homeIsland.group)
    // 让海面着色器知道第二座岛的位置（浅滩 + 拍岸浪 + 水下台地）
    sea.setIsland2(HOME.x, HOME.z, HOME.beachRadius)
    seabedMat.uniforms.uIsland2.value.set(HOME.x, HOME.z, HOME.beachRadius)
  }

  // ==================== 沙滩贝壳（两座岛，撒在靠近水线的沙面上） ====================
  {
    // 商店岛：草坪半径 ~17，沙滩到 40 —— 撒在草坪外圈的沙地上，避开石子小路
    const shopShells = createShellField({
      count: 124,
      cx: ISLAND_POS.x,
      cz: ISLAND_POS.z,
      rMin: 20.5,
      rMax: 36,
      groundY: (x, z) => groundY(x, z),
      avoid: (x, z) => distToPathPt(x, z) < 2.6,
    })
    scene.add(shopShells)
    // 家岛：草坪 19.6，沙滩到 36
    const homeShells = createShellField({
      count: 108,
      cx: HOME.x,
      cz: HOME.z,
      rMin: 21.5,
      rMax: 34.5,
      groundY: (x, z) => groundY(x, z),
    })
    scene.add(homeShells)
  }

  // ==================== 家岛沙滩：小石块 ====================
  {
    // 撒在草坪（19.6）以外的沙地上，避开从水线通往院门的石板路
    const pebbles = createPebbleField({
      count: 132,
      cx: HOME.x,
      cz: HOME.z,
      rMin: 20.6,
      rMax: 32.5,
      groundY: (x, z) => groundY(x, z),
      avoid: (x, z) => {
        const l = homeIsland.toLocal(x, z)
        return Math.abs(l.x) < 3.0 && l.z < 4.5
      },
      scale: [0.10, 0.40],
    })
    scene.add(pebbles)
  }

  // ==================== 家岛沙滩：珊瑚枝 ====================
  {
    // 被浪打断冲上来的珊瑚枝，多半聚在水线附近
    const coralSticks = createCoralStickField({
      count: 42,
      cx: HOME.x,
      cz: HOME.z,
      rMin: 23,
      rMax: 32.5,
      groundY: (x, z) => groundY(x, z),
      avoid: (x, z) => {
        const l = homeIsland.toLocal(x, z)
        return Math.abs(l.x) < 2.4 && l.z < 4.5
      },
      scale: [0.85, 1.7],
    })
    scene.add(coralSticks)
  }

  // ==================== 家岛沙滩：小螃蟹 ====================
  {
    const crabs = createCrabField({
      count: 8,
      cx: HOME.x,
      cz: HOME.z,
      rMin: 22.5,
      rMax: 31.5,
      groundY: (x, z) => groundY(x, z),
      avoid: (x, z) => {
        const l = homeIsland.toLocal(x, z)
        return Math.abs(l.x) < 2.6 && l.z < 4.5
      },
      walkRatio: 0.72,
    })
    scene.add(crabs)
    crabFields.push(crabs)
  }

  // ==================== 商店岛沙滩：小石块 ====================
  {
    const pebbles = createPebbleField({
      count: 104,
      cx: ISLAND_POS.x,
      cz: ISLAND_POS.z,
      rMin: 19.5,
      rMax: 34.5,
      groundY: (x, z) => groundY(x, z),
      avoid: (x, z) => distToPathPt(x, z) < 3.0,
      scale: [0.09, 0.36],
    })
    scene.add(pebbles)
  }

  // ==================== 商店岛沙滩：珊瑚枝 ====================
  {
    const coralSticks = createCoralStickField({
      count: 34,
      cx: ISLAND_POS.x,
      cz: ISLAND_POS.z,
      rMin: 23,
      rMax: 34.5,
      groundY: (x, z) => groundY(x, z),
      avoid: (x, z) => distToPathPt(x, z) < 2.6,
      scale: [0.85, 1.7],
    })
    scene.add(coralSticks)
  }

  // ==================== 商店岛沙滩：小螃蟹 ====================
  {
    const crabs = createCrabField({
      count: 10,
      cx: ISLAND_POS.x,
      cz: ISLAND_POS.z,
      rMin: 19.5,
      rMax: 33,
      groundY: (x, z) => groundY(x, z),
      avoid: (x, z) => distToPathPt(x, z) < 2.4,
      walkRatio: 0.75,
    })
    scene.add(crabs)
    crabFields.push(crabs)
  }

  // ==================== 粉色章鱼（纯装饰，不可捕捞） ====================
  {
    const spots = [
      { x: -46, z: 40, r: 26 },     // 家 ↔ 商店航道中段
      { x: 58, z: 108, r: 24 },     // 商店岛东北外海
      { x: -78, z: 30, r: 30 },     // 航道西侧
      { x: -150, z: -80, r: 22 },   // 家岛西南外海
      { x: 26, z: 34, r: 40 },      // 中央海域
      { x: -54, z: 58, r: 36 },     // 航道西侧近商店
      { x: -118, z: 6, r: 26 },     // 家岛北侧近海
    ]
    for (const sp of spots) {
      const oc = new PinkOctopus({
        cx: sp.x, cz: sp.z, r: sp.r,
        avoid: [
          { x: ISLAND_POS.x, z: ISLAND_POS.z, r: ISLAND.beachRadius + 7 },
          { x: HOME.x, z: HOME.z, r: HOME.beachRadius + 7 },
        ],
      })
      scene.add(oc.group)
      octopuses.push(oc)
    }
  }

  /**
   * 岛面高度：让玩家脚底踩在真实的沙滩 / 草坪表面上
   * 不在任何岛上时返回 null
   */
  function groundY(x, z) {
    // 商店岛：沙滩起伏（与沙滩网格的 bump 公式一致）
    const dx = x - ISLAND_POS.x
    const dz = z - ISLAND_POS.z
    const d = Math.hypot(dx, dz)
    if (d < ISLAND.beachRadius + 3) {
      const lx = dx
      const ly = -dz      // 圆盘绕 X 轴 -90° 旋转：局部 y = -世界 z
      const dd = d / ISLAND.beachRadius
      const bump =
        Math.sin(lx * 0.22) * Math.cos(ly * 0.19) * 0.18 +
        Math.sin(lx * 0.55 + 1.2) * 0.06
      return 0.14 + bump * Math.max(0, 1 - dd * 0.9)
    }
    // 家岛：草坪（y=0.30）+ 外围沙滩
    if (homeIsland) {
      const l = homeIsland.toLocal(x, z)
      const rGrass = Math.hypot(l.x, l.z - 2)
      if (rGrass < 19.6) return 0.30
      if (Math.hypot(l.x, l.z) < HOME.beachRadius + 2) {
        const bump =
          Math.sin(l.x * 0.2) * Math.cos(l.z * 0.17) * 0.16 +
          Math.sin(l.x * 0.5 + 0.4) * 0.05
        return 0.14 + bump
      }
    }
    return null
  }

  return {
    update,
    groundY,
    setCameraPos,
    setBoatState,
    seaMesh,
    sunDirV,
    /** 船体投影剪裁 uniform（尾迹泡沫要用同一套，才不会画到船身上） */
    get boatCut() { return sea.boatCut },
    loadEnvironment,
    getDayInfo,
    getWaveHeight,
    colliders,
    setHomePlayerPos(x, z) { homePlayerPos.set(x, 0, z) },
    get home() { return homeIsland },
    get octopuses() { return octopuses },
    get dayInfo() { return { dayF: lastDayF, nightK: lastNightK, lowSun: lastLowSun } },
    get shopPos() { return shopPosOut },
    get shopBox() { return shopBoxOut },
    // 风暴 / 海啸
    setStorm,
    enableAudio,
    audioDebug,
    startTsunami,
    endTsunami,
    get storm() { return stormK },
  }
}

/** 生成文字招牌（Canvas → Sprite） */
function makeTextSprite(text, color = '#ffffff', bg = 'transparent') {
  const cv = document.createElement('canvas')
  cv.width = 256
  cv.height = 96
  const ctx = cv.getContext('2d')
  if (bg !== 'transparent') {
    ctx.fillStyle = bg
    ctx.beginPath()
    const r = 16
    ctx.moveTo(r, 0)
    ctx.arcTo(256, 0, 256, 96, r)
    ctx.arcTo(256, 96, 0, 96, r)
    ctx.arcTo(0, 96, 0, 0, r)
    ctx.arcTo(0, 0, 256, 0, r)
    ctx.fill()
  }
  ctx.fillStyle = color
  ctx.font = 'bold 62px "STKaiti", "KaiTi", "Microsoft YaHei", sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 128, 50)
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })
  return new THREE.Sprite(mat)
}
