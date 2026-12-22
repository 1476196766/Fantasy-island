/**
 * ============================================================
 *  人鱼王国 · 水下场景与玩法（mermaidKingdom.js）
 * ------------------------------------------------------------
 *  这是一个独立的三维场景（自己的 scene + camera），由引擎在主循环里
 *  切换渲染。包含：
 *    · 出生用的小海岸岛（海面之上，天空 / 太阳 / 浅海）
 *    · 海底沙床（程序化沙丘 + 焦散光斑）
 *    · 沉睡之城：珍珠宫殿群、珊瑚尖塔、金色拱门、发光窗
 *    · 公主的宫殿（最大、最豪华）与囚笼、人鱼公主
 *    · 满海底的珠宝（实例化渲染，可拾取换钥匙碎片）
 *    · 光柱、气泡、鱼群等氛围
 *
 *  玩法状态机也在这里：intro → card → ready → dive → quest → collect
 *  → key → rescue → rescueDialogue → gift → outro → choice → victory。
 *  gift 阶段屏幕中央展示「超级万年珍珠」，点击屏幕收下后公主补一句台词。
 *  对白 / HUD 通过 hooks 交给 Vue 显示。
 * ============================================================
 */
import * as THREE from 'three'
import { reef, shellRoof } from './reef.js'
import { KingdomSolids } from './kingdomSolids.js'
import { KINGDOM, KEY, JEWELS, JEWEL_COUNT, ISLAND_JEWELS } from './kingdomConfig.js'
import { makePalm, getPalmMaterial } from './flora.js'
import { createCrabField } from './beachProps.js'
import { createMermaid } from './mermaid.js'
import { createPrincessModel } from './princessModel.js'
import { createDiver } from './diver.js'
import { createAnimeGirl } from './character.js'
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { rand, randInt, clamp } from './utils.js'
import { patchKingdomMaterial, patchJewelMaterial, updateKingdomShaders } from './kingdomShaders.js'

const SEABED_Y = KINGDOM.seabedY
const ISLAND_TOP = KINGDOM.island.top   // 岛顶高度：出生点就站在这上面
const SAND_SCALE = 0.135
function sandHeight({ x, z }) {
  const island = KINGDOM.island
  const h = Math.sqrt(Math.max(0, island.r ** 2 - (x - island.x) ** 2 - (z - island.z) ** 2))
  return ISLAND_TOP + (h - island.r) * SAND_SCALE
}
const PLAYER_H = 1.35                   // 人鱼在世界里的身高（米）
const P_Y_OFF = PLAYER_H * 0.5          // 玩家坐标记在身体中心，模型原点在脚底
const TARGET = new THREE.Vector3(KINGDOM.cage.x, KINGDOM.cage.y, KINGDOM.cage.z)
const RESCUE_TIME = 5.6                 // 宫门打开 + 公主慢慢游到玩家面前的演出时长
const TALK_DELAY = 0.6                  // 公主在玩家面前停稳后，隔一小会儿再开口
const OUTRO_TIME = 2.8                  // 「敬请期待」字幕停留多久后出现两个选择
const PRINCESS_SCALE = 1.25             // 公主比玩家高一点：玩家实测 1.35m（潜水装备外形约 1.52m），公主约 1.69m
const GROUND_EPS = 0.03                 // 公主尾巴贴地时离地面的极小间隙
// 公主道谢对白：前两句逐句点击，收下礼物后公主再说第 3 句（pearl），之后才进入「敬请期待」字幕
const RESCUE_LINES = ['多亏有你，谢谢你救了我。', '这是送你的神秘礼物。']
const PEARL_LINE = '这是超级万年珍珠，它会带你去往更加神秘的海域。'
const EMPTY_KEYS = new Set()

/** 海床高度（摆放物体和生成网格共用同一套公式） */
function smoothstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

/**
 * 海床高度。除了三层小起伏，还在宫殿下面堆了一座三层台地：
 * 广场 → 台地 → 宫前平台 → 宫顶平台，整整抬高 14 米，
 * 这样城市就有了「高有低」的地势，房子沿坡一层层往上排。
 */
function bedHeight(x, z) {
  const base =
    SEABED_Y +
    Math.sin(x * 0.028) * Math.cos(z * 0.024) * 2.6 +
    Math.sin(x * 0.071 + 1.3) * Math.cos(z * 0.063 - 0.7) * 1.2 +
    Math.sin(x * 0.145 - 2.1) * Math.cos(z * 0.132 + 1.1) * 0.45

  const p = KINGDOM.palace
  const d = Math.hypot(x - p.x, z - p.z)
  // 三道台阶：宫顶平台（14m）→ 宫前平台（+6m）→ 外环台阶（+2.5m）
  const t1 = 1 - smoothstep(26, 40, d)
  const t2 = 1 - smoothstep(52, 70, d)
  const t3 = 1 - smoothstep(84, 108, d)
  return base + t1 * 7 + (t2 - t1 * 0.35) * 4.2 + t3 * 2.4
}

/* ------------------------------------------------------------
 *  王国岛沙滩海星：圆润五角星（挤出倒角 + 中心微鼓）
 *  与家岛浅滩的五角海星同款造型，换成更鲜亮的热带配色
 * ---------------------------------------------------------- */
function makeIslandStarfishGeo() {
  const shape = new THREE.Shape()
  const arms = 5
  for (let i = 0; i <= arms * 2; i++) {
    const a = (i / (arms * 2)) * Math.PI * 2 - Math.PI / 2
    const r = i % 2 === 0 ? 0.46 : 0.20
    const px = Math.cos(a) * r
    const py = Math.sin(a) * r
    if (i === 0) shape.moveTo(px, py)
    else shape.lineTo(px, py)
  }
  shape.closePath()
  const body = new THREE.ExtrudeGeometry(shape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.05,
    bevelSegments: 3,
    curveSegments: 2,
  })
  body.rotateX(-Math.PI / 2)          // 摊平到 XZ 面，厚度朝上
  body.translate(0, 0.05, 0)          // 底面落在 y=0
  const knob = new THREE.SphereGeometry(0.115, 10, 6).toNonIndexed()
  knob.scale(1, 0.55, 1)
  knob.translate(0, 0.125, 0)
  const merged = mergeGeometries([body, knob], false)
  body.dispose()
  knob.dispose()
  return merged
}

/** 在岛沙滩上撒海星（全部并入 islandGroup，局部坐标；不参与碰撞） */
function buildIslandStarfish(g, isl) {
  const group = new THREE.Group()
  group.name = 'islandStarfish'
  const colors = ['#ff8a5c', '#ff5f8f', '#ffd25a', '#c18bff', '#66cfff', '#7ef0b4']
  const geo = makeIslandStarfishGeo()
  const buckets = colors.map(() => [])
  for (let i = 0; i < 20; i++) {
    const wet = i >= 13           // 后半批靠水线湿沙，前半批在干沙滩
    const a = rand(0, Math.PI * 2)
    const r = wet ? rand(13.2, 16.0) : rand(2.8, 12.6)
    const x = Math.cos(a) * r
    const z = Math.sin(a) * r
    if (Math.hypot(x, z) < 2.2) continue   // 别压着出生点
    buckets[randInt(0, colors.length - 1)].push({ x, z, wet })
  }
  const dummy = new THREE.Object3D()
  buckets.forEach((list, ci) => {
    if (!list.length) return
    const mat = new THREE.MeshStandardMaterial({
      color: colors[ci],
      roughness: 0.5,
      metalness: 0.06,
      emissive: new THREE.Color(colors[ci]),
      emissiveIntensity: 0.22,
    })
    const inst = new THREE.InstancedMesh(geo, mat, list.length)
    list.forEach((s, i) => {
      const wx = isl.x + s.x, wz = isl.z + s.z
      dummy.position.set(s.x, sandHeight({ x: wx, z: wz }) + 0.004, s.z)
      dummy.rotation.set(rand(-0.10, 0.10), rand(0, Math.PI * 2), rand(-0.10, 0.10))
      dummy.scale.setScalar(s.wet ? rand(0.42, 0.70) : rand(0.5, 0.92))
      dummy.updateMatrix()
      inst.setMatrixAt(i, dummy.matrix)
    })
    inst.instanceMatrix.needsUpdate = true
    inst.frustumCulled = false
    group.add(inst)
  })
  g.add(group)
  return group
}

/* ------------------------------------------------------------
 *  材质工厂：整套场景只用这几种，减少着色器程序数量
 * ---------------------------------------------------------- */
function makeMats() {
  const m = {
    pearl: new THREE.MeshStandardMaterial({ color: 0xece5d8, roughness: 0.36, metalness: 0.12, emissive: 0x18262e, emissiveIntensity: 0.20 }),
    pearlWarm: new THREE.MeshStandardMaterial({ color: 0xefdfc4, roughness: 0.38, metalness: 0.14, emissive: 0x241a0e, emissiveIntensity: 0.22 }),
    pearlPink: new THREE.MeshStandardMaterial({ color: 0xffdbe6, roughness: 0.32, metalness: 0.14, emissive: 0x2c1620, emissiveIntensity: 0.34 }),
    pearlRose: new THREE.MeshStandardMaterial({ color: 0xffd3df, roughness: 0.30, metalness: 0.10, emissive: 0x2c1820, emissiveIntensity: 0.30 }),
    pearlLilac: new THREE.MeshStandardMaterial({ color: 0xe4dcff, roughness: 0.30, metalness: 0.10, emissive: 0x1c1838, emissiveIntensity: 0.30 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xffdf95, roughness: 0.26, metalness: 0.86, emissive: 0x3a2500, emissiveIntensity: 0.42 }),
    goldSoft: new THREE.MeshStandardMaterial({ color: 0xffe3a8, roughness: 0.38, metalness: 0.7, emissive: 0x3a2500, emissiveIntensity: 0.35 }),
    coral: new THREE.MeshStandardMaterial({ color: 0xff9db8, roughness: 0.62, metalness: 0.05, emissive: 0x3a1020, emissiveIntensity: 0.3 }),
    coral2: new THREE.MeshStandardMaterial({ color: 0xffb27a, roughness: 0.6, metalness: 0.05, emissive: 0x3a1608, emissiveIntensity: 0.3 }),
    violet: new THREE.MeshStandardMaterial({ color: 0xb79bff, roughness: 0.5, metalness: 0.15, emissive: 0x1a0f3a, emissiveIntensity: 0.35 }),
    stone: new THREE.MeshStandardMaterial({ color: 0x2a4a63, roughness: 0.82, metalness: 0.1 }),
    window: new THREE.MeshStandardMaterial({ color: 0x9ff0ff, emissive: 0x49d8ff, emissiveIntensity: 2.4, roughness: 0.3, metalness: 0.1 }),
    windowWarm: new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffab3d, emissiveIntensity: 2.2, roughness: 0.3, metalness: 0.1 }),
  }
  // 每一种材质挂上自己的 GLSL（珍珠虹彩 / 金饰高光 / 珊瑚孔隙 / 石材水渍 / 窗光呼吸）
  m.pearl.envMapIntensity = 0.55
  m.pearlWarm.envMapIntensity = 0.55
  m.pearlPink.envMapIntensity = 0.55
  m.pearlRose.envMapIntensity = 0.55
  m.pearlLilac.envMapIntensity = 0.55
  patchKingdomMaterial(m.pearl, 'pearl')
  patchKingdomMaterial(m.pearlWarm, 'pearl')
  patchKingdomMaterial(m.pearlPink, 'pearl')
  patchKingdomMaterial(m.pearlRose, 'pearl')
  patchKingdomMaterial(m.pearlLilac, 'pearl')
  patchKingdomMaterial(m.gold, 'gold')
  patchKingdomMaterial(m.goldSoft, 'gold')
  patchKingdomMaterial(m.coral, 'coral')
  patchKingdomMaterial(m.coral2, 'coral')
  patchKingdomMaterial(m.violet, 'coral')
  patchKingdomMaterial(m.stone, 'stone')
  patchKingdomMaterial(m.window, 'glow')
  patchKingdomMaterial(m.windowWarm, 'glow')
  return m
}

/**
 * 把一棵静态子树按材质合并成少数几个 Mesh。
 *
 * 一座民居有几十个构件，全城加起来六千多个网格就是六千多次绘制调用，
 * 帧率会被拖垮。这里把同材质的几何烘到同一份 buffer 里，
 * 整座城最后只剩十几次绘制。挂了 userData.dynamic 的物件（会动的）
 * 保持原样，不参与合并。
 */
function mergeStaticGroup(group) {
  group.updateWorldMatrix(true, true)
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert()
  const buckets = new Map()
  const victims = []

  group.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return
    if (o.userData.dynamic) return
    if (Array.isArray(o.material)) return
    const geo = o.geometry.clone()
    // 统一成非索引、只留 position / normal / uv，否则不同几何合不到一起
    let baked = geo.index ? geo.toNonIndexed() : geo
    for (const name of Object.keys(baked.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') baked.deleteAttribute(name)
    }
    if (!baked.getAttribute('normal')) baked.computeVertexNormals()
    if (!baked.getAttribute('uv')) {
      const n = baked.getAttribute('position').count
      baked.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2))
    }
    baked.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld))
    const key = o.material.uuid
    if (!buckets.has(key)) buckets.set(key, { mat: o.material, geos: [] })
    buckets.get(key).geos.push(baked)
    victims.push(o)
  })

  for (const v of victims) v.parent && v.parent.remove(v)
  for (const { mat, geos } of buckets.values()) {
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false)
    if (!merged) continue
    const mesh = new THREE.Mesh(merged, mat)
    mesh.frustumCulled = false
    group.add(mesh)
  }
  return group
}

/* 简易摆放工具 */
function put(parent, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(geo, mat)
  m.position.set(x, y, z)
  m.rotation.set(rx, ry, rz)
  m.scale.set(sx, sy, sz)
  parent.add(m)
  return m
}

export class MermaidKingdom {
  constructor(heroRoot) {
    this.heroRoot = heroRoot
    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.15, 1200)
    this.camera.position.set(0, 2.4, 152)

    this.mats = makeMats()
    this.hooks = {}
    this.t = 0

    // ---- 玩法状态 ----
    this.phase = 'intro'
    this.dialogue = { active: false, lines: [], index: 0, kind: '' }
    this.fragments = 0
    this.hasKey = false
    this.diveTimer = 0
    this.nearCage = false
    this.rescueT = -1
    this.rescueTalkDelay = 0
    this.pearlLock = 0
    this.outroT = 0
    this.missionDone = false
    this.rewardClaimed = false
    this.cardVisible = false
    this.gateDoors = []
    this.gateWorld = null
    this.gateFloorY = null
    this.rescueSpot = null
    this.rescueGate = null
    this.rescueFrom = null
    this.nightCycle = 0.12
    this.nightBlend = 0
    this.nightSkyStars = null
    this.nightTint = new THREE.Color(0x07132d)

    // ---- 联机好友化身（互助模式一起进王国时显示对方） ----
    this.remoteAvatar = null
    this.remoteTarget = null
    this.remoteCur = null
    this.remoteShow = false

    // ---- 玩家（人鱼） ----
    this.player = null
    this.pos = new THREE.Vector3(KINGDOM.island.x, ISLAND_TOP, KINGDOM.island.z)
    this.vel = new THREE.Vector3()
    this.yaw = Math.PI
    this.turn = 0
    this.camYaw = 0          // 0 = 朝向 -Z（面向城市）
    this.camPitch = 0.22
    this.camDist = 7.2
    this.aboveWater = true
    this.transformT = 0

    this.keys = new Set()
    this.pickups = []          // 所有珠宝的元数据
    this.jewelMeshes = []      // 每种珠宝一个 InstancedMesh
    this.bubbles = null
    this.guide = null
    this.cage = null
    this.princess = null

    this.build()
  }

  // ============================================================
  //  场景搭建
  // ============================================================
  build() {
    const s = this.scene
    s.fog = new THREE.FogExp2(0x0a2e5c, 0.0105)
    s.background = new THREE.Color(0x0a2e5c)

    this.buildEnv()
    this.buildLights()
    this.buildSky()
    this.buildSeaSurface()
    this.buildIsland()
    this.buildSeabed()
    this.buildRays()
    this.buildCity()
    this.buildStreets()
    this.buildPalace()
    this.buildPrincessRoom()
    this.buildTreasureFloor()
    this.buildDecor()
    this.solids = new KingdomSolids(this)
    this.buildJewels()
    this.buildBubbles()
    this.buildGuide()
    this.buildPlayer()
    this.buildFish()
  }

  /**
   * 环境贴图：一张上下渐变的等距柱状图（上亮下暗）。
   * 金饰是纯金属，没有可反射的东西就只能反射空气，看起来发橙发暗；
   * 有了这张图，金檐、金肋、台基金边才有金属的层次和边缘亮线。
   */
  buildEnv() {
    const W = 32, H = 32
    const data = new Uint8Array(W * H * 4)
    const stops = [
      [0.00, [104, 168, 202]],
      [0.40, [56, 118, 168]],
      [0.56, [22, 62, 112]],
      [1.00, [6, 18, 38]],
    ]
    for (let y = 0; y < H; y++) {
      const t = y / (H - 1)
      let i = 0
      while (i < stops.length - 2 && t > stops[i + 1][0]) i++
      const k = (t - stops[i][0]) / Math.max(1e-6, stops[i + 1][0] - stops[i][0])
      for (let x = 0; x < W; x++) {
        const o = (y * W + x) * 4
        for (let c = 0; c < 3; c++) {
          data[o + c] = stops[i][1][c] + (stops[i + 1][1][c] - stops[i][1][c]) * k
        }
        data[o + 3] = 255
      }
    }
    const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat)
    tex.mapping = THREE.EquirectangularReflectionMapping
    tex.colorSpace = THREE.SRGBColorSpace
    tex.needsUpdate = true
    this.scene.environment = tex
    this.envTex = tex
  }

  buildLights() {
    const s = this.scene
    // 水面透过来的天光：上面偏蓝，下面深蓝
    const hemi = new THREE.HemisphereLight(0x9fd8ff, 0x0f2a45, 1.15)
    s.add(hemi)
    // 主光：从水面斜射下来，给建筑和珠宝明确的明暗
    const sun = new THREE.DirectionalLight(0xdcf6ff, 2.0)
    sun.position.set(40, 120, 60)
    sun.target.position.set(0, SEABED_Y, -40)
    s.add(sun, sun.target)
    // 补一盏暖光，给宫殿的金饰一点反射
    const warm = new THREE.DirectionalLight(0xffd9a8, 1.10)
    warm.position.set(-60, 40, -140)
    s.add(warm)
    this.waterLights = { hemi, sun, warm }
    this.fogPalette = [0x9dd8f2, 0x167ba0, 0x093466].map(hex => new THREE.Color(hex))
  }

  buildSky() {
    // 水面之上的天空（只在出生岛待着时会看到）
    const geo = new THREE.SphereGeometry(700, 32, 20)
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color('#1e86c8') },
        uHorizon: { value: new THREE.Color('#cdf0f7') },
        uNight: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop; uniform vec3 uHorizon; uniform float uNight;
        varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uTop, pow(h, 0.42));
          col = mix(col, uHorizon * 1.04, pow(1.0 - h, 14.0) * 0.9);
          // 太阳
          float sun = pow(max(dot(d, normalize(vec3(0.35, 0.55, 0.6))), 0.0), 320.0);
          col += vec3(1.0, 0.96, 0.86) * sun * 2.2 * (1.0 - uNight);
          vec3 nightCol = mix(vec3(0.008, 0.025, 0.10), vec3(0.025, 0.11, 0.25), pow(h, 0.7));
          float stars = step(0.9975, fract(sin(dot(floor(d.xz * 850.0), vec2(127.1, 311.7))) * 43758.5453));
          nightCol += vec3(0.55, 0.78, 1.0) * stars * smoothstep(0.12, 0.48, h);
          col = mix(col, nightCol, uNight);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
    this.sky = new THREE.Mesh(geo, mat)
    this.sky.frustumCulled = false
    this.scene.add(this.sky)
    const starPos = new Float32Array(1200 * 3)
    for (let i = 0; i < 1200; i++) {
      const az = rand(0, Math.PI * 2)
      const el = rand(0.08, Math.PI * 0.5)
      const r = 660
      starPos[i * 3] = Math.cos(az) * Math.cos(el) * r
      starPos[i * 3 + 1] = Math.sin(el) * r
      starPos[i * 3 + 2] = Math.sin(az) * Math.cos(el) * r
    }
    const starGeo = new THREE.BufferGeometry()
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3))
    this.nightStarsMat = new THREE.PointsMaterial({ color: 0xc8e7ff, size: 1.8, transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: false })
    this.nightSkyStars = new THREE.Points(starGeo, this.nightStarsMat)
    this.nightSkyStars.frustumCulled = false
    this.nightSkyStars.renderOrder = 3
    this.scene.add(this.nightSkyStars)
  }

  buildSeaSurface() {
    // 海面：从水下往上看是一层亮膜，从水上往下看是青绿色的海
    const geo = new THREE.PlaneGeometry(1400, 1400, 64, 64)
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uFog: { value: new THREE.Color(0x0a2e5c) },
        uFogDensity: { value: 0.011 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vW;
        varying vec2 vUv;
        void main(){
          vUv = uv;
          vec3 p = position;
          p.z += sin(p.x * 0.06 + uTime * 0.9) * 0.35 + sin(p.y * 0.08 - uTime * 0.7) * 0.25;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vW = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uFog;
        uniform float uFogDensity;
        varying vec3 vW;
        varying vec2 vUv;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p){
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
        }
        void main(){
          vec2 p = vW.xz * 0.05;
          float n = noise(p * 1.7 + vec2(uTime * 0.05, uTime * 0.03));
          n += noise(p * 4.3 - vec2(uTime * 0.08, 0.0)) * 0.5;
          n /= 1.5;

          /* 更冷、更饱和的蓝。深海是蓝的，不是绿的：
             三层色阶分别对应"深处 / 浪纹 / 浪尖"，比原来两色更容易出层次 */
          vec3 deep   = vec3(0.014, 0.135, 0.372);
          vec3 mid    = vec3(0.048, 0.340, 0.630);
          vec3 bright = vec3(0.310, 0.770, 0.980);
          vec3 col = mix(deep, mid, smoothstep(0.18, 0.60, n));
          col = mix(col, bright, smoothstep(0.60, 0.97, n) * 0.88);

          /* 太阳碎光：两层高频噪声相乘再取尖锐阈值，得到一闪一闪的亮点 */
          float glint = noise(vW.xz * 1.9 + vec2(uTime * 0.22, uTime * 0.15));
          glint *= noise(vW.xz * 3.6 - vec2(uTime * 0.18, 0.0));
          col += vec3(1.0, 0.98, 0.90) * pow(smoothstep(0.33, 0.62, glint), 2.0) * 0.55;

          // 从水下看：更强的高光，像一扇发亮的天窗
          float fromBelow = step(cameraPosition.y, vW.y + 0.001);
          // 从水下抬头看：海面像一扇晃动的天窗，用噪声做出流动的光纹
          float web = noise(p * 6.0 + vec2(uTime * 0.12, uTime * 0.09));
          web *= noise(p * 12.0 - vec2(uTime * 0.15, 0.0));
          float streak = smoothstep(0.10, 0.32, web);
          vec3 below = mix(bright * 0.62, vec3(0.86, 0.97, 1.0) * 1.38, streak);
          col = mix(col * 0.52, below, fromBelow * 0.88);
          float a = mix(0.96, 0.50, fromBelow);
          // 远处的水面按距离融进雾色：否则水面的边缘会在天边拉出一条硬线
          float dist = length(vW - cameraPosition);
          float f = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
          col = mix(col, uFog, clamp(f, 0.0, 1.0) * (0.35 + 0.65 * (1.0 - fromBelow)));
          gl_FragColor = vec4(col, a);
        }
      `,
    })
    this.sea = new THREE.Mesh(geo, mat)
    this.sea.rotation.x = -Math.PI / 2
    this.sea.position.y = 0
    this.sea.renderOrder = 2
    this.scene.add(this.sea)
  }

  buildIsland() {
    const isl = KINGDOM.island
    const g = new THREE.Group()
    // 沙丘本体：一段很扁的球缺
    const sandGeo = new THREE.SphereGeometry(isl.r, 96, 36, 0, Math.PI * 2, 0, Math.PI * 0.5)
    const sandMat = patchKingdomMaterial(new THREE.MeshStandardMaterial({ color: 0xf2d9a8, roughness: 0.95, metalness: 0 }), 'sand')
    const sand = new THREE.Mesh(sandGeo, sandMat)
    sand.scale.set(1, SAND_SCALE, 1)
    sand.position.y = ISLAND_TOP - isl.r * SAND_SCALE
    g.add(sand)
    // 软阴影沿沙面法线倾斜，单次绘制，不依赖阴影贴图。
    const disk = new THREE.CircleGeometry(0.58, 48)
    // 球面切平面在边缘会高出沙面，让外围略微贴近弧面。
    const diskPos = disk.attributes.position
    for (let i = 1; i < diskPos.count; i++) {
      const radiusSq = diskPos.getX(i) ** 2 + diskPos.getY(i) ** 2
      diskPos.setZ(i, -radiusSq * SAND_SCALE / (2 * isl.r))
    }
    const colors = [1, 1, 1, 0.34]
    for (let i = 1; i < disk.attributes.position.count; i++) colors.push(1, 1, 1, 0)
    disk.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4))
    this.footShadow = new THREE.Mesh(disk, new THREE.MeshBasicMaterial({
      color: 0x462e26, vertexColors: true, transparent: true, depthWrite: false
    }))
    this.shadowNormal = new THREE.Vector3()
    this.shadowAxis = new THREE.Vector3(0, 0, 1)
    g.add(this.footShadow)

    // 湿沙环：靠近水线压暗一点
    const wet = new THREE.Mesh(
      new THREE.RingGeometry(isl.r * 0.86, isl.r * 1.03, 56),
      new THREE.MeshStandardMaterial({ color: 0xd2b183, roughness: 0.9 })
    )
    wet.rotation.x = -Math.PI / 2
    wet.position.y = 0.06
    g.add(wet)
    // 岸边一圈浪花：白色半透明环，把「岛」和「海」分开
    const foam = new THREE.Mesh(
      new THREE.RingGeometry(isl.r * 1.0, isl.r * 1.08, 64),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false })
    )
    foam.rotation.x = -Math.PI / 2
    foam.position.y = 0.10
    g.add(foam)

    // 几块礁石
    const rockMat = patchKingdomMaterial(new THREE.MeshStandardMaterial({ color: 0x7d8b93, roughness: 0.9 }), 'stone')
    for (let i = 0; i < 7; i++) {
      const a = rand(0, Math.PI * 2)
      const r = rand(6, isl.r * 0.8)
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rand(0.7, 2.2), 0), rockMat)
      rock.position.set(Math.cos(a) * r, rand(0.2, 0.6), Math.sin(a) * r)
      rock.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3))
      rock.scale.y = rand(0.6, 1.1)
      g.add(rock)
    }
    // ---- 家岛同款椰子树：弯曲带环纹的树干 + 羽状复叶 + 椰子，随风轻摆 ----
    // 四棵错落在岛的两侧与后方，避开出生点和正对王城的入海方向
    const palmSpots = [
      { x: -9.6, z: 3.6, s: 1.02 },
      { x: 8.9, z: 4.8, s: 1.12 },
      { x: -12.4, z: -3.2, s: 0.88 },
      { x: 12.2, z: -4.6, s: 0.95 },
    ]
    for (const p of palmSpots) {
      const palm = makePalm({ scale: p.s })
      const wx = isl.x + p.x, wz = isl.z + p.z
      // makePalm 原点在树根，按沙丘表面高度落位并稍微压进沙里一点
      palm.position.set(p.x, sandHeight({ x: wx, z: wz }) - 0.12, p.z)
      palm.rotation.y = rand(0, Math.PI * 2)
      g.add(palm)
    }

    // ---- 沙滩海星：圆润五角星，多个鲜亮热带配色（不参与碰撞） ----
    this.islandStars = buildIslandStarfish(g, isl)

    // ---- 沙滩小螃蟹：家岛同款，会横着爬、会摆腿和开合钳子（不参与碰撞） ----
    this.crabs = createCrabField({
      count: 8,
      cx: isl.x,
      cz: isl.z,
      rMin: 3.6,
      rMax: 13.2,
      groundY: (x, z) => sandHeight({ x, z }),
      avoid: (x, z) => Math.hypot(x - isl.x, z - isl.z) < 3.6,
      walkRatio: 0.72,
    })
    this.scene.add(this.crabs)

    g.position.set(isl.x, 0, isl.z)
    this.scene.add(g)
    this.islandGroup = g
  }

  buildSeabed() {
    // 城的直径翻了一倍，海床也要跟着摊开，否则走到郊外就望见"世界的边"
    const geo = new THREE.PlaneGeometry(720, 720, 176, 176)
    geo.rotateX(-Math.PI / 2)
    const p = geo.attributes.position
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i)
      const z = p.getZ(i)
      p.setY(i, bedHeight(x, z))
    }
    geo.computeVertexNormals()

    const mat = new THREE.ShaderMaterial({
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uCam: { value: new THREE.Vector3() },
        uFogColor: { value: new THREE.Color(0x0b3550) },
        uFogDensity: { value: 0.0125 },
        uSand: { value: new THREE.Color('#a9bd97') },
        uDark: { value: new THREE.Color('#12303f') },
      },
      vertexShader: /* glsl */ `
        varying vec3 vW;
        varying vec3 vN;
        void main(){
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vW = wp.xyz;
          vN = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uCam;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform vec3 uSand;
        uniform vec3 uDark;
        varying vec3 vW;
        varying vec3 vN;

        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p){
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
        }
        float fbm(vec2 p){
          float v = 0.0, a = 0.5;
          for (int i = 0; i < 4; i++){ v += a * noise(p); p *= 2.03; a *= 0.5; }
          return v;
        }

        void main(){
          // 沙纹：两组不同频率的条纹，沿对角线轻微扭曲
          vec2 q = vW.xz * 0.35;
          float ripple = sin(q.x * 1.0 + sin(q.y * 0.6) * 1.5 + uTime * 0.15) * 0.5 + 0.5;
          float grain = fbm(vW.xz * 2.2);
          vec3 base = mix(uDark, uSand, 0.30 + 0.30 * ripple);
          base *= 0.86 + 0.28 * grain;

          // 焦散：两张不同速度的噪声相乘，形成网状亮斑
          vec2 c1 = vW.xz * 0.10 + vec2(uTime * 0.035, uTime * 0.021);
          vec2 c2 = vW.xz * 0.13 - vec2(uTime * 0.026, uTime * 0.033);
          float ca = fbm(c1) * fbm(c2);
          float caustic = smoothstep(0.10, 0.30, ca);
          float shade = 0.45 + 0.55 * clamp(dot(normalize(vN), normalize(vec3(0.25, 1.0, 0.35))), 0.0, 1.0);
          base += vec3(0.45, 0.88, 0.90) * caustic * 0.38 * shade;

          // 距离雾（自己算，因为用的是 ShaderMaterial）
          float d = length(uCam - vW);
          float f = 1.0 - exp(-pow(d * uFogDensity, 1.7));
          vec3 col = mix(base, uFogColor, clamp(f, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
    this.seabed = new THREE.Mesh(geo, mat)
    this.scene.add(this.seabed)
  }

  buildRays() {
    // 水面射下来的光柱：一层加色圆锥，密度靠顶点色渐隐
    const group = new THREE.Group()
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color('#8fe6ff') } },
      vertexShader: /* glsl */ `
        varying float vY;
        varying float vU;
        void main(){
          vY = uv.y;
          vU = uv.x;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColor;
        varying float vY;
        varying float vU;
        void main(){
          float top = smoothstep(0.0, 0.35, vY);
          float bottom = 1.0 - smoothstep(0.55, 1.0, vY);
          float edge = smoothstep(0.0, 0.25, vU) * smoothstep(1.0, 0.75, vU);
          float flick = 0.72 + 0.28 * sin(uTime * 0.7 + vU * 6.0);
          float a = top * bottom * edge * flick * 0.10;
          gl_FragColor = vec4(uColor * a, a);
        }
      `,
    })
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + rand(-0.2, 0.2)
      const r = rand(20, 130)
      const h = rand(42, 58)
      const geo = new THREE.CylinderGeometry(rand(2.2, 5.2), rand(9, 16), h, 12, 1, true)
      const m = new THREE.Mesh(geo, mat)
      m.position.set(Math.cos(a) * r, -h / 2 + 1, Math.sin(a) * r + rand(-40, 40))
      m.rotation.z = rand(-0.06, 0.06)
      group.add(m)
    }
    group.frustumCulled = false
    this.rays = group
    this.raysMat = mat
    this.scene.add(group)
  }

  // ---------------- 城市 ----------------
  buildCity() {
    const city = new THREE.Group()
    const c = KINGDOM.city
    const baseY = bedHeight(c.x, c.z)

    // 广场：三层同心圆台 + 发光纹路
    const plaza = new THREE.Mesh(
      new THREE.CylinderGeometry(46, 50, 2.6, 48),
      new THREE.MeshStandardMaterial({ color: 0xe9e2d2, roughness: 0.55, metalness: 0.2 })
    )
    plaza.position.set(c.x, baseY + 1.0, c.z)
    city.add(plaza)

    const ringA = new THREE.Mesh(new THREE.TorusGeometry(46, 0.42, 8, 90), this.mats.window)
    ringA.rotation.x = -Math.PI / 2
    ringA.position.set(c.x, baseY + 2.7, c.z)
    city.add(ringA)
    ringA.userData.dynamic = true
    this.plazaRings = [ringA]
    const ringB = new THREE.Mesh(new THREE.TorusGeometry(24, 0.30, 8, 80), this.mats.gold)
    ringB.rotation.x = -Math.PI / 2
    ringB.position.set(c.x, baseY + 2.75, c.z)
    city.add(ringB)
    ringB.userData.dynamic = true
    this.plazaRings.push(ringB)
    this.plazaCenter = new THREE.Vector3(c.x, baseY, c.z)

    // 广场中心的光柱底座（也是回城的地标）
    const obelisk = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.6, 18, 6), this.mats.pearl)
    obelisk.position.set(c.x, baseY + 11, c.z)
    city.add(obelisk)
    const orb = new THREE.Mesh(new THREE.SphereGeometry(2.6, 24, 18), this.mats.window)
    orb.position.set(c.x, baseY + 21, c.z)
    city.add(orb)

    /* 围绕台地的小镇：三圈房子，离中心越近地势越高、房子越小，
       一圈一圈顺着台地往上排，看上去就是座「错落有致」的海底小城 */
    const p = KINGDOM.palace
    const rings = [
      // 内圈：贴着宫墙的贵族宅邸（建在第二级台地上）
      { n: 14, r0: 32, r1: 43, s0: 0.30, s1: 0.38, ph: 0.2 },
      // 中圈：主街两侧的联排宫殿
      { n: 20, r0: 49, r1: 68, s0: 0.40, s1: 0.52, ph: 1.1 },
      // 外圈：外围的大宅与塔楼（地势最低）
      { n: 26, r0: 78, r1: 108, s0: 0.52, s1: 0.66, ph: 2.3 },
      // 郊圈：城郊的宅子，把「小镇」一直摊到看不见边
      { n: 32, r0: 120, r1: 152, s0: 0.60, s1: 0.76, ph: 3.7 },
    ]
    for (const ring of rings) {
      for (let i = 0; i < ring.n; i++) {
        const a = (i / ring.n) * Math.PI * 2 + ring.ph
        const r = ring.r0 + (ring.r1 - ring.r0) * ((i % 3) / 2)
        const x = p.x + Math.cos(a) * r
        const z = p.z + Math.sin(a) * r * 0.92
        const sc = ring.s0 + (ring.s1 - ring.s0) * (((i * 7) % 5) / 4)
        // 房子背对中心，门窗朝向主街
        // 门廊朝内（面向广场）：局部 +z 要指向圆心，角度是 -(a + π/2)
        this.buildTower(city, x, bedHeight(x, z), z, sc, -(a + Math.PI / 2), i + (ring.ph > 1 ? 1 : 0))
      }
    }

    /* 台阶：从广场一路上到宫门，一级级石阶把三层台地串起来 */
    for (let tier = 0; tier < 3; tier++) {
      const z0 = p.z + 26 + tier * 13
      for (let i = 0; i < 7; i++) {
        const z = z0 + i * 1.9
        const w = 15 - tier * 2
        put(city, new THREE.BoxGeometry(w, 0.55, 1.9), this.mats.pearlWarm,
          0, bedHeight(0, z) + 0.2, z)
        // 台阶前沿一道金边：从上往下看，这一路金线把三层台地串起来
        put(city, new THREE.BoxGeometry(w, 0.09, 0.22), this.mats.gold,
          0, bedHeight(0, z) + 0.46, z - 0.86)
      }
    }

    /* 主街两侧的灯柱：一盏盏往上走，夜里能看出城是分层叠起来的 */
    for (let i = 0; i < 16; i++) {
      const z = p.z + 16 + i * 4.4
      for (const sx of [-9.5, 9.5]) {
        const y = bedHeight(sx, z)
        put(city, new THREE.CylinderGeometry(0.16, 0.22, 3.0, 8), this.mats.goldSoft, sx, y + 1.5, z)
        put(city, new THREE.SphereGeometry(0.42, 12, 10), this.mats.windowWarm, sx, y + 3.3, z)
      }
    }

    // 通往宫殿的大道：一排小灯柱
    for (let i = 0; i < 12; i++) {
      const z = c.z - 12 - i * 7
      for (const sx of [-7, 7]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 3.4, 8), this.mats.goldSoft)
        post.position.set(sx, bedHeight(sx, z) + 1.7, z)
        city.add(post)
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 10), this.mats.windowWarm)
        lamp.position.set(sx, bedHeight(sx, z) + 3.7, z)
        city.add(lamp)
      }
    }

    this.scene.add(city)
    mergeStaticGroup(city)
    this.cityGroup = city
  }

  /**
   * 沿着一条参数曲线铺一条「贴着海床」的路。
   * 地形是有起伏的台地，普通平面要么被埋进土里、要么浮在半空，
   * 所以这里逐顶点把高度落到 bedHeight 上，路就自然贴着坡走。
   */
  buildRoad(pathFn, halfW, mat, segs = 160) {
    const pos = []
    const idx = []
    const p = new THREE.Vector3()
    const q = new THREE.Vector3()
    for (let i = 0; i <= segs; i++) {
      const t = i / segs
      pathFn(t, p)
      pathFn(Math.min(1, t + 0.002), q)
      const tx = q.x - p.x
      const tz = q.z - p.z
      const len = Math.hypot(tx, tz) || 1
      const nx = -tz / len          // 路的横向法线
      const nz = tx / len
      for (const sgn of [-1, 1]) {
        const x = p.x + nx * halfW * sgn
        const z = p.z + nz * halfW * sgn
        pos.push(x, bedHeight(x, z) + 0.08, z)
      }
    }
    for (let i = 0; i < segs; i++) {
      const a = i * 2
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setIndex(idx)
    geo.computeVertexNormals()
    const mesh = new THREE.Mesh(geo, mat)
    mesh.frustumCulled = false
    this.scene.add(mesh)
    return mesh
  }

  /** 街道网：三圈环路 + 四条放射大道，把整座城串起来 */
  buildStreets() {
    const p = KINGDOM.palace
    const roadMat = patchKingdomMaterial(
      new THREE.MeshStandardMaterial({ color: 0xd8c8a8, roughness: 0.72, metalness: 0.08 }), 'stone')

    // 四圈环路：一圈比一圈大，最外一条把城郊的宅子也串起来
    const RINGS = [36, 60, 88, 132]
    for (const r of RINGS) {
      this.buildRoad((t, out) => {
        const a = t * Math.PI * 2
        out.set(p.x + Math.cos(a) * r, 0, p.z + Math.sin(a) * r * 0.92)
      }, 3.0, roadMat, r > 100 ? 200 : 180)
    }
    // 四条放射大道：让房子成排，而不是一圈孤零零的点
    for (let k = 0; k < 4; k++) {
      const a = Math.PI / 4 + k * Math.PI / 2
      this.buildRoad((t, out) => {
        const r = 26 + t * 128
        out.set(p.x + Math.cos(a) * r, 0, p.z + Math.sin(a) * r * 0.92)
      }, 2.6, roadMat, 80)
    }

    /* 灯柱：全部塞进一个组再合并。
       原来是每盏灯两个 mesh 直接挂到场景上，三圈就是三百多个独立
       draw call；城一大，这部分开销会成倍往上爬。 */
    const lamps = new THREE.Group()
    for (const r of RINGS) {
      const n = Math.round(r * 0.42)
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2
        for (const off of [-4.2, 4.2]) {
          const x = p.x + Math.cos(a) * (r + off)
          const z = p.z + Math.sin(a) * (r + off) * 0.92
          const y = bedHeight(x, z)
          put(lamps, new THREE.CylinderGeometry(0.14, 0.20, 3.4, 8), this.mats.goldSoft, x, y + 1.7, z)
          put(lamps, new THREE.SphereGeometry(0.40, 12, 10), this.mats.windowWarm, x, y + 3.6, z)
        }
      }
    }
    mergeStaticGroup(lamps)
    this.scene.add(lamps)
  }

  /**
   * 一座标准宫殿民居。
   *
   * 早先这里是「一圈柱子 + 一个穹顶」，从远处看像一排玻璃凉亭。
   * 现在改成实心墙鼓：墙是实的，柱子和窗是嵌在墙上的，再加双层金檐、
   * 金肋穹顶和正面门廊 —— 这样才读得出「宫殿」两个字。
   */
  buildTower(parent, x, y, z, scale = 1, rotY = 0, variant = 0) {
    const g = new THREE.Group()
    g.position.set(x, y, z)
    g.rotation.y = rotY
    g.scale.setScalar(scale)

    /* 三套配色：珍珠白 / 珊瑚粉 / 淡紫。墙体和穹顶一起换，整座城才有层次 */
    const palettes = [
      { dome: this.mats.pearlWarm, wall: this.mats.pearl, trim: this.mats.gold },
      { dome: this.mats.pearlRose, wall: this.mats.pearlPink, trim: this.mats.gold },
      { dome: this.mats.pearlLilac, wall: this.mats.pearlWarm, trim: this.mats.goldSoft },
    ]
    const pal = palettes[variant % 3]

    const R = 6.4          // 墙鼓半径
    const WALL_H = 13.4    // 墙高
    const y0 = 2.3         // 台基顶面

    /* ---- 台基：两级石台，正面（+z）留三道台阶 ---- */
    put(g, new THREE.CylinderGeometry(R * 1.34, R * 1.52, 1.5, 24), this.mats.pearl, 0, 0.75, 0)
    put(g, new THREE.CylinderGeometry(R * 1.12, R * 1.28, 0.85, 24), this.mats.pearlWarm, 0, 1.85, 0)
    put(g, new THREE.TorusGeometry(R * 1.13, 0.13, 8, 36), pal.trim, 0, y0 - 0.05, 0, Math.PI / 2, 0, 0)
    for (let i = 0; i < 3; i++) {
      put(g, new THREE.BoxGeometry(4.8 - i * 0.55, 0.5, 1.15), this.mats.pearlWarm,
        0, 0.25 + i * 0.45, R * 1.28 - i * 0.52)
    }

    /* ---- 实心墙鼓：这是「宫殿」而不是「凉亭」的关键 ---- */
    put(g, new THREE.CylinderGeometry(R, R * 1.04, WALL_H, 24), pal.wall, 0, y0 + WALL_H / 2, 0)

    /* 墙体是下宽上窄的圆台（底部 R*1.04、顶部 R），
       窗户和门必须按所在高度的真实半径去贴，否则会被埋进墙里 */
    const wallRAt = (f) => R * (1.04 - 0.04 * f)

    /* ---- 半嵌壁柱：柱子只露出小半个，读起来是柱廊、看上去是实墙 ---- */
    const nPil = 8
    for (let i = 0; i < nPil; i++) {
      const a = (i / nPil) * Math.PI * 2          // 24 面的顶点角度正好是 i/8 圈
      const pr = wallRAt(0.5) + 0.05
      const px = Math.cos(a) * pr
      const pz = Math.sin(a) * pr
      put(g, new THREE.CylinderGeometry(0.34, 0.40, WALL_H * 0.96, 10), pal.wall, px, y0 + WALL_H * 0.5, pz)
      put(g, new THREE.CylinderGeometry(0.46, 0.38, 0.40, 12), pal.trim, px, y0 + WALL_H * 0.96, pz)
    }

    /* ---- 拱窗：深色窗洞 + 暖光 + 金拱，墙上有窗才有人住的样子 ---- */
    /* 24 个面，8 扇窗：每扇窗落在第 i*3+1.5 个面的中点上。
       面中点的半径是 wr*cos(π/24)，窗板贴在这个半径上就是严丝合缝的，
       不会像早先那样从墙里凸出来一块。 */
    const nWin = 8
    const facetMid = Math.cos(Math.PI / 24)
    for (let i = 0; i < nWin; i++) {
      const a = ((i * 3 + 1.5) / 24) * Math.PI * 2
      const nx = Math.cos(a)
      const nz = Math.sin(a)
      const wy = y0 + WALL_H * 0.56
      const wr = wallRAt(0.56) * facetMid
      const rotY = Math.PI / 2 - a          // 让局部 +z 指向外侧

      const dark = put(g, new THREE.PlaneGeometry(1.52, 3.55), this.mats.stone,
        nx * (wr + 0.02), wy, nz * (wr + 0.02), 0, rotY, 0)
      dark.renderOrder = 1
      const glow = put(g, new THREE.PlaneGeometry(1.18, 3.15), this.mats.windowWarm,
        nx * (wr + 0.05), wy, nz * (wr + 0.05), 0, rotY, 0)
      glow.renderOrder = 2
      // 窗顶金拱：半圆环，同样贴着墙面
      put(g, new THREE.TorusGeometry(0.76, 0.11, 6, 18, Math.PI), pal.trim,
        nx * (wr + 0.07), wy + 0.05, nz * (wr + 0.07), 0, rotY, 0)
      // 窗下金台
      put(g, new THREE.BoxGeometry(1.78, 0.15, 0.26), pal.trim,
        nx * (wr + 0.10), wy - 1.86, nz * (wr + 0.10), 0, rotY, 0)
    }

    /* ---- 腰线：一道金箍把墙分成上下两段，远看立体得多 ---- */
    const beltY = y0 + WALL_H * 0.24
    put(g, new THREE.TorusGeometry(wallRAt(0.24) + 0.06, 0.14, 8, 44), pal.trim,
      0, beltY, 0, Math.PI / 2, 0, 0)

    /* ---- 双层金檐：下檐压在墙上，上檐托住穹顶 ---- */
    put(g, new THREE.CylinderGeometry(R + 0.55, R + 0.30, 0.55, 30), pal.trim, 0, y0 + WALL_H + 0.10, 0)
    put(g, new THREE.CylinderGeometry(R + 0.30, R + 0.30, 0.85, 30), this.mats.pearlWarm, 0, y0 + WALL_H + 0.80, 0)
    put(g, new THREE.CylinderGeometry(R + 0.62, R + 0.30, 0.45, 30), pal.trim, 0, y0 + WALL_H + 1.50, 0)

    /* ---- 穹顶 + 八条金肋 ---- */
    const domeY = y0 + WALL_H + 1.72
    const dome = new THREE.Mesh(
      shellRoof(R*.99,8), pal.dome)
    dome.position.y = domeY
    dome.scale.y = 1.02
    g.add(dome)
    for (let i = 0; i < 8; i++) {
      const rib = new THREE.Mesh(
        new THREE.TorusGeometry(R * 0.99 + 0.06, 0.15, 6, 26, Math.PI * 0.5), pal.trim)
      rib.position.y = domeY
      rib.rotation.y = (i / 8) * Math.PI * 2
      rib.rotation.z = Math.PI / 2
      rib.scale.y = 1.00
      g.add(rib)
    }

    /* ---- 采光亭：穹顶上的小金塔，远看就知道这户是贵族 ---- */
    const topY = domeY + R * 0.99 * 0.9
    put(g, new THREE.CylinderGeometry(1.55, 1.85, 0.45, 16), pal.trim, 0, topY - 0.08, 0)
    put(g, new THREE.CylinderGeometry(1.15, 1.25, 2.0, 12), this.mats.windowWarm, 0, topY + 1.05, 0)
    put(g, new THREE.CylinderGeometry(1.50, 1.30, 0.30, 16), pal.trim, 0, topY + 2.15, 0)
    put(g, new THREE.ConeGeometry(1.25, 3.2, 14), pal.trim, 0, topY + 3.85, 0)
    put(g, new THREE.SphereGeometry(0.46, 14, 10), this.mats.window, 0, topY + 5.65, 0)

    /* ---- 正面门廊：四根柱子挑出三角山花，门里透出暖光 ---- */
    const pz0 = R + 0.9
    for (let i = 0; i < 4; i++) {
      const sx = (i - 1.5) * 1.52
      put(g, new THREE.CylinderGeometry(0.23, 0.29, 5.2, 10), this.mats.pearlWarm,
        sx, y0 + 2.6, pz0 + 0.95)
      put(g, new THREE.CylinderGeometry(0.35, 0.29, 0.30, 10), pal.trim,
        sx, y0 + 5.35, pz0 + 0.95)
    }
    // 额枋
    put(g, new THREE.BoxGeometry(6.3, 0.42, 2.0), pal.trim, 0, y0 + 5.62, pz0 + 0.35)
    // 三角山花：用 Shape 挤出一个真正的三角楣，而不是四棱锥
    const pedShape = new THREE.Shape()
    pedShape.moveTo(-2.95, 0)
    pedShape.lineTo(2.95, 0)
    pedShape.lineTo(0, 2.05)
    pedShape.closePath()
    const pediment = new THREE.Mesh(
      new THREE.ExtrudeGeometry(pedShape, { depth: 0.42, bevelEnabled: false }), pal.trim)
    pediment.position.set(0, y0 + 5.85, pz0 - 0.28)
    g.add(pediment)
    // 门洞：深色框 + 暖光门扇，比柱子之间的缝隙宽，正面一眼能看到光
    const doorR = wallRAt(0.16)
    put(g, new THREE.BoxGeometry(2.0, 4.3, 0.45), this.mats.stone, 0, y0 + 2.15, doorR + 0.10)
    put(g, new THREE.PlaneGeometry(1.55, 3.75), this.mats.windowWarm, 0, y0 + 2.05, doorR + 0.34)
    // 门两侧的一对金灯
    for (const sx of [-1.32, 1.32]) {
      put(g, new THREE.SphereGeometry(0.18, 10, 8), this.mats.windowWarm, sx, y0 + 2.2, doorR + 0.55)
    }

    /* ---- 屋顶珊瑚：从穹顶侧面长出来，是这座城最有辨识度的一笔 ---- */
    for (let i = 0; i < 3; i++) {
      const a = rand(0, Math.PI * 2)
      const rr = (R + 0.1) * rand(0.45, 0.8)
      put(g, reef('antler',2.4),
        i % 2 ? this.mats.coral2 : this.mats.coral,
        Math.cos(a) * rr, domeY + 1.6, Math.sin(a) * rr, rand(-0.3, 0.3), 0, rand(-0.3, 0.3))
    }

    /* ---- 台基四周的珊瑚丛 ---- */
    for (let i = 0; i < 6; i++) {
      const a = rand(0, Math.PI * 2)
      const r = R * rand(1.4, 1.75)
      put(g, reef('fan',1.85), i % 2 ? this.mats.coral : this.mats.coral2,
        Math.cos(a) * r, 1.8, Math.sin(a) * r, rand(-0.2, 0.2), 0, rand(-0.2, 0.2))
    }

    parent.add(g)
    return g
  }

  /** 公主的宫殿：比普通塔楼大一圈，双塔 + 金穹 + 长阶 */
  buildPalace() {
    const p = KINGDOM.palace
    const y = bedHeight(p.x, p.z)
    const g = new THREE.Group()
    g.position.set(p.x, y, p.z)
    g.scale.setScalar(0.5)

    /* 尺寸链（局部坐标，整体再乘 0.5）：
       台基 4.8 → 拱廊 8.4 → 上层 6.4 → 檐口 → 穹顶 → 采光亭，总高约 46，
       换算到世界里 23 米；民居已经压到 15 米上下，所以它才是全城最高最大的那座。 */
    const R = 16
    const FLOOR = 4.8        // 台基顶面 = 殿内地面
    const H_LOW = 8.4        // 下层拱廊高度
    const H_UP = 8.4         // 上层实墙高度
    const TOP = FLOOR + H_LOW + H_UP

    /* ---- 三层台基，每层压一道金边 ---- */
    for (let i = 0; i < 3; i++) {
      const r = 30 - i * 4
      put(g, new THREE.CylinderGeometry(r, r + 1.4, 1.6, 44),
        i % 2 ? this.mats.pearlWarm : this.mats.pearl, 0, 0.8 + i * 1.6, 0)
      put(g, new THREE.TorusGeometry(r - 0.06, 0.26, 8, 64), this.mats.gold,
        0, 1.6 + i * 1.6, 0, Math.PI / 2, 0, 0)
    }
    /* 殿内地面：人鱼公主的房间就立在这块地上 */
    const innerFloorMat = patchKingdomMaterial(new THREE.MeshStandardMaterial({
      color: 0xb8a68c, roughness: 0.62, metalness: 0.12, emissive: 0x140f08, emissiveIntensity: 0.15,
    }), 'stone')
    put(g, new THREE.CylinderGeometry(R + 0.6, R + 0.6, 0.5, 44), innerFloorMat, 0, FLOOR - 0.25, 0)

    /* ---- 正面长阶：从台基顶一路降到广场 ---- */
    for (let i = 0; i < 10; i++) {
      const z = 22.5 + i * 1.35
      const top = FLOOR - (i + 1) * 0.48
      const w = 15 - i * 0.42
      put(g, new THREE.BoxGeometry(w, 0.5, 1.45), this.mats.pearlWarm, 0, top - 0.25, z)
      put(g, new THREE.BoxGeometry(w, 0.08, 0.20), this.mats.gold, 0, top - 0.02, z - 0.62)
    }

    /* ---- 封闭下层宫墙：正对长阶（+Z）只留正面一道主入口，其余外墙连续不透视 ---- */
    const entranceCenter = 0          // CylinderGeometry 的 0 角朝 +Z，正好对齐正面长阶
    const entranceHalf = 0.36
    // 墙体从门洞右缘开始正扫一整圈，恰好把 (-entranceHalf, +entranceHalf) 留成门洞
    const wallStart = entranceCenter + entranceHalf
    const wallSpan = Math.PI * 2 - entranceHalf * 2
    const wallMat = patchKingdomMaterial(new THREE.MeshStandardMaterial({
      color: 0xfff2dc, roughness: 0.26, metalness: 0.20,
      emissive: 0x2a1d10, emissiveIntensity: 0.35, side: THREE.DoubleSide,
    }), 'pearl')
    const shell = new THREE.Mesh(
      new THREE.CylinderGeometry(R, R, H_LOW, 48, 1, true, wallStart, wallSpan), wallMat)
    shell.position.y = FLOOR + H_LOW / 2
    g.add(shell)
    const jambMat = this.mats.gold
    for (const side of [-1, 1]) {
      const a = entranceCenter + side * entranceHalf
      put(g, new THREE.BoxGeometry(0.85, H_LOW + 0.5, 0.85), jambMat,
        Math.sin(a) * R, FLOOR + H_LOW / 2, Math.cos(a) * R, 0, a, 0)
      const accent = put(g, new THREE.BoxGeometry(0.20, H_LOW - 0.5, 0.22), this.mats.pearl,
        Math.sin(a) * (R + 0.47), FLOOR + H_LOW / 2, Math.cos(a) * (R + 0.47), 0, a, 0)
      accent.userData.dynamic = false
    }
    const gateHalf = R * Math.sin(entranceHalf)          // 门洞半宽（局部）
    const gateZ = R * Math.cos(entranceHalf) + 0.10      // 门扇所在平面
    const GATE_H = H_LOW - 0.62
    // 门楣、暖光门额与半圆金拱：贴在宫殿外立面上（略突出墙面，避免被上层实墙挡住）
    const portalZ = R + 0.35
    put(g, new THREE.BoxGeometry(gateHalf * 2 + 1.8, 1.05, 1.20), this.mats.gold,
      0, FLOOR + H_LOW + 0.10, portalZ, 0, 0, 0)
    put(g, new THREE.BoxGeometry(gateHalf * 2 - 0.3, 0.74, 0.42), this.mats.window,
      0, FLOOR + GATE_H + 0.31, gateZ + 0.42, 0, 0, 0)
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI * (0.06 + 0.11 * i)
      const r = gateHalf + 0.55
      put(g, new THREE.SphereGeometry(0.24, 10, 8), i % 2 ? this.mats.windowWarm : this.mats.pearl,
        Math.cos(a) * r, FLOOR + GATE_H + 0.72 + Math.sin(a) * r, portalZ + 0.52)
    }
    put(g, new THREE.TorusGeometry(gateHalf + 0.55, 0.32, 10, 44, Math.PI), this.mats.gold,
      0, FLOOR + GATE_H + 0.72, portalZ + 0.26, 0, 0, 0)

    /* ---- 正门：双开金门，关着时与实墙一起封死宫殿；钥匙开门时向外旋开 ---- */
    const gateDoorMat = patchKingdomMaterial(new THREE.MeshStandardMaterial({
      color: 0x1b5a82, roughness: 0.22, metalness: 0.52,
      emissive: 0x0a2740, emissiveIntensity: 0.55,
    }), 'pearl')
    const gateDoors = []
    for (const sx of [-1, 1]) {
      const hinge = new THREE.Group()
      hinge.position.set(sx * gateHalf, FLOOR, gateZ)
      const leaf = new THREE.Group()
      const lw = gateHalf
      const cx = -sx * lw / 2
      // 主门扇：深海蓝珍珠底
      put(leaf, new THREE.BoxGeometry(lw - 0.10, GATE_H, 0.50), gateDoorMat, cx, GATE_H / 2, 0)
      // 金框：内外竖边 + 上下横梁
      put(leaf, new THREE.BoxGeometry(0.56, GATE_H, 0.72), this.mats.gold, -sx * 0.30, GATE_H / 2, 0.02)
      put(leaf, new THREE.BoxGeometry(0.56, GATE_H, 0.72), this.mats.gold, -sx * (lw - 0.30), GATE_H / 2, 0.02)
      put(leaf, new THREE.BoxGeometry(lw, 0.62, 0.72), this.mats.gold, cx, GATE_H - 0.31, 0.02)
      put(leaf, new THREE.BoxGeometry(lw, 0.62, 0.72), this.mats.gold, cx, 0.34, 0.02)
      // 中部金腰带
      for (const yy of [GATE_H * 0.36, GATE_H * 0.64]) {
        put(leaf, new THREE.BoxGeometry(lw - 1.0, 0.22, 0.66), this.mats.goldSoft, cx, yy, 0.03)
      }
      // 门心大圆章：金环托珍珠，上下各一颗小珠
      const medalY = GATE_H * 0.52
      const medR = Math.min(1.18, lw * 0.32)
      put(leaf, new THREE.TorusGeometry(medR, 0.15, 8, 30), this.mats.gold, cx, medalY, 0.36)
      const heart = put(leaf, new THREE.SphereGeometry(medR * 0.58, 18, 12), this.mats.pearl, cx, medalY, 0.34)
      heart.scale.z = 0.55
      put(leaf, new THREE.SphereGeometry(medR * 0.26, 12, 8), this.mats.windowWarm, cx, medalY + medR * 1.65, 0.34)
      put(leaf, new THREE.SphereGeometry(medR * 0.26, 12, 8), this.mats.windowWarm, cx, medalY - medR * 1.65, 0.34)
      // 中缝暖光条：贴在两扇门的内缘，关着时只透出一线光，内部完全不可见
      put(leaf, new THREE.BoxGeometry(0.16, GATE_H * 0.84, 0.12), this.mats.windowWarm,
        -sx * (lw - 0.02), GATE_H * 0.5, 0.42)
      // 金色门钉
      for (let r = 0; r < 5; r++) {
        for (const col of [0.24, 0.76]) {
          put(leaf, new THREE.SphereGeometry(0.085, 8, 6), this.mats.gold,
            -sx * lw * col, GATE_H * (0.11 + r * 0.195), 0.31)
        }
      }
      hinge.add(leaf)
      // 会转动的门扇不能参与静态合并，否则开合旋转会被烘死
      hinge.traverse(o => { if (o.isMesh) o.userData.dynamic = true })
      g.add(hinge)
      gateDoors.push({ hinge, sx })
    }
    this.gateDoors = gateDoors
    // 门两侧的高脚金灯
    for (const sx of [-1, 1]) {
      const lx = sx * (gateHalf + 1.15)
      put(g, new THREE.CylinderGeometry(0.52, 0.74, 0.55, 12), this.mats.gold, lx, FLOOR + 0.28, gateZ + 0.65)
      put(g, new THREE.CylinderGeometry(0.22, 0.30, 3.1, 10), this.mats.goldSoft, lx, FLOOR + 1.9, gateZ + 0.65)
      put(g, new THREE.SphereGeometry(0.58, 16, 12), this.mats.windowWarm, lx, FLOOR + 3.9, gateZ + 0.65)
      put(g, new THREE.TorusGeometry(0.64, 0.10, 8, 22), this.mats.gold, lx, FLOOR + 3.9, gateZ + 0.65, Math.PI / 2, 0, 0)
    }

    /* 墙面以浅金竖向壁柱和珍珠浮雕分节，外观保持实墙，入口成为唯一视线通道 */
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2
      const relative = Math.atan2(Math.sin(a - entranceCenter), Math.cos(a - entranceCenter))
      if (Math.abs(relative) < entranceHalf + 0.18) continue
      const x = Math.sin(a) * (R + 0.12), z = Math.cos(a) * (R + 0.12)
      put(g, new THREE.BoxGeometry(0.24, H_LOW * 0.82, 0.28), this.mats.goldSoft,
        x, FLOOR + H_LOW * 0.5, z, 0, a, 0)
      put(g, new THREE.SphereGeometry(0.42, 10, 8), this.mats.windowWarm,
        Math.sin(a) * (R + 0.2), FLOOR + H_LOW * 0.65, Math.cos(a) * (R + 0.2), 0, a, 0)
    }

    /* ---- 上层：实心墙鼓 + 16 根壁柱 + 8 扇高窗 ---- */
    put(g, new THREE.CylinderGeometry(R, R, H_UP, 40), this.mats.pearlWarm,
      0, FLOOR + H_LOW + H_UP / 2, 0)
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2
      const cx = Math.sin(a) * (R + 0.2)
      const cz = Math.cos(a) * (R + 0.2)
      put(g, new THREE.CylinderGeometry(0.50, 0.56, H_UP * 0.9, 10), this.mats.pearlWarm,
        cx, FLOOR + H_LOW + H_UP * 0.45, cz)
      put(g, new THREE.CylinderGeometry(0.68, 0.56, 0.50, 12), this.mats.gold,
        cx, FLOOR + H_LOW + H_UP * 0.9, cz)
    }
    const facet = Math.cos(Math.PI / 40)
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2
      const nx = Math.sin(a)
      const nz = Math.cos(a)
      const wy = FLOOR + H_LOW + H_UP * 0.52
      const wr = (R + 0.02) * facet
      put(g, new THREE.PlaneGeometry(2.6, 4.6), this.mats.stone, nx * wr, wy, nz * wr, 0, a, 0)
      put(g, new THREE.PlaneGeometry(2.05, 4.1), this.mats.windowWarm,
        nx * (wr + 0.04), wy, nz * (wr + 0.04), 0, a, 0)
      put(g, new THREE.TorusGeometry(1.30, 0.16, 6, 22, Math.PI), this.mats.gold,
        nx * (wr + 0.06), wy + 0.10, nz * (wr + 0.06), 0, a, 0)
    }

    /* ---- 双层金檐 ---- */
    put(g, new THREE.CylinderGeometry(R + 1.9, R + 0.9, 1.3, 44), this.mats.gold, 0, TOP + 0.55, 0)
    put(g, new THREE.CylinderGeometry(R + 0.8, R + 0.8, 1.0, 44), this.mats.pearlWarm, 0, TOP + 1.60, 0)
    put(g, new THREE.CylinderGeometry(R + 1.3, R + 0.8, 0.6, 44), this.mats.gold, 0, TOP + 2.35, 0)
    /* 檐口一圈珍珠灯：入夜后整座宫殿最亮的一道轮廓 */
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2
      put(g, new THREE.SphereGeometry(i % 2 ? 0.26 : 0.34, 10, 8),
        i % 2 ? this.mats.pearl : this.mats.windowWarm,
        Math.sin(a) * (R + 1.98), TOP + 1.02, Math.cos(a) * (R + 1.98))
    }

    /* ---- 主穹顶：16 条金肋 + 底部金环 + 发光光环 ---- */
    const domeY = TOP + 2.7
    const domeR = R - 3.0
    const dome = new THREE.Mesh(
      shellRoof(domeR,16), this.mats.pearlLilac)
    dome.position.y = domeY
    dome.scale.y = 1.0
    g.add(dome)
    put(g, new THREE.TorusGeometry(domeR + 0.05, 0.26, 8, 60), this.mats.gold, 0, domeY, 0, Math.PI / 2, 0, 0)
    put(g, new THREE.TorusGeometry(domeR + 0.92, 0.13, 8, 72), this.mats.window, 0, domeY - 0.55, 0, Math.PI / 2, 0, 0)
    for (let i = 0; i < 16; i++) {
      const rib = new THREE.Mesh(
        new THREE.TorusGeometry(domeR + 0.08, 0.20, 6, 40, Math.PI * 0.5), this.mats.gold)
      rib.position.y = domeY
      rib.rotation.y = (i / 16) * Math.PI * 2
      rib.rotation.z = Math.PI / 2
      rib.scale.y = 1.0
      g.add(rib)
    }

    /* ---- 采光亭：发光的鼓身 + 金冠 + 尖顶 + 明珠 ---- */
    const lanY = domeY + domeR * 1.0
    put(g, new THREE.CylinderGeometry(4.8, 5.4, 0.9, 24), this.mats.gold, 0, lanY + 0.45, 0)
    put(g, new THREE.CylinderGeometry(3.6, 3.8, 2.0, 20), this.mats.windowWarm, 0, lanY + 1.90, 0)
    put(g, new THREE.CylinderGeometry(4.4, 3.9, 0.5, 24), this.mats.gold, 0, lanY + 3.15, 0)
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(3.9, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), this.mats.gold)
    cap.position.y = lanY + 3.40
    cap.scale.y = 0.85
    g.add(cap)
    put(g, new THREE.ConeGeometry(1.15, 3.2, 12), this.mats.gold, 0, lanY + 6.70, 0)
    const crownOrb = put(g, new THREE.SphereGeometry(1.15, 16, 12), this.mats.window, 0, lanY + 8.70, 0)
    crownOrb.userData.dynamic = true          // 会一呼一吸，不能参与合并
    this.crownOrb = crownOrb

    /* ---- 两座副塔：站在第二级台基上，比主殿矮一大截 ---- */
    for (const sx of [-1, 1]) {
      const tower = this.buildTower(g, sx * 23, 3.2, 0, 0.55, sx * 0.2, sx > 0 ? 1 : 0)
      tower.rotation.y = sx * 0.2
    }

    /* ---- 台基上的珊瑚花园 ---- */
    for (let i = 0; i < 18; i++) {
      const a = rand(0, Math.PI * 2)
      const r = rand(20, 29)
      const cx = Math.cos(a) * r
      const cz = Math.sin(a) * r
      if (cz > 0 && Math.abs(cx)<6) continue
      put(g, reef('fan',2.3), i % 3 ? this.mats.coral : this.mats.violet,
        cx, 1.0, cz, rand(-0.25, 0.25), 0, rand(-0.25, 0.25))
    }

    this.scene.add(g)
    mergeStaticGroup(g)
    this.palaceGroup = g
    /* 囚室在殿内正中央；正门触发点在宫殿正前方（+Z） */
    this.cageWorld = new THREE.Vector3(p.x, y + FLOOR * g.scale.x, p.z)
    this.gateFloorY = y + FLOOR * g.scale.x
    this.gateWorld = new THREE.Vector3(
      p.x,
      y + (FLOOR + GATE_H * 0.5) * g.scale.x,
      p.z + gateZ * g.scale.x
    )
  }

  // ---------------- 囚禁公主的房间与公主 ----------------
  buildPrincessRoom() {
    const g = new THREE.Group()
    const cw = this.cageWorld || new THREE.Vector3(KINGDOM.cage.x, KINGDOM.cage.y, KINGDOM.cage.z)
    g.position.copy(cw)

    /* 房间是按「宫殿尺度」画的一整套构件，整体乘 0.6 之后才配得上 1.35 米高的人鱼：
       原来 7.2 米高的墙、3.4 米半径的屋子，对一条小人鱼来说大得像礼堂。
       人鱼本身在下面会反向补偿缩放，保持世界身高不变。 */
    const S = 0.6
    g.scale.setScalar(S)

    /* 房间尺度：站在祭坛上，正面（+z）留拱门让公主游出；真正的锁在宫殿外层正门。
       内部小门已按需求移除，不再是交互目标。 */
    const R = 3.4
    const BASE_H = 1.1
    const WALL_H = 7.2
    const y0 = BASE_H            // 室内地面高度

    // 八角台基 + 一圈金色压边
    put(g, new THREE.CylinderGeometry(R + 0.8, R + 1.05, BASE_H, 8), this.mats.pearlWarm, 0, BASE_H / 2, 0)
    const baseRing = put(g, new THREE.TorusGeometry(R + 0.82, 0.13, 8, 8), this.mats.gold, 0, BASE_H, 0)
    baseRing.rotation.x = Math.PI / 2
    baseRing.rotation.z = Math.PI / 8

    // 正面的三级台阶
    for (let i = 0; i < 3; i++) {
      put(g, new THREE.BoxGeometry(3.4 - i * 0.5, 0.34, 1.0), this.mats.pearlWarm,
        0, 0.17 + i * 0.33, R + 1.55 - i * 0.55)
    }

    /* 八根立柱：柱础、柱身、金柱头 —— 气派就靠这一圈的节奏感 */
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8
      const cx = Math.cos(a) * R
      const cz = Math.sin(a) * R
      put(g, new THREE.CylinderGeometry(0.62, 0.72, 0.34, 10), this.mats.gold, cx, y0 + 0.17, cz)
      put(g, new THREE.CylinderGeometry(0.40, 0.50, WALL_H, 12), this.mats.pearlWarm, cx, y0 + WALL_H / 2, cz)
      put(g, new THREE.CylinderGeometry(0.60, 0.44, 0.5, 12), this.mats.gold, cx, y0 + WALL_H + 0.25, cz)
      // 柱身上的金箍
      put(g, new THREE.TorusGeometry(0.47, 0.06, 6, 16), this.mats.gold, cx, y0 + WALL_H * 0.42, cz)
    }

    /* 后侧实墙与拱形窗：使用不透明珍珠石材，窗面为发光玻璃但不透视室内 */
    const panelMat = patchKingdomMaterial(new THREE.MeshStandardMaterial({
      color: 0xdff3f8, roughness: 0.34, metalness: 0.20, side: THREE.DoubleSide,
    }), 'pearl')
    const wallAngles = [0, 2, 3, 4, 5, 6, 7] // 1 对应 +Z 的双扇门
    for (const idx of wallAngles) {
      const a0 = (idx / 8) * Math.PI * 2 + Math.PI / 8
      const a1 = ((idx + 1) / 8) * Math.PI * 2 + Math.PI / 8
      const am = (a0 + a1) / 2
      const segLen = 2 * R * Math.sin(Math.PI / 8)
      // 弧形墙板（用薄柱面片：CylinderGeometry 的开口段）
      const panel = new THREE.Mesh(
        new THREE.CylinderGeometry(R, R, WALL_H, 14, 1, true, -Math.PI / 8, Math.PI / 4),
        panelMat
      )
      panel.position.y = y0 + WALL_H / 2
      panel.rotation.y = -am + Math.PI / 2
      g.add(panel)
      // 拱形不透明发光窗面：保留宫殿装饰感，同时遮住室内
      const win = new THREE.Mesh(
        new THREE.CircleGeometry(0.92, 20, 0, Math.PI),
        this.mats.windowWarm
      )
      win.position.set(Math.cos(am) * (R - 0.05), y0 + WALL_H * 0.58, Math.sin(am) * (R - 0.05))
      win.rotation.y = -am + Math.PI / 2
      win.scale.y = 1.35
      g.add(win)
      // 窗框
      const frame = new THREE.Mesh(
        new THREE.TorusGeometry(0.95, 0.09, 6, 20, Math.PI),
        this.mats.gold
      )
      frame.position.copy(win.position).y += 0.0
      frame.rotation.y = win.rotation.y
      frame.scale.y = 1.35
      g.add(frame)
      // 墙板底部的金压条
      const sill = new THREE.Mesh(new THREE.BoxGeometry(segLen * 0.98, 0.16, 0.2), this.mats.gold)
      sill.position.set(Math.cos(am) * R, y0 + 0.4, Math.sin(am) * R)
      sill.rotation.y = -am
      g.add(sill)
    }

    /* 正面只保留金色拱框与珠饰；小门扇与小门锁已删除 */
    const archH = 4.4
    put(g, new THREE.TorusGeometry(1.62, 0.16, 8, 24, Math.PI), this.mats.gold, 0, y0 + archH + 0.1, R)
    for (let i = 0; i < 5; i++) {
      const a = Math.PI * (0.1 + 0.2 * i)
      put(g, new THREE.SphereGeometry(0.13, 10, 8), this.mats.pearl,
        Math.cos(a) * 1.62, y0 + archH + 0.1 + Math.sin(a) * 1.62, R)
    }

    /* 穹顶：珍珠壳体 + 八条金肋 + 金顶尖 + 明珠 */
    const roofY = y0 + WALL_H + 0.5
    put(g, new THREE.CylinderGeometry(R + 0.55, R + 0.55, 0.5, 26), this.mats.gold, 0, roofY, 0)
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(R + 0.25, 30, 16, 0, Math.PI * 2, 0, Math.PI * 0.5),
      this.mats.pearl
    )
    dome.position.y = roofY + 0.25
    dome.scale.y = 0.86
    g.add(dome)
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2
      const rib = new THREE.Mesh(new THREE.TorusGeometry(R + 0.3, 0.09, 6, 24, Math.PI * 0.5), this.mats.gold)
      rib.position.y = roofY + 0.25
      rib.rotation.y = a
      rib.rotation.z = Math.PI / 2
      g.add(rib)
    }
    put(g, new THREE.ConeGeometry(0.42, 1.5, 10), this.mats.gold, 0, roofY + 3.5, 0)
    put(g, new THREE.SphereGeometry(0.34, 14, 10), this.mats.window, 0, roofY + 4.4, 0)

    /* 室内：暖光 + 一圈珠宝堆（她被困在这里，但仍是公主的待遇） */
    const lamp = new THREE.PointLight(0xffd9a0, 2.2, 8.5, 2)
    lamp.position.set(0, y0 + WALL_H * 0.8, 0)
    g.add(lamp)
    for (let i = 0; i < 14; i++) {
      const a = rand(0, Math.PI * 2)
      const r = rand(1.4, R - 0.8)
      const m = new THREE.Mesh(
        new THREE.IcosahedronGeometry(rand(0.12, 0.24), 0),
        this.jewelMat || this.mats.pearl
      )
      m.position.set(Math.cos(a) * r, y0 + 0.12, Math.sin(a) * r)
      m.scale.y = rand(0.6, 1.0)
      g.add(m)
    }

    /* 屋外的珊瑚与海草：让它不是孤零零一个盒子 */
    for (let i = 0; i < 10; i++) {
      const a = rand(0, Math.PI * 2)
      const r = rand(R + 1.6, R + 3.4)
      if (Math.sin(a) > 0 && Math.abs(Math.cos(a)*r)<2.8) continue
      put(g, reef('antler',1.18),
        i % 3 ? this.mats.coral : this.mats.coral2,
        Math.cos(a) * r, 0.2, Math.sin(a) * r, rand(-0.2, 0.2), 0, rand(-0.2, 0.2))
    }

    this.scene.add(g)
    this.cage = g

    // 公主：同款人鱼，金色尾巴 + 王冠，站在屋里
    this.buildPrincess(g, S, y0)
  }

  buildPrincess(g, S, y0) {
    const princess = createMermaid(this.heroRoot || createAnimeGirl().group, { height: PLAYER_H })
    princess.uniforms.uTop.value.set('#ffe7b0')
    princess.uniforms.uTip.value.set('#ffc04d')
    princess.uniforms.uGlow.value.set('#fff0bf')
    princess.root.scale.setScalar(PRINCESS_SCALE / S)   // 抵消房间组的缩放，人鱼仍是世界尺度
    const crown = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.035, 8, 20), this.mats.gold)
    crown.position.set(0, 1.52, 0)
    crown.rotation.x = Math.PI / 2
    princess.root.add(crown)
    const crownParts = [crown]
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.16, 6), this.mats.gold)
      spike.position.set(Math.cos(a) * 0.19, 1.6, Math.sin(a) * 0.19)
      princess.root.add(spike)
      crownParts.push(spike)
    }
    princess.crown = crownParts
    princess.root.position.set(0, y0, 0)
    princess.root.rotation.y = Math.PI
    g.add(princess.root)
    this.princess = princess
    this.princessHome = new THREE.Vector3(0, y0, 0)
    this.attachPrincessModel(princess)
  }

  /** 外部模型就绪后，把程序化王冠改成贴合新模型头顶的小金冠（位置按模型实测头顶） */
  fitCrownToModel(princess) {
    const [crown, ...spikes] = princess.crown || []
    if (!crown) return
    crown.geometry.dispose()
    crown.geometry = new THREE.TorusGeometry(0.115, 0.02, 8, 20)
    crown.position.set(0.06, 1.30, -0.11)
    crown.rotation.set(Math.PI / 2, 0, 0)
    spikes.forEach((sp, i) => {
      const a = (i / 5) * Math.PI * 2
      sp.geometry.dispose()
      sp.geometry = new THREE.ConeGeometry(0.02, 0.085, 6)
      sp.position.set(0.06 + Math.cos(a) * 0.115, 1.355, -0.11 + Math.sin(a) * 0.115)
    })
  }

  /**
   * 用外部人鱼公主模型（Tripo 模型，无骨骼）替换程序化身体。
   * 程序化人鱼先当占位，模型就绪后隐藏，只保留 root 上的金王冠；
   * 外部模型接口与 createMermaid 一致，update 里做上下漂动与轻微摆动。
   */
  attachPrincessModel(princess) {
    const model = createPrincessModel({ height: PLAYER_H })
    princess.root.add(model.root)
    princess.external = model
    princess.update = (dt, t, s) => model.update(dt, t, s)
    const useExternal = () => {
      if (this.princess !== princess) return
      // 隐藏程序化身体，保留王冠（挂在 root 上，不属于 visual）
      if (princess.visual) princess.visual.visible = false
      if (princess.tail) princess.tail.visible = false
      if (princess.fin) princess.fin.visible = false
      if (princess.belt) princess.belt.visible = false
      this.fitCrownToModel(princess)
      princess.isExternal = true
    }
    if (model.ready) useExternal()
    else model.onReady = useExternal
  }

  /* ------------------------------------------------------------
   *  财宝地毯：广场上铺满珠宝
   *  用 InstancedMesh 分批画，几百颗宝石也只占几次绘制调用；
   *  颜色走 instanceColor，材质是珠宝专用的折射/闪烁着色器。
   * ---------------------------------------------------------- */
  buildTreasureFloor() {
    const p = KINGDOM.palace
    const cx = p.x
    const cz = p.z + 18            // 广场中心（房间前面的空地）

    const gemShape = (geo, mat, n, radius, jitter, colorFn, scaleFn) => {
      const mesh = new THREE.InstancedMesh(geo, mat, n)
      mesh.frustumCulled = false
      const dummy = new THREE.Object3D()
      const c = new THREE.Color()
      for (let i = 0; i < n; i++) {
        const a = rand(0, Math.PI * 2)
        const r = Math.sqrt(Math.random()) * radius
        const x = cx + Math.cos(a) * r
        const z = cz + Math.sin(a) * r
        const y = bedHeight(x, z) + jitter * Math.random()
        dummy.position.set(x, y, z)
        dummy.rotation.set(rand(-0.4, 0.4), rand(0, Math.PI * 2), rand(-0.4, 0.4))
        const s0 = scaleFn()
        dummy.scale.set(s0, s0 * rand(0.7, 1.2), s0)
        dummy.updateMatrix()
        mesh.setMatrixAt(i, dummy.matrix)
        c.set(colorFn())
        mesh.setColorAt(i, c)
      }
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      this.scene.add(mesh)
      return mesh
    }

    const diamondMat = patchJewelMaterial(new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.08, metalness: 0.55,
      emissive: 0x224466, emissiveIntensity: 0.35,
    }))
    const pearlMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.18, metalness: 0.25 })
    patchKingdomMaterial(pearlMat, 'pearl')
    const coinMat = new THREE.MeshStandardMaterial({ color: 0xffd772, roughness: 0.22, metalness: 0.95 })
    patchKingdomMaterial(coinMat, 'gold')

    const palette = ['#7ad4ff', '#a9f0ff', '#ffd9f0', '#c9a6ff', '#9dffd8', '#ffe9a8', '#ff9ec4', '#e8f7ff']

    // 钻石（八面体）：最大批，铺满广场
    gemShape(new THREE.OctahedronGeometry(0.20, 0), diamondMat, 700, 19,
      0.12, () => palette[randInt(0, palette.length - 1)], () => rand(0.9, 2.0))
    // 祖母绿（二十面体）
    gemShape(new THREE.IcosahedronGeometry(0.18, 0), diamondMat, 400, 20,
      0.10, () => ['#8dffc9', '#4fd6a0', '#b8ffe6'][randInt(0, 2)], () => rand(0.9, 1.9))
    // 珍珠
    gemShape(new THREE.SphereGeometry(0.16, 10, 8), pearlMat, 440, 21,
      0.08, () => ['#fff6e8', '#ffe8f2', '#e6f4ff', '#fff0c8'][randInt(0, 3)], () => rand(1.0, 2.0))
    // 金币（薄圆柱）
    const coinGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.022, 10)
    gemShape(coinGeo, coinMat, 500, 22, 0.06, () => '#ffcf5e', () => rand(1.0, 2.0))

    // ---- 宝石丘：主街上几堆成堆的珠宝，比均匀撒一层更像「铺满」 ----
    const pileAt = (x, z, n, spread) => {
      const grp = new THREE.Group()
      const baseY = bedHeight(x, z)
      for (let i = 0; i < n; i++) {
        const a = rand(0, Math.PI * 2)
        const rr = Math.sqrt(Math.random()) * spread
        const h = rand(0, 0.9) * (1 - rr / spread)
        const m = new THREE.Mesh(
          new THREE.OctahedronGeometry(rand(0.16, 0.34), 0), diamondMat)
        m.position.set(x + Math.cos(a) * rr, baseY + 0.12 + h, z + Math.sin(a) * rr)
        m.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3))
        grp.add(m)
        grp.userData.dynamic = false
      }
      this.scene.add(grp)
      return grp
    }
    const pz = KINGDOM.palace.z
    for (let i = 0; i < 8; i++) {
      const side = i % 2 ? 1 : -1
      pileAt(p.x + side * rand(7, 13), pz + 26 + Math.floor(i / 2) * 13, 34, rand(1.2, 2.2))
    }

    // ---- 宝箱：几个打开的箱子，珠子从里面淌出来 ----
    const chestAt = (x, z, rotY) => {
      const g = new THREE.Group()
      g.position.set(x, bedHeight(x, z), z)
      g.rotation.y = rotY
      const wood = new THREE.MeshStandardMaterial({ color: 0x7a4a22, roughness: 0.65, metalness: 0.1 })
      patchKingdomMaterial(wood, 'wood')
      put(g, new THREE.BoxGeometry(1.5, 0.9, 1.0), wood, 0, 0.45, 0)
      for (const sx of [-0.45, 0.45]) {
        put(g, new THREE.BoxGeometry(0.12, 0.95, 1.04), this.mats.gold, sx, 0.45, 0)
      }
      const lid = new THREE.Group()
      lid.position.set(0, 0.9, -0.5)
      lid.rotation.x = -1.15
      put(lid, new THREE.BoxGeometry(1.5, 0.18, 1.0), wood, 0, 0.09, 0.5)
      put(lid, new THREE.BoxGeometry(1.55, 0.1, 1.06), this.mats.gold, 0, 0.2, 0.5)
      g.add(lid)
      for (let i = 0; i < 14; i++) {
        const m = new THREE.Mesh(new THREE.OctahedronGeometry(rand(0.07, 0.14), 0), diamondMat)
        m.position.set(rand(-0.6, 0.6), rand(0.75, 1.05), rand(-0.35, 0.45))
        m.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3))
        g.add(m)
      }
      this.scene.add(g)
      return g
    }
    this.chests = []
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.6
      const r = 9.5
      this.chests.push(chestAt(cx + Math.cos(a) * r, cz + Math.sin(a) * r, -a + Math.PI / 2))
    }
  }

  // ---------------- 珠宝 ----------------
  buildJewels() {
    // 按权重分配数量；岛屿周边另外再铺 ISLAND_JEWELS 件
    const totalW = JEWELS.reduce((a, j) => a + j.weight, 0)
    const plan = JEWELS.map((j) => ({
      j,
      n: Math.round((j.weight / totalW) * JEWEL_COUNT),
      extra: Math.round((j.weight / totalW) * ISLAND_JEWELS),
    }))

    const geoByShape = {
      gem: new THREE.OctahedronGeometry(0.5, 0),
      pearl: new THREE.IcosahedronGeometry(0.5, 2),
      shell: new THREE.SphereGeometry(0.5, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.6),
      necklace: new THREE.TorusGeometry(0.55, 0.09, 8, 26),
      crown: new THREE.ConeGeometry(0.5, 0.7, 6),
    }

    const dummy = new THREE.Object3D()
    for (const { j, n, extra } of plan) {
      const geo = geoByShape[j.shape]
      const mat = patchJewelMaterial(new THREE.MeshStandardMaterial({
        color: new THREE.Color(j.color),
        emissive: new THREE.Color(j.emissive),
        emissiveIntensity: 1.5,
        metalness: j.shape === 'pearl' ? 0.25 : 0.65,
        roughness: j.shape === 'pearl' ? 0.18 : 0.12,
      }))
      const total = n + extra
      const mesh = new THREE.InstancedMesh(geo, mat, total)
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      mesh.frustumCulled = false
      this.scene.add(mesh)

      for (let i = 0; i < total; i++) {
        // 分布：宫内 25%、广场 30%、外围 45%；最后 extra 件环岛铺开
        let x, z
        if (i < n) {
          if (i % 10 < 3) {
            x = KINGDOM.palace.x + rand(-34, 34)
            z = KINGDOM.palace.z + rand(-6, 34)
          } else if (i % 10 < 6) {
            x = KINGDOM.city.x + rand(-90, 90)
            z = KINGDOM.city.z + rand(-90, 90)
          } else {
            const a = rand(0, Math.PI * 2)
            const r = rand(72, 285)
            x = KINGDOM.city.x + Math.cos(a) * r
            z = KINGDOM.city.z + Math.sin(a) * r * 0.9
          }
        } else {
          // 人鱼王国岛屿周边：环岛 20~58m 的海底，刚下潜就能看到成片珠宝
          const a = rand(0, Math.PI * 2)
          const r = rand(20, 58)
          x = KINGDOM.island.x + Math.cos(a) * r
          z = KINGDOM.island.z + Math.sin(a) * r
        }
        const ground = bedHeight(x,z)
        const y = Math.max(ground, 3-this.solids.distance(new THREE.Vector3(x,3,z), new THREE.Vector3(0,-1,0),3-ground))+.68
        const rotY = rand(0, Math.PI * 2)
        const sc = j.size * rand(0.8, 1.25)
        dummy.position.set(x, y, z)
        dummy.rotation.set(rand(-0.3, 0.3), rotY, rand(-0.3, 0.3))
        dummy.scale.setScalar(sc)
        dummy.updateMatrix()
        mesh.setMatrixAt(i, dummy.matrix)

        this.pickups.push({
          mesh, index: i, x, y, z, rotY, sc,
          name: j.name, value: j.value, color: j.emissive,
          collected: false,
        })
      }
      mesh.instanceMatrix.needsUpdate = true
      this.jewelMeshes.push(mesh)
    }
    this.nearestIdx = -1
  }

  // ---------------- 装饰：珊瑚 / 海草 / 贝壳 ----------------
  buildDecor() {
    const g = new THREE.Group()
    const coralMats = [0xff527b,0xff8840,0xffcf45,0x55efba,0x49d5ff,0xa07aff,0xff7cda].map(color => patchKingdomMaterial(new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:.23,side:THREE.DoubleSide}), 'coral'))
    /* 海草、贝壳的材质提到循环外：原来是每丛海草就 new 一个材质，
       三百丛就是三百个独立材质，既浪费也挡住了后面的几何合并 */
    const kelpA = patchKingdomMaterial(new THREE.MeshStandardMaterial({ color: 0x2f9c74, roughness: 0.75 }), 'coral')
    const kelpB = patchKingdomMaterial(new THREE.MeshStandardMaterial({ color: 0x3fb98a, roughness: 0.75 }), 'coral')
    const shellMat = patchKingdomMaterial(new THREE.MeshStandardMaterial({
      color: 0xf6dfe6, roughness: 0.40, metalness: 0.20, side: THREE.DoubleSide,
    }), 'pearl')
    /* 城摊大之后，装饰不能再按老半径撒：城里空、城外挤。
       现在按「城内 / 中环 / 郊外」三层给量，越靠外越稀。 */
    const spots = []
    for (let i = 0; i < 250; i++) spots.push(rand(26, 120))   // 城内：房子之间填满
    for (let i = 0; i < 180; i++) spots.push(rand(120, 172))  // 中环
    for (let i = 0; i < 130; i++) spots.push(rand(172, 250))  // 郊外远景

    const starMat = patchKingdomMaterial(new THREE.MeshStandardMaterial({
      color: 0xffa06b, roughness: 0.72, metalness: 0.06,
    }), 'coral')
    const anemoneMat = patchKingdomMaterial(new THREE.MeshStandardMaterial({
      color: 0xff7fb5, roughness: 0.55, metalness: 0.04,
      emissive: 0x3a0b1e, emissiveIntensity: 0.45,
    }), 'coral')

    for (let i = 0; i < spots.length; i++) {
      const a = rand(0, Math.PI * 2)
      const r = spots[i]
      const x = KINGDOM.city.x + Math.cos(a) * r
      const z = KINGDOM.city.z + Math.sin(a) * r * 0.92
      const y = bedHeight(x, z)
      if (Math.abs(x-KINGDOM.palace.x)<4 && Math.abs(z-KINGDOM.palace.z)<23) continue
      const kind = i % 5

      if (kind === 0) {
        const id = ['antler','fan','plate','sponge'][i % 4]
        const h = rand(1.6, 4.1)
        put(g, reef(id), coralMats[i % 7], x, y-.09, z, 0, a, 0, h, h, h)
      } else if (kind === 1) {
        const h = rand(2.6, 6.4)
        const mat = i%2 ? kelpA : kelpB
        mat.side = THREE.DoubleSide
        put(g, reef(i%2 ? 'grass':'kelp'), mat, x, y-.1, z, 0, a, 0, h*.61, h, h*.61)
      } else if (kind === 2) {
        // 扇贝：半圆薄片
        const s = new THREE.Mesh(
          new THREE.SphereGeometry(rand(0.6, 1.5), 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.45),
          shellMat
        )
        s.position.set(x, y + 0.2, z)
        s.rotation.set(rand(-0.2, 0.2), rand(0, 3), rand(-0.2, 0.2))
        s.scale.y = 0.45
        g.add(s)
      } else if (kind === 3) {
        // 海葵：短茎 + 顶端一圈触手，最容易让人认出「这是海底」
        const h = rand(0.8, 2.0)
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.42, h, 8), anemoneMat)
        stem.position.set(x, y + h / 2, z)
        g.add(stem)
        const knobR = rand(0.34, 0.56)
        const knob = new THREE.Mesh(new THREE.SphereGeometry(knobR * 0.62, 10, 8), anemoneMat)
        knob.position.set(x, y + h, z)
        g.add(knob)
        const nT = randInt(7, 11)
        for (let k = 0; k < nT; k++) {
          const aa = (k / nT) * Math.PI * 2
          const t = new THREE.Mesh(
            new THREE.CylinderGeometry(0.045, 0.085, knobR * 2.4, 5),
            anemoneMat
          )
          t.position.set(
            x + Math.cos(aa) * knobR * 0.82,
            y + h + knobR * 0.75,
            z + Math.sin(aa) * knobR * 0.82
          )
          t.rotation.set(Math.sin(aa) * 0.45, 0, -Math.cos(aa) * 0.45)
          g.add(t)
        }
      } else {
        // 海星：五条扁平的角从中心放射出去
        const s = rand(0.5, 1.2)
        for (let k = 0; k < 5; k++) {
          const aa = (k / 5) * Math.PI * 2 + rand(-0.08, 0.08)
          const arm = new THREE.Mesh(new THREE.BoxGeometry(s * 0.32, 0.12, s * 1.1), starMat)
          arm.position.set(x + Math.cos(aa) * s * 0.55, y + 0.16, z + Math.sin(aa) * s * 0.55)
          arm.rotation.y = -aa
          arm.rotation.z = rand(-0.12, 0.12)
          g.add(arm)
        }
      }
    }
    mergeStaticGroup(g)
    this.scene.add(g)
  }

  buildBubbles() {
    const N = 420
    const pos = new Float32Array(N * 3)
    const seed = new Float32Array(N)
    for (let i = 0; i < N; i++) {
      pos[i * 3] = rand(-220, 220)
      pos[i * 3 + 1] = rand(SEABED_Y, 0)
      pos[i * 3 + 2] = rand(-220, 220) - 20
      seed[i] = Math.random()
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1))
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uTime;
        varying float vA;
        void main(){
          vec3 p = position;
          p.y = mod(p.y + uTime * (2.2 + aSeed * 2.6) - 40.0, 42.0) - 40.0;
          p.x += sin(uTime * 0.8 + aSeed * 30.0) * 0.7;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = (2.0 + aSeed * 5.0) * (18.0 / -mv.z) * 2.0;
          gl_Position = projectionMatrix * mv;
          vA = smoothstep(-40.0, -36.0, p.y) * (0.25 + aSeed * 0.5);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vA;
        void main(){
          vec2 d = gl_PointCoord - 0.5;
          float r = length(d);
          if (r > 0.5) discard;
          float a = smoothstep(0.5, 0.1, r) * vA;
          gl_FragColor = vec4(0.75, 0.95, 1.0, a);
        }
      `,
    })
    const pts = new THREE.Points(geo, mat)
    pts.frustumCulled = false
    this.bubbles = pts
    this.bubblesMat = mat
    this.scene.add(pts)
  }

  buildGuide() {
    // 拿到钥匙后出现的指引箭头：始终悬在玩家前方，指向宫殿外层正门
    const g = new THREE.Group()
    const mat = new THREE.MeshBasicMaterial({ color: 0x7fe9ff, transparent: true, opacity: 0.9 })
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.1, 4), mat)
    body.rotation.x = Math.PI / 2
    g.add(body)
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.7), mat)
    tail.position.z = -0.8
    g.add(tail)
    g.visible = false
    this.guide = g
    this.scene.add(g)

    // 宫殿上方的光柱：远处也能看到目标在哪
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(5, 12, 70, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x66ddff, transparent: true, opacity: 0.05, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
    )
    beam.position.set(KINGDOM.palace.x, 0, (this.gateWorld?.z ?? KINGDOM.palace.z + 8) + 5)
    beam.visible = false
    this.beam = beam
    this.scene.add(beam)
  }

  attachHero(hero) {
    if (this.heroRoot || !hero?.root) return
    const oldHuman = this.human
    const oldDiver = this.player
    this.heroRoot = hero.root
    this.heroAnim = hero
    // 主角模型换了：好友化身下一帧按新模型重建
    if (this.remoteAvatar) {
      this.scene.remove(this.remoteAvatar.root)
      this.remoteAvatar = null
      this.remoteCur = null
    }
    this.buildPlayer()
    // 公主已经换成外部模型时不再重建（模型与主角身体无关），只替换主角
    const rebuildPrincess = !this.princess?.isExternal
    const oldPrincess = rebuildPrincess ? this.princess.root : null
    if (rebuildPrincess) this.buildPrincess(this.cage, this.cage.scale.x, this.princessHome.y)
    const swaps = [[this.human, oldHuman], [this.player, oldDiver]]
    if (oldPrincess) swaps.push([this.princess.root, oldPrincess])
    for (const [current, previous] of swaps) {
      current.visible = previous.visible
      current.position.copy(previous.position)
      current.quaternion.copy(previous.quaternion)
      current.scale.copy(previous.scale)
      previous.removeFromParent()
    }
    const oldRoots = [oldHuman, oldDiver]
    if (oldPrincess) oldRoots.push(oldPrincess)
    const materials = new Set(), geometries = new Set()
    for (const root of oldRoots) root.traverse(o => {
      if (o.geometry) geometries.add(o.geometry)
      if (o.material) for (const m of [].concat(o.material)) materials.add(m)
    })
    geometries.forEach(g => g.dispose())
    materials.delete(this.mats.gold) // 王冠与宫殿共用金色材质
    materials.forEach(m => m.dispose())
  }

  buildPlayer() {
    // 下载尚未完成时，两种形态共用一个独立的简化角色。
    const source = this.heroRoot || createAnimeGirl().group
    this.diver = createDiver(source, { height: PLAYER_H })
    this.player = this.diver.root
    this.player.position.set(this.pos.x, this.pos.y - P_Y_OFF, this.pos.z)
    this.player.rotation.y = this.yaw + Math.PI   // 模型正面是 -Z，见 update() 里的说明
    this.player.visible = false      // 出生在岛上时还是人形，见 bodyHuman
    this.scene.add(this.player)

    // 站在岛上时用「人形」：克隆主角，脚底精确贴住岛顶
    if (source) {
      const human = skeletonClone(source)
      human.visible = true
      human.position.set(0, 0, 0)
      human.rotation.set(0, 0, 0)
      human.updateMatrixWorld(true)
      const bounds = new THREE.Box3().setFromObject(human, true)
      const hs = PLAYER_H / Math.max(0.001, bounds.max.y - bounds.min.y)
      human.scale.multiplyScalar(hs)

      /* 关键：不要用 measureHero 的 footY 直接下移。
         那个值来自几何包围盒，遇到蒙皮网格或带父级偏移的模型会偏掉，
         偏多少就正好埋进沙里多少（之前脚陷进去半个身高就是这么来的）。
         这里把模型挂好后，按「真实顶点」重新量一次世界包围盒（precise），
         再把最低点压回 y=0 —— 无论模型原点在哪，脚底都一定落在地面上。 */
      const wrap = new THREE.Group()
      wrap.add(human)
      wrap.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(human, true)
      if (Number.isFinite(box.min.y) && Number.isFinite(box.max.y)) {
        human.position.y -= box.min.y
        // 顺手记下实际身高，镜头取景要用
        this.humanHeight = box.max.y - box.min.y
      }
      wrap.position.set(this.pos.x, sandHeight(this.pos) + 0.005, this.pos.z)
      wrap.rotation.y = this.yaw
      this.scene.add(wrap)
      this.human = wrap
      this.bindHumanAnim()
    }
  }

  /**
   * 王国里的人和捕鱼世界是同一个主角模型（克隆出来的），
   * 走路动作直接借那边的跑步 clip 播在这儿，人物不再「滑步」。
   * clip 挂在 window.__hero 上（boat 载入模型后写入）；模型还没载入时
   * 这里拿不到，下一帧会再试一次，不影响玩法。
   */
  bindHumanAnim() {
    if (this.humanAction || !this.human || !this.heroRoot) return false
    const heroAnim = this.heroAnim || (typeof window !== 'undefined' ? window.__hero : null)
    const clip = heroAnim?.clip
    if (!clip) return false
    const body = this.human.children[0]
    if (!body) return false

    const mixer = new THREE.AnimationMixer(body)
    const act = mixer.clipAction(clip)
    act.setLoop(THREE.LoopRepeat, Infinity)
    act.clampWhenFinished = false
    act.enabled = true
    act.setEffectiveWeight(0)      // 站着的时候不参与，见 updateHumanAnim
    act.play()
    act.time = 0

    this.humanMixer = mixer
    this.humanAction = act
    this.humanBaseY = body.position.y             // 已经对齐过脚底
    // 跑步循环会把髋部整体抬起，按模型缩放换算成世界高度
    this.humanRunLift = Math.max(0, heroAnim.runLift || 0) * body.scale.y
    this.walkRate = 0
    this.walking = false
    this.running = false
    return true
  }

  /**
   * 岛上走路动画：按移动状态推进跑步 clip。
   *
   * 关键在于「权重」而不是「暂停」：站住时把 action 权重降到 0，
   * 骨骼会自动回到绑定姿势（mixer 保存的原始值），比冻在循环某一帧
   * 自然得多 —— 跑步循环的某一帧经常是腾空/半抬腿，冻住会让人悬在沙面上。
   */
  updateHumanAnim(dt) {
    const act = this.humanAction
    const mixer = this.humanMixer
    if (!act || !mixer) return

    const moving = !!this.walking
    const target = moving ? 1 : 0
    this.walkRate = this.walkRate || 0
    // 起步 / 停步各有约 0.15s 的淡入淡出
    this.walkRate += (target - this.walkRate) * Math.min(1, dt * 9)
    if (this.walkRate < 0.002) this.walkRate = 0
    if (this.walkRate > 0.998) this.walkRate = 1

    // 步频：走路 0.95、Shift 冲刺 1.5
    act.timeScale = this.running ? 1.5 : 0.95
    act.setEffectiveWeight(this.walkRate)
    mixer.update(dt)

    // 压回跑步动画自带的抬升，脚才不会飘在半空；权重为 0 时完全回到原地
    const body = this.human?.children?.[0]
    if (body) {
      body.position.y = this.humanBaseY - (this.humanRunLift || 0) * this.walkRate
    }
  }

  buildFish() {
    // 鱼头朝 +Z，鳍、眼和身体合并，整群共享一份几何体。
    const parts = []
    function addPart(geo, tint) {
      const p = geo.attributes.position
      const rgb = new THREE.Float32BufferAttribute(new Float32Array(p.count * 3), 3)
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i)
        const shade = THREE.MathUtils.smoothstep(y, -0.14, 0.15)
        const color = tint || [0.96 - 0.66 * shade, 1 - 0.39 * shade, 1 - 0.12 * shade]
        rgb.setXYZ(i, ...color)
      }
      geo.setAttribute('color', rgb)
      parts.push(geo)
    }
    const body = new THREE.SphereGeometry(1, 12, 8).scale(0.115, 0.175, 0.43)
    const p = body.attributes.position
    for (let i = 0; i < p.count; i++) {
      const taper = 1 + 0.78 * p.getZ(i)
      p.setXY(i, p.getX(i) * taper, p.getY(i) * taper)
    }
    body.computeVertexNormals()
    addPart(body)
    const fin = [1, 0.64, 0.24]
    addPart(new THREE.SphereGeometry(1, 6, 4).scale(0.018, 0.073, 0.16).rotateX(0.28).translate(0, 0.166, -0.065), fin)
    for (const side of [-1, 1]) {
      addPart(new THREE.SphereGeometry(1, 6, 4).scale(0.021, 0.047, 0.144).rotateX(side * 0.64).translate(0, side * 0.071, -0.475), fin)
      addPart(new THREE.SphereGeometry(0.032, 6, 4).translate(side * 0.1, 0.04, 0.254), [0.006, 0.014, 0.025])
    }
    const geo = mergeGeometries(parts)
    const mat = patchKingdomMaterial(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.33, metalness: 0.14, emissive: 0x082d42, emissiveIntensity: 0.16 }),
      'fish'
    )
    const N = 230
    const mesh = new THREE.InstancedMesh(geo, mat, N)
    mesh.frustumCulled = false
    this.schoolA = new THREE.Group()
    this.schoolA.add(mesh)
    this.scene.add(this.schoolA)
    this.fishMesh = mesh
    this.fishData = []
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    const palette = [0x91eaff, 0xffad87, 0xffdf85, 0x81eddc, 0xb1bcff].map(c => new THREE.Color(c))
    const dummy = this.fishPose = new THREE.Object3D()
    for (let i = 0; i < N; i++) {
      mesh.setColorAt(i, palette[i % palette.length])
      const a = rand(0, Math.PI * 2)
      const r = rand(12, 120)
      // 鱼贴着海床游：高度跟着地形走，台地附近鱼群自然抬高
      const fx = Math.cos(a) * r
      const fz = Math.sin(a) * r
      this.fishData.push({ a, r, y: bedHeight(fx, fz) + rand(4, 20), sp: rand(0.15, 0.4), ph: rand(0, 6) })
      dummy.position.set(Math.cos(a) * r, -30, Math.sin(a) * r)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    }
    mesh.instanceMatrix.needsUpdate = true
    this.schoolCenter = new THREE.Vector3(KINGDOM.city.x, 0, KINGDOM.city.z)
  }

  // ============================================================
  //  玩法接口（由引擎调用）
  // ============================================================
  onKey(k, down) {
    if (down) this.keys.add(k)
    else this.keys.delete(k)

    if (!down) return
    // Tab：站在岛上时潜下去（拿到技能之后才有效）
    if (k === 'tab') {
      this.dive()
      return
    }
    if (k === ' ') {
      if (this.nearCage && this.hasKey && this.phase === 'key') this.startRescue()
      else if (this.phase === 'collect') {
        this.tryPickup()
        this.pickupDelay = 0.24
      }
    }
  }

  /** 左键：推进对白 / 收下技能卡 / 跳过「敬请期待」字幕 */
  advance() {
    if (this.phase === 'intro' || this.phase === 'quest' || this.phase === 'rescueDialogue') {
      if (!this.dialogue.active) return
      // 收下礼物那一下的连点不要顺手把公主的第三句也跳过去
      if (this.pearlLock > 0) return
      this.dialogue.index++
      if (this.dialogue.index >= this.dialogue.lines.length) {
        this.endDialogue()
      } else {
        this.hooks.onDialogue?.({ ...this.dialogue })
      }
      return
    }
    if (this.phase === 'outro') {
      if (this.outroT > 0.35) this.outroT = OUTRO_TIME
      return
    }
    if (this.cardVisible) {
      this.cardVisible = false
      this.hooks.onSkillCard?.(false)
      this.phase = 'ready'
      this.hooks.onHint?.('WASD 走动 · Shift 加速 · Tab 潜入海底')
    }
  }

  startDialogue(lines, kind) {
    this.dialogue = { active: true, lines: lines.slice(), index: 0, kind }
    this.hooks.onDialogue?.({ ...this.dialogue })
  }

  endDialogue() {
    this.dialogue.active = false
    this.hooks.onDialogue?.({ active: false, lines: [], index: 0, kind: this.dialogue.kind })
    if (this.dialogue.kind === 'intro') {
      this.phase = 'card'
      // 说完 → 屏幕中央亮起技能卡
      this.cardDelay = 0.32
    } else if (this.dialogue.kind === 'quest') {
      this.phase = 'collect'
      this.hooks.onHint?.('WASD 游动 · Q 上浮 · E 下沉 · 按住空格连续拾取')
    } else if (this.dialogue.kind === 'rescue') {
      // 公主说完「这是送你的神秘礼物」→ 超级万年珍珠出现在屏幕正中央，等玩家点击屏幕收下
      this.phase = 'gift'
      this.outroT = 0
      this.hooks.onHint?.('')
      return
    } else if (this.dialogue.kind === 'pearl') {
      // 第三句说完 → 显示「游戏还在探索中……，请敬请期待。」字幕，再出现两个选择
      this.phase = 'outro'
      this.outroT = 0
      this.hooks.onHint?.('')
    }
  }

  /** 玩家点击屏幕收下超级万年珍珠：只发一次奖励，随后公主补一句珍珠的来历 */
  acceptGift() {
    if (this.phase !== 'gift' || this.rewardClaimed) return
    this.rewardClaimed = true
    this.hooks.onReward?.({ id: 'super-ten-thousand-year-pearl', name: '超级万年珍珠' })
    this.phase = 'rescueDialogue'
    this.pearlLock = 0.45
    this.startDialogue([PEARL_LINE], 'pearl')
  }

  /** 选择「游戏结束」：弹出顺利通关卡片（界面层播放庆祝彩带） */
  finishGame() {
    if (this.phase !== 'choice') return
    this.phase = 'victory'
    this.hooks.onRescueDone?.()
  }

  /** 入水：人形换成美人鱼，开始水下活动 */
  dive() {
    if (this.phase !== 'ready') return
    this.phase = 'dive'
    // 转至面向王城的外海起跳点，避免原地穿过岛体。
    const isl = KINGDOM.island
    this.pos.set(isl.x, .15, isl.z-isl.r-2)
    this.camYaw=0; this.camPitch=.12; this.yaw=Math.PI
    this.transformT = 0.001
    this.hooks.onHint?.('')
    this.hooks.onDive?.()
  }

  tryPickup() {
    if (this.nearestIdx < 0) {
      this.hooks.onHint?.('靠近珠宝后按空格拾取')
      return
    }
    const it = this.pickups[this.nearestIdx]
    if (!it || it.collected) return
    it.collected = true
    // 缩到 0 隐藏
    const dummy = new THREE.Object3D()
    dummy.position.set(it.x, it.y, it.z)
    dummy.scale.setScalar(0.0001)
    dummy.updateMatrix()
    it.mesh.setMatrixAt(it.index, dummy.matrix)
    it.mesh.instanceMatrix.needsUpdate = true
    this.nearestIdx = -1

    this.fragments = Math.min(KEY.target, this.fragments + it.value)
    this.hooks.onPickup?.({ name: it.name, value: it.value, total: this.fragments, color: it.color })
    this.hooks.onFragments?.(this.fragments, KEY.target)

    if (this.fragments >= KEY.target && !this.hasKey) {
      this.hasKey = true
      this.phase = 'key'
      this.guide.visible = true
      this.beam.visible = true
      this.hooks.onKeyReady?.()
    }
  }

  /** 把公主放到世界坐标（她挂在带 0.6 缩放的寝殿组里，需要换算回局部） */
  setPrincessWorld(x, y, z) {
    if (!this.princess) return
    const s = this.cage?.scale.x || 1
    const ox = this.cage?.position.x || 0
    const oy = this.cage?.position.y || 0
    const oz = this.cage?.position.z || 0
    this.princess.root.position.set((x - ox) / s, (y - oy) / s, (z - oz) / s)
  }

  isRescueCinematic() {
    return this.phase === 'rescue' || this.phase === 'rescueDialogue' || this.phase === 'gift' ||
      this.phase === 'outro' || this.phase === 'choice' || this.phase === 'victory'
  }

  /** 在宫殿正门前用钥匙开门：外层大门旋开，公主游出来停在玩家面前 */
  startRescue() {
    if (this.rescueT >= 0 || this.phase !== 'key') return
    const gate = this.gateWorld || new THREE.Vector3(KINGDOM.palace.x, this.pos.y, KINGDOM.palace.z + 8)
    // 人太贴近门洞时先往回带一点，给开门和公主出场留出空间
    if (this.pos.z < gate.z + 4.6) this.pos.z = gate.z + 6.6
    this.pos.x = clamp(this.pos.x, gate.x - 4.2, gate.x + 4.2)
    this.pos.z = Math.min(this.pos.z, gate.z + 8.2)
    this.vel.set(0, 0, 0)
    this.keys.clear()
    this.yaw = Math.PI
    // 落点放在玩家前方偏一侧：在玩家面前，又不会被玩家自己的身体挡住视线。
    // 都贴着宫殿台基顶面（与宫门同一水平），让公主在地面上滑行而不是悬在半空。
    const side = this.pos.x >= gate.x ? 1 : -1
    const floorY = this.gateFloorY ?? (gate.y - 1.5)
    const spotZ = clamp(this.pos.z - 3.1, gate.z + 2.2, gate.z + 3.2)
    const spotX = clamp(gate.x - side * 1.35, gate.x - 2.6, gate.x + 2.6)
    const groundY = floorY + GROUND_EPS
    this.rescueSpot = new THREE.Vector3(spotX, groundY, spotZ)
    this.rescueGate = new THREE.Vector3(gate.x, groundY, gate.z + 1.15)
    this.rescueFrom = this.princess
      ? this.princess.root.getWorldPosition(new THREE.Vector3())
      : new THREE.Vector3(KINGDOM.palace.x, spotY, KINGDOM.palace.z)
    this.rescueT = 0
    this.phase = 'rescue'
    this.guide.visible = this.beam.visible = false
    this.hooks.onHint?.('')
    this.hooks.onRescueStart?.()
  }

  // ============================================================
  //  联机：好友化身
  // ============================================================
  /** 本端当前显示中的化身位置 / 朝向，交给联机层发给好友 */
  netPose() {
    const useHuman = this.human && this.human.visible && (this.phase === 'intro' || this.phase === 'card' || this.phase === 'ready')
    if (useHuman) {
      return { x: this.human.position.x, y: this.human.position.y, z: this.human.position.z, ry: this.human.rotation.y, mode: 0 }
    }
    const p = this.player
    if (!p) return null
    return { x: p.position.x, y: p.position.y, z: p.position.z, ry: p.rotation.y, mode: 1 }
  }

  /** 联机：两位玩家同时进入王国时左右错开出生点，避免模型完全重叠 */
  offsetSpawn(dx = 0, dz = 0) {
    if (!dx && !dz) return
    this.pos.x += dx
    this.pos.z += dz
    const y = sandHeight(this.pos)
    if (this.human) {
      this.human.position.x += dx
      this.human.position.z += dz
      this.human.position.y = y + 0.005
    }
    if (this.player) {
      this.player.position.x = this.pos.x
      this.player.position.z = this.pos.z
      this.player.position.y = this.pos.y - P_Y_OFF
    }
    this.camera.position.x += dx
    this.camera.position.z += dz
  }

  setRemotePresence(on) {
    this.remoteShow = !!on
    if (!this.remoteShow) {
      if (this.remoteAvatar) this.remoteAvatar.root.visible = false
      this.remoteCur = null
    }
  }

  setRemotePose(p) {
    if (!p) return
    this.remoteTarget = { x: +p.x || 0, y: +p.y || 0, z: +p.z || 0, ry: +p.ry || 0, mode: p.mode | 0 }
    this.remoteShow = true
  }

  ensureRemoteAvatar() {
    if (this.remoteAvatar) return this.remoteAvatar
    const source = this.heroRoot || createAnimeGirl().group
    const root = new THREE.Group()
    root.visible = false
    // 水下形态：人鱼（潜水员）
    const diver = createDiver(source, { height: PLAYER_H })
    diver.root.visible = false
    // 水上 / 岛上形态：人形
    const human = skeletonClone(source)
    human.position.set(0, 0, 0)
    human.rotation.set(0, 0, 0)
    human.updateMatrixWorld(true)
    const bounds = new THREE.Box3().setFromObject(human, true)
    const hs = PLAYER_H / Math.max(0.001, bounds.max.y - bounds.min.y)
    human.scale.multiplyScalar(hs)
    const hwrap = new THREE.Group()
    hwrap.add(human)
    hwrap.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(human, true)
    if (Number.isFinite(box.min.y) && Number.isFinite(box.max.y)) human.position.y -= box.min.y
    hwrap.visible = false
    root.add(diver.root, hwrap)
    this.scene.add(root)
    this.remoteAvatar = { root, diver, human: hwrap, mode: -1 }
    this.remoteCur = null
    return this.remoteAvatar
  }

  updateRemoteAvatar(dt) {
    if (this.remoteShow && !this.remoteAvatar) this.ensureRemoteAvatar()
    const av = this.remoteAvatar
    const tg = this.remoteTarget
    if (!av) return
    const show = this.remoteShow && !!tg
    av.root.visible = show
    if (!show) return
    if (!this.remoteCur) this.remoteCur = { x: tg.x, y: tg.y, z: tg.z, ry: tg.ry }
    const c = this.remoteCur
    const k = 1 - Math.exp(-dt * 9)
    c.x += (tg.x - c.x) * k
    c.y += (tg.y - c.y) * k
    c.z += (tg.z - c.z) * k
    let dy = tg.ry - c.ry
    while (dy > Math.PI) dy -= Math.PI * 2
    while (dy < -Math.PI) dy += Math.PI * 2
    c.ry += dy * (1 - Math.exp(-dt * 10))
    const mode = tg.mode === 0 ? 0 : 1
    if (mode !== av.mode) {
      av.mode = mode
      av.diver.root.visible = mode === 1
      av.human.visible = mode === 0
    }
    if (mode === 1) {
      av.diver.root.position.set(c.x, c.y, c.z)
      av.diver.root.rotation.y = c.ry
      av.diver.update(dt, this.t || 0, { moving: true, speed: 5, turn: 0 })
    } else {
      av.human.position.set(c.x, c.y, c.z)
      av.human.rotation.y = c.ry
    }
  }

  // ============================================================
  //  每帧更新
  // ============================================================
  update(dt, t) {
    this.t = t
    this.solids.refresh(this)
    this.updatePlayer(dt, t)
    this.updateRemoteAvatar(dt)
    this.updateCamera(dt)
    this.nightCycle = (this.nightCycle + dt / 150) % 1
    this.updateCameraFog(dt)
    this.updateJewels(dt, t)
    this.updateAmbient(dt, t)
    this.updateStory(dt)
    // 阶段变化通知界面（对白框 / 技能卡 / HUD 的显隐都靠它）
    if (this.phase !== this._lastPhase) {
      this._lastPhase = this.phase
      this.hooks.onPhase?.(this.phase)
    }
  }

  /** 水上 / 水下的雾与背景切换（按镜头高度平滑过渡） */
  updateCameraFog(dt) {
    const under = clamp((2.0 - this.camera.position.y) / 2.0, 0, 1)
    this.underK = under
    const depth = THREE.MathUtils.smoothstep(-this.camera.position.y, 0, 36)
    const [sky, lagoon, abyss] = this.fogPalette
    const fogCol = this.scene.fog.color.copy(sky).lerp(lagoon, under).lerp(abyss, depth)
    this.scene.fog.density = 0.003 + under * 0.0032 + depth * 0.0026
    const { hemi, sun, warm } = this.waterLights
    const nightTarget = 0.5 + 0.5 * Math.cos(this.nightCycle * Math.PI * 2)
    this.nightBlend += (nightTarget - this.nightBlend) * Math.min(1, dt * 0.7)
    const night = this.nightBlend
    hemi.intensity = (1.15 + under * 0.13 - depth * 0.12) * (1 - night * 0.55)
    sun.intensity = (2 - under * 0.21 - depth * 0.45) * (1 - night * 0.88)
    warm.intensity = (1.1 - under * 0.34 - depth * 0.32) * (1 - night * 0.24)
    if (this.sky?.material?.uniforms?.uNight) this.sky.material.uniforms.uNight.value = night
    if (this.nightStarsMat) this.nightStarsMat.opacity = night * 0.9
    if (this.nightSkyStars) this.nightSkyStars.visible = this.camera.position.y > -1.5 && night > 0.03
    this.scene.background.copy(fogCol).lerp(this.nightTint, night * (1 - under * 0.75))
    this.sea.visible = true
    // 光柱 / 气泡只在水下有意义
    this.rays.visible = under > 0.35
    this.bubbles.visible = under > 0.2
  }

  /** 岛上行走：和捕鱼世界一样 WASD 四向 + Shift 加速，范围限制在沙滩内 */
  moveOnIsland(dt) {
    const k = this.keys
    const fwd = new THREE.Vector3(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw))
    const right = new THREE.Vector3(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw))
    const move = new THREE.Vector3()
    if (k.has('w')) move.add(fwd)
    if (k.has('s')) move.sub(fwd)
    if (k.has('d')) move.add(right)
    if (k.has('a')) move.sub(right)
    if (move.lengthSq() < 1e-4) {
      this.walking = false
      this.running = false
      return
    }

    move.normalize()
    const sprint = k.has('shift')
    const spd = sprint ? 6.4 : 3.4
    const px = this.pos.x
    const pz = this.pos.z
    this.solids.move(this.pos, move.clone().multiplyScalar(spd), dt, true)

    // 别走进海里：卡在沙滩半径内
    const isl = KINGDOM.island
    const dx = this.pos.x - isl.x
    const dz = this.pos.z - isl.z
    const r = Math.hypot(dx, dz)
    const maxR = isl.r - 2.0
    if (r > maxR) {
      this.pos.x = isl.x + (dx / r) * maxR
      this.pos.z = isl.z + (dz / r) * maxR
    }

    // 顶着沙滩边界还按着 W 时人被卡住，这时不该原地踏步
    const actual = Math.hypot(this.pos.x - px, this.pos.z - pz)
    const wanted = spd * dt
    this.walking = actual > wanted * 0.35
    this.running = sprint && this.walking
    // 面朝移动方向。主角模型的脸朝局部 +Z（和捕鱼世界 updateWalk 里
    // rotation.y = atan2(mx, mz) 一致），所以这里不加 π——
    // 加了会变成「背对前方倒着走」，正是之前那个方向反了的问题。
    this.yaw = Math.atan2(move.x, move.z)
  }

  updatePlayer(dt, t) {
    const P = this.player
    if (!P) return

    // 出生在岛上：等对白；进入 ready 后可以像捕鱼世界那样走动
    if (this.phase === 'intro' || this.phase === 'card' || this.phase === 'ready') {
      if (this.phase === 'ready') {
        this.moveOnIsland(dt)
      } else {
        this.walking = false
        this.running = false
      }
      this.pos.y = sandHeight(this.pos)
      if (!this.humanAction) this.bindHumanAnim()
      this.updateHumanAnim(dt)
      if (this.human) {
        this.human.position.set(this.pos.x, sandHeight(this.pos) + 0.005, this.pos.z)
        this.human.rotation.y = this.yaw
        this.human.visible = true
      }
      P.visible = false
      // 站在岛上：WASD 走动，Tab 潜下去（Tab 在 onKey 里处理）
      return
    }

    // 两种形态共用脚底轨迹；过渡结束后 pos.y 表示潜水员身体中心。
    if (this.transformT > 0 && this.transformT < 1) {
      this.transformT = Math.min(1, this.transformT + dt / 1.1)
      const k = this.transformT
      const sink = smoothstep(.16, 1, k)
      const lift = .42 * Math.sin(Math.PI*k) * (1-sink)
      this.pos.z = KINGDOM.island.z-KINGDOM.island.r-2-8*smoothstep(0,1,k)
      const feet = THREE.MathUtils.lerp(.15, -3.2-P_Y_OFF, sink)+lift
      this.human.visible = k < .33
      this.human.position.set(this.pos.x,feet,this.pos.z)
      P.visible = !this.human.visible
      P.rotation.y = this.yaw + Math.PI
      this.pos.y = feet + P_Y_OFF * smoothstep(0, 0.4, k)
      P.position.set(this.pos.x, feet, this.pos.z)
      this.diver.update(dt, t, { moving: false })
      return
    }

    // ---- 正常游动：WASD 走水平四向，Q/E 单独一根升降轴 ----
    // 救出公主的演出与结局选择期间锁住操作：人留在原地，镜头和朝向自动对准公主
    const frozen = this.isRescueCinematic()
    const k = frozen ? EMPTY_KEYS : this.keys
    // 水平方向只看镜头朝向，不含俯仰 —— 否则按 W 会跟着视角上下飘，
    // 和 Q/E 的升降抢控制权
    const fwd = new THREE.Vector3(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw))
    const right = new THREE.Vector3(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw))
    const move = new THREE.Vector3()
    if (k.has('w')) move.add(fwd)
    if (k.has('s')) move.sub(fwd)
    if (k.has('d')) move.add(right)
    if (k.has('a')) move.sub(right)

    // Q 上浮、E 下沉。垂直分量不参与水平归一化，
    // 不然按住 W 的同时上浮，速度会被水平方向摊薄
    let vy = 0
    if (k.has('q')) vy += 1
    if (k.has('e')) vy -= 1

    const moving = move.lengthSq() > 0.0001 || vy !== 0
    const speed = k.has('shift') ? 15 : 8.5
    if (moving) {
      if (move.lengthSq() > 0.0001) move.normalize()
      move.y = vy * 0.88
      this.vel.lerp(move.multiplyScalar(speed), 1 - Math.exp(-4.5 * dt))
      // 朝向：平滑转到移动方向（只看水平分量，垂直不影响朝向）
      const targetYaw = Math.atan2(this.vel.x, this.vel.z)
      if (Math.hypot(this.vel.x, this.vel.z) > 0.4) {
        const delta = Math.atan2(Math.sin(targetYaw - this.yaw), Math.cos(targetYaw - this.yaw))
        this.yaw = this.yaw + delta * Math.min(1, dt * 3.4)
        // 记下这一帧转了多少，给身体做一点惯性侧倒
        this.turn = this.turn * 0.82 + (delta / Math.max(dt, 0.001)) * 0.18
      } else {
        this.turn = (this.turn || 0) * 0.9
      }
    } else {
      this.vel.multiplyScalar(Math.max(0, 1 - dt * 2.4))
    }

    if (frozen && this.rescueSpot) {
      const fx = this.rescueSpot.x - this.pos.x
      const fz = this.rescueSpot.z - this.pos.z
      if (Math.hypot(fx, fz) > 0.3) {
        const want = Math.atan2(fx, fz)
        const dyaw = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw))
        this.yaw += dyaw * Math.min(1, dt * 4.5)
      }
      this.turn *= 0.9
    }

    this.solids.move(this.pos, this.vel, dt)

    // 边界：不出城太远、不穿海底、不飞出水面
    const dx = this.pos.x - KINGDOM.city.x
    const dz = this.pos.z - KINGDOM.city.z
    const r = Math.hypot(dx, dz)
    const maxR = 300
    if (r > maxR) {
      this.pos.x = KINGDOM.city.x + (dx / r) * maxR
      this.pos.z = KINGDOM.city.z + (dz / r) * maxR
    }
    const floor = bedHeight(this.pos.x, this.pos.z) + 1.1
    if (this.pos.y < floor) { this.pos.y = floor; this.vel.y = Math.max(0, this.vel.y) }
    if (this.pos.y > 1.4) { this.pos.y = 1.4; this.vel.y = Math.min(0, this.vel.y) }

    P.position.set(this.pos.x, this.pos.y - P_Y_OFF, this.pos.z)
    // 潜水员模型的正面是局部 -Z，而 yaw 用的是「+Z 对齐速度」的约定。
    // 不补这个 π，人就会背朝前游 —— 第三人称看过去正好像是仰躺着。
    P.rotation.y = this.yaw + Math.PI
    this.diver.update(dt, t, { moving, speed: this.vel.length(), turn: this.turn || 0 })

    // 宫殿正门外层大门的交互判定
    const gw = this.gateWorld || this.cageWorld || { x: KINGDOM.palace.x, y: this.pos.y, z: KINGDOM.palace.z + 8 }
    const d = Math.hypot(this.pos.x - gw.x, this.pos.z - gw.z)
    const dy = this.pos.y - (gw.y ?? this.pos.y)
    const seekingDoor = this.hasKey && this.phase === 'key'
    this.nearCage = seekingDoor && d < 8.2 && Math.abs(dy) <= 5.5
    const hint = !seekingDoor ? '' : this.nearCage ? '按空格键用钥匙打开宫殿大门'
      : d < 16 && dy > 5.5 ? '宫殿大门在下方，按 E 下潜'
      : d < 16 && dy < -5.5 ? '宫殿大门在上方，按 Q 上浮'
      : '沿指引游到宫殿正门前，按空格用钥匙开门'
    if (hint && hint !== this._cageHint) this.hooks.onHint?.(hint)
    this._cageHint = hint
  }

  updateCamera(dt) {
    const cam = this.camera
    // 调试用：给了固定机位就照它来（截图/录屏验收方便，正常游戏不会设置）
    if (this.debugCam) {
      cam.position.set(...this.debugCam.pos)
      cam.lookAt(...this.debugCam.look)
      return
    }
    // 救出公主后的演出与选择阶段：镜头缓缓绕到玩家身后，正对公主
    if (this.isRescueCinematic() && this.rescueSpot && this.player?.visible) {
      const dx = this.rescueSpot.x - this.pos.x
      const dz = this.rescueSpot.z - this.pos.z
      if (Math.hypot(dx, dz) > 0.4) {
        // 略微过肩取景：让公主落在玩家身前一侧，而不是被玩家自己挡在画面正中
        const lateral = clamp(dx * 0.23, -0.34, 0.34)
        const want = Math.atan2(-dx, -dz) + lateral
        const diff = Math.atan2(Math.sin(want - this.camYaw), Math.cos(want - this.camYaw))
        this.camYaw += diff * Math.min(1, dt * 2.4)
      }
    }
    const above = this.transformT === 0
    const target = (this.player.visible ? this.player : this.human).position.clone()
    target.y += P_Y_OFF
    const dist = this.camDist + (above ? .6 : 0)
    const pitch = this.camPitch

    const back = new THREE.Vector3(
      Math.sin(this.camYaw) * Math.cos(pitch),
      Math.sin(pitch),
      Math.cos(this.camYaw) * Math.cos(pitch)
    )
    // 相机与身体同帧升降；接近水面时不让海面隔在镜头与角色中间。
    const underWater = !above && target.y < 0
    const dir = back.clone()
    const aim = (d) => {
      d.multiplyScalar(dist)
      d.y = Math.max(bedHeight(target.x+d.x,target.z+d.z)+.42-target.y,d.y+(above?.84:.18))
      if (underWater) d.y = Math.min(d.y,Math.max(0,-target.y-.45))
      else d.y = Math.max(d.y, .28-target.y)
      const reach=d.length();d.normalize()
      return Math.min(reach,this.solids.distance(target,d,reach+.24)-.24)
    }
    let reach = aim(dir)
    if (reach < 2.45) {
      // 贴墙时向侧面或斜上方找能看到全身的机位。
      for(const angle of [.64,-.64,1.35,-1.35,2.1,-2.1,Math.PI]){
        const option=back.clone().applyAxisAngle(new THREE.Vector3(0,1,0),angle)
        const free=aim(option)
        if(free>reach){reach=free;dir.copy(option)}
        if(reach>3.1)break
      }
    }
    this.arm = Math.min(reach,(this.arm??reach)+dt*12)
    cam.position.copy(target).addScaledVector(dir,Math.max(.22,this.arm))
    cam.lookAt(target)
    // 视野随水下深度略微收紧
    const under = this.underK || 0
    const fov = 58 - under * 4
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix() }
  }

  updateJewels(dt, t) {
    // 找最近的可拾取珠宝（只在收集阶段）
    if (this.phase !== 'collect') {
      this.pickupDelay = 0
      if (this.nearestIdx >= 0) this.nearestIdx = -1
      return
    }
    let best = -1
    let bestD = KEY.pickupRadius * KEY.pickupRadius
    for (let i = 0; i < this.pickups.length; i++) {
      const it = this.pickups[i]
      if (it.collected) continue
      const dx = it.x - this.pos.x
      const dy = it.y - this.pos.y
      const dz = it.z - this.pos.z
      const d2 = dx * dx + dy * dy + dz * dz
      if (d2 < bestD) { bestD = d2; best = i }
    }
    this.pickupDelay = Math.max(0, (this.pickupDelay || 0) - dt)
    if (best !== this.nearestIdx) {
      // 上一个恢复原大小
      if (this.nearestIdx >= 0 && this.pickups[this.nearestIdx]) this.scaleJewel(this.nearestIdx, 1)
      this.nearestIdx = best
      if (best >= 0) this.scaleJewel(best, 1.45)
    } else if (best >= 0) {
      // 轻微上下浮动，提示「可以捡」
      this.scaleJewel(best, 1.45 + Math.sin(t * 6) * 0.12, Math.sin(t * 3) * 0.12)
    }
    if (best >= 0 && this.keys.has(' ') && !this.pickupDelay) {
      this.tryPickup()
      this.pickupDelay = 0.24
    }
  }

  scaleJewel(idx, k, bob = 0) {
    const it = this.pickups[idx]
    if (!it || it.collected) return
    const dummy = new THREE.Object3D()
    dummy.position.set(it.x, it.y + bob, it.z)
    dummy.rotation.set(0, it.rotY + this.t * 0.6, 0)
    dummy.scale.setScalar(it.sc * k)
    dummy.updateMatrix()
    it.mesh.setMatrixAt(it.index, dummy.matrix)
    it.mesh.instanceMatrix.needsUpdate = true
  }

  updateAmbient(dt, t) {
    const shadow = this.footShadow
    shadow.visible = this.human.visible && !this.transformT
    if (shadow.visible) {
      const { x, z, r } = KINGDOM.island
      const dx = this.pos.x - x, dz = this.pos.z - z
      const h = Math.sqrt(Math.max(0, r * r - dx * dx - dz * dz))
      shadow.position.set(dx, sandHeight(this.pos) + 0.003, dz)
      shadow.quaternion.setFromUnitVectors(this.shadowAxis,
        this.shadowNormal.set(dx * SAND_SCALE, h, dz * SAND_SCALE).normalize())
    }
    // 椰子树随风轻摆（与家岛共用 getPalmMaterial 的风摆 uniform）
    getPalmMaterial().userData.uTime.value = t
    // 岛沙滩上的小螃蟹：走动、摆腿、开合钳子
    this.crabs?.userData.update?.(dt, t)
    updateKingdomShaders(t)
    this.sky.visible = this.camera.position.y > -1.5
    this.sea.material.uniforms.uTime.value = t
    this.sea.material.uniforms.uFog.value.copy(this.scene.fog.color)
    this.sea.material.uniforms.uFogDensity.value = this.scene.fog.density
    this.seabed.material.uniforms.uTime.value = t
    this.seabed.material.uniforms.uCam.value.copy(this.camera.position)
    this.raysMat.uniforms.uTime.value = t
    this.seabed.material.uniforms.uFogDensity.value = this.scene.fog.density
    this.seabed.material.uniforms.uFogColor.value.copy(this.scene.fog.color)
    if (this.bubblesMat) this.bubblesMat.uniforms.uTime.value = t
    this.sky.position.copy(this.camera.position)

    // 宫殿顶上的明珠：缓慢一起一伏，远远就能认出来
    if (this.crownOrb) {
      const s1 = 1 + Math.sin(t * 1.1) * 0.06
      this.crownOrb.scale.setScalar(s1)
    }

    // 广场的两道光环：缓慢呼吸，像城在“活着”
    if (this.plazaRings) {
      for (let i = 0; i < this.plazaRings.length; i++) {
        const r = this.plazaRings[i]
        const k = 1 + Math.sin(t * 0.6 + i * 1.7) * 0.012
        r.scale.set(k, k, 1)
        if (r.material.emissiveIntensity !== undefined) {
          r.material.emissiveIntensity = 2.2 + Math.sin(t * 0.9 + i) * 0.7
        }
      }
    }

    // 鱼群绕城巡游
    if (this.fishMesh) {
      const dummy = this.fishPose
      for (let i = 0; i < this.fishData.length; i++) {
        const f = this.fishData[i]
        f.a += f.sp * dt * 0.35
        const x = this.schoolCenter.x + Math.cos(f.a) * f.r
        const z = this.schoolCenter.z + Math.sin(f.a) * f.r
        const beat = t * 0.7 + f.ph
        const floorY = bedHeight(x, z) + 1.5
        dummy.position.set(x, Math.max(floorY, f.y + Math.sin(beat) * 1.2), z)
        const gap = dummy.position.distanceTo(this.pos)
        if (gap < 2.1) dummy.position.y += 2.3 * (1-smoothstep(.85,2.1,gap))
        // 圆周切线 (-sin a, 0, cos a)，按垂直速度俯仰。
        const pitch = -Math.atan2(0.84 * Math.cos(beat), f.r * f.sp * 0.35)
        dummy.rotation.set(pitch, -f.a, 0.09 * Math.sin(beat), 'YXZ')
        dummy.scale.setScalar(0.9 + Math.sin(f.ph) * 0.2)
        dummy.updateMatrix()
        this.fishMesh.setMatrixAt(i, dummy.matrix)
      }
      this.fishMesh.instanceMatrix.needsUpdate = true
    }

    // 公主：救出后一直留在玩家面前，保持尾摆与轻微浮沉，不消失
    this.updatePrincess(dt, t)

    // 指引箭头
    this.guide.visible = this.hasKey && this.phase === 'key'
    if (this.guide.visible) {
      const gw2 = this.gateWorld || this.cageWorld || { x: KINGDOM.palace.x, z: KINGDOM.palace.z + 8 }
      const dir = new THREE.Vector3(gw2.x - this.pos.x, 0, gw2.z - this.pos.z)
      const d = dir.length()
      dir.normalize()
      const ahead = this.pos.clone().addScaledVector(dir, 3.2)
      ahead.y = this.pos.y + 1.6 + Math.sin(t * 2.2) * 0.18
      this.guide.position.copy(ahead)
      this.guide.rotation.y = Math.atan2(dir.x, dir.z)
      this.guide.visible = d > 10
    }
  }

  /** 公主待机 / 救援后的演出站位（出场过程本身由 updateStory 驱动） */
  updatePrincess(dt, t) {
    const pr = this.princess
    if (!pr) return
    // 开门出场动画还没结束：交给 updateStory，避免一帧更新两次
    if (this.rescueT >= 0 && !this.missionDone) return

    const afterRescue = this.phase === 'rescueDialogue' || this.phase === 'gift' ||
      this.phase === 'outro' || this.phase === 'choice' || this.phase === 'victory'
    if (afterRescue && this.rescueSpot) {
      pr.root.visible = true
      // 尾巴贴地，只保留极小的上下呼吸，不再整体悬在半空
      const bob = Math.sin(t * 1.55) * 0.02
      this.setPrincessWorld(this.rescueSpot.x, this.rescueSpot.y + bob, this.rescueSpot.z)
      const dx = this.pos.x - this.rescueSpot.x
      const dz = this.pos.z - this.rescueSpot.z
      if (Math.hypot(dx, dz) > 0.2) {
        const want = Math.atan2(dx, dz) + Math.PI
        const diff = Math.atan2(Math.sin(want - pr.root.rotation.y), Math.cos(want - pr.root.rotation.y))
        pr.root.rotation.y += diff * Math.min(1, dt * 4.5)
      }
      pr.update(dt, t, { moving: false })
      return
    }

    if (!this.missionDone) {
      // 还在寝殿里：尾尖落在台基上，只做极小幅度的呼吸起伏（局部坐标，房间组已缩放）
      pr.update(dt, t, { moving: false })
      pr.root.position.y = this.princessHome.y + Math.sin(t * 1.1) * 0.03
      pr.root.rotation.y = Math.PI + Math.sin(t * 0.6) * 0.16
    }
  }

  updateStory(dt) {
    if (this.pearlLock > 0) this.pearlLock = Math.max(0, this.pearlLock - dt)
    if (this.phase === 'card' && !this.cardVisible) {
      this.cardDelay -= dt
      if (this.cardDelay <= 0) {
        this.cardVisible = true
        this.hooks.onSkillCard?.(true)
      }
    }
    if (this.phase === 'dive' && this.transformT >= 1) {
      if (this.hasKey) {
        if (this.missionDone) {
          this.phase = this.rewardClaimed ? 'choice' : 'rescueDialogue'
          this.beam.visible = false
          if (!this.rewardClaimed && !this.dialogue.active) {
            this.startDialogue(RESCUE_LINES, 'rescue')
          }
        } else {
          this.phase = 'key'
          this.beam.visible = true
          this.hooks.onHint?.('沿指引游到宫殿正门前，按空格用钥匙开门')
        }
        return
      }
      this.diveTimer += dt
      if (this.diveTimer > KINGDOM.diveLine) {
        this.phase = 'quest'
        this.startDialogue(
          ['人鱼王国的公主被掳走了，现在被困在海底宫殿最中间的寝殿里。',
            '希望你能帮忙救出她。',
            '拾取人鱼王国的贝壳、珍珠以及钻石等珠宝，会自动兑换为钥匙碎片。',
            '游近珠宝，按住空格就能连续拾取。凑齐碎片就能换到打开宫殿大门的钥匙。'],
          'quest'
        )
      }
    }

    // 用钥匙打开外层的宫殿大门 → 公主游出来，停在玩家面前
    if (this.rescueT >= 0 && !this.missionDone) {
      this.rescueT += dt
      const k = clamp(this.rescueT / RESCUE_TIME, 0, 1)
      // 两扇外层大门先向外旋开
      const openK = smoothstep(0, 0.46, k)
      for (const d of this.gateDoors || []) d.hinge.rotation.y = d.sx * openK * 1.5

      if (this.princess && this.rescueSpot) {
        const from = this.rescueFrom || this.rescueSpot
        const gate = this.rescueGate || this.rescueSpot
        const t1 = smoothstep(0.12, 0.60, k)
        const t2 = smoothstep(0.50, 1.0, k)
        const pos = from.clone().lerp(gate, t1).lerp(this.rescueSpot, t2)
        // 全程贴着地面滑行：起点（寝殿台基）→ 宫门地面 → 落点地面，不再中途抬起
        this.setPrincessWorld(pos.x, pos.y, pos.z)

        // 朝向：游动时朝前方，最后 15% 转向玩家
        const ka = Math.min(1, k + 0.025)
        const t1n = smoothstep(0.12, 0.60, ka)
        const t2n = smoothstep(0.50, 1.0, ka)
        const nxt = from.clone().lerp(gate, t1n).lerp(this.rescueSpot, t2n)
        let tx = nxt.x - pos.x
        let tz = nxt.z - pos.z
        if (k > 0.86 || Math.hypot(tx, tz) < 1e-3) {
          tx = this.pos.x - this.rescueSpot.x
          tz = this.pos.z - this.rescueSpot.z
        }
        const want = Math.atan2(tx, tz) + Math.PI
        const diff = Math.atan2(Math.sin(want - this.princess.root.rotation.y), Math.cos(want - this.princess.root.rotation.y))
        this.princess.root.rotation.y += diff * Math.min(1, dt * 7)
        this.princess.update(dt, this.t, { moving: k > 0.03 && k < 0.97 })
      }

      if (k >= 1 && !this.missionDone) {
        this.missionDone = true
        this.phase = 'rescueDialogue'
        this.rescueTalkDelay = TALK_DELAY
        this.setPrincessWorld(this.rescueSpot.x, this.rescueSpot.y, this.rescueSpot.z)
        this.princess.root.rotation.y =
          Math.atan2(this.pos.x - this.rescueSpot.x, this.pos.z - this.rescueSpot.z) + Math.PI
      }
    } else if (this.phase === 'rescueDialogue' && !this.dialogue.active && !this.rewardClaimed) {
      // 公主在玩家面前停稳后，隔一小会儿再开口，一句一句地说（每句点击推进）
      if (this.rescueTalkDelay > 0) {
        this.rescueTalkDelay -= dt
        if (this.rescueTalkDelay <= 0) {
          this.rescueTalkDelay = 0
          this.startDialogue(RESCUE_LINES, 'rescue')
        }
      }
    } else if (this.phase === 'outro') {
      // 「游戏还在探索中……，请敬请期待。」字幕展示完毕 → 出现两个选择
      this.outroT += dt
      if (this.outroT >= OUTRO_TIME) {
        this.outroT = OUTRO_TIME
        this.phase = 'choice'
      }
    }
  }

  /** 镜头拖动（按住鼠标中键） */
  drag(dx, dy) {
    this.camYaw -= dx * 0.005
    this.camPitch = clamp(this.camPitch + dy * 0.004, -0.75, 1.15)
  }

  /** 滚轮缩放 */
  zoom(delta) {
    this.camDist = clamp(this.camDist + delta * 0.008, 3.6, 16)
  }

  /** 重新进入时把一切恢复到刚踏上小岛的状态 */
  /**
   * 回到王国的初始状态。
   * keepProgress = true 时只把人和镜头送回出生岛，
   * 不清钥匙碎片 / 钥匙 / 已救出状态 / 已拾取的珠宝（开发用 F9 来回切换靠这个保进度）。
   */
  reset(keepProgress = false) {
    const rescued = keepProgress && this.missionDone
    this.phase = 'intro'
    if (!keepProgress) {
      this.fragments = 0
      this.hasKey = false
      this.missionDone = false
      this.rewardClaimed = false
    }
    this.rescueT = -1
    this.rescueTalkDelay = 0
    this.pearlLock = 0
    this.outroT = 0
    this.cardVisible = false
    this.diveTimer = 0
    this.transformT = 0
    this.nearCage = false
    this._cageHint = ''
    this.dialogue = { active: false, lines: [], index: 0, kind: '' }
    this.keys.clear()
    this.pos.set(KINGDOM.island.x, ISLAND_TOP, KINGDOM.island.z)
    this.vel.set(0, 0, 0)
    this.yaw = Math.PI
    this.turn = 0
    this.camYaw = 0          // 0 = 朝向 -Z（面向城市）
    this.camPitch = 0.22
    this.camDist = 7.2
    this.arm = undefined
    this.camera.position.set(this.pos.x, 2.6, this.pos.z + 8)
    if (this.human) {
      this.human.visible = true
      this.human.position.set(this.pos.x, sandHeight(this.pos) + 0.005, this.pos.z)
      this.human.rotation.y = this.yaw
    }
    if (this.player) {
      this.player.visible = false
      this.player.scale.setScalar(1)
      this.player.position.set(this.pos.x, this.pos.y - P_Y_OFF, this.pos.z)
    }
    // 未救出：外层大门关回去、公主回到寝殿、指引与礼物隐藏；
    // 已救出且保留进度：大门保持打开，公主留在门外原位（不消失）。
    if (!rescued) {
      this.rescueSpot = null
      this.rescueGate = null
      this.rescueFrom = null
      for (const d of this.gateDoors || []) d.hinge.rotation.y = 0
      if (this.princess) {
        this.princess.root.visible = true
        this.princess.root.position.copy(this.princessHome)
        this.princess.root.rotation.y = Math.PI
      }
      if (this.guide) this.guide.visible = false
      if (this.beam) this.beam.visible = false
    } else {
      for (const d of this.gateDoors || []) d.hinge.rotation.y = d.sx * 1.5
      if (this.princess) this.princess.root.visible = true
    }
    if (!keepProgress) {
      // 珠宝全部复原
      const dummy = new THREE.Object3D()
      for (const it of this.pickups) {
        it.collected = false
        dummy.position.set(it.x, it.y, it.z)
        dummy.rotation.set(0, it.rotY, 0)
        dummy.scale.setScalar(it.sc)
        dummy.updateMatrix()
        it.mesh.setMatrixAt(it.index, dummy.matrix)
      }
      for (const m of this.jewelMeshes) m.instanceMatrix.needsUpdate = true
    }
    this.nearestIdx = -1
  }

  /** 外部把状态同步给 HUD */
  snapshot() {
    return {
      phase: this.phase,
      fragments: this.fragments,
      target: KEY.target,
      hasKey: this.hasKey,
      nearCage: this.nearCage,
      missionDone: this.missionDone,
      underwater: (this.underK || 0) > 0.5,
    }
  }
}
