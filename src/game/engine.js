/**
 * ============================================================
 *  奇幻岛屿 · 游戏引擎
 *  渲染循环、大世界探索视角、单线渔具升级（徒手→鱼竿→鱼饵→鱼枪→渔网）、
 *  捕鱼动作（网兜/鱼竿/撒网）、鱼饵、渔枪、日夜循环、持续生态
 * ============================================================
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { OCEAN, FISH_TYPES, TOOL_LEVELS, MYSTIC } from './config.js'
import { createOcean } from './ocean.js'
import { IslandInterior } from './islandInterior.js'
import { FURNITURE, upgradeQuote } from './market.js'
import { BOAT_CUT_GLSL } from './water.js'
import { createFishingFX } from './fishingShader.js'
import { installObjectShaders, updateObjectShaders } from './objectShaders.js'
import { MysticZone, TUNNEL } from './mystic.js'
import { MermaidKingdom } from './mermaidKingdom.js'
import { DIALOGUE_INTRO } from './kingdomConfig.js'
import { Fish, FishSchool, Jellyfish, Turtle, Shark, Eel, Seagull } from './creatures.js'
import { createBoat } from './boat.js'
import { rand, randInt, clamp, smoothLerp, makeFoamTexture, makeWakeTexture } from './utils.js'

/**
 * 玩家脚底到模型原点的距离
 * （腿部最低点 -0.57 × 整体缩放 1.28 ≈ 0.73）
 * 站在岛上时用它把人物整体抬到地面上，脚才不会陷进沙滩里
 */
const PLAYER_FOOT_H = 0.73

/** 角色的整体缩放（与 boat.js 里 player.scale 保持一致） */
const GIRL_SCALE = 1.28
/** 驶入漩涡的过场时长（秒）：转 5 圈，慢一点更有仪式感 */
const MYSTIC_ENTER_T = 14.6
/** 过场里人与船离漩涡面多远（米）、人眼高度 */
const GIRL_OFF = 14.5
const BOAT_OFF = 8.4
const GIRL_EYE = 1.42

/* ------------------------------------------------------------
 *  鱼群编成
 *  基础编成放在模块顶层：每天天亮要按同一份编成“刷新”一遍，
 *  海啸过后还要在此基础上额外加群，所以不能再写死在 initWorld 里。
 * ---------------------------------------------------------- */
const FISH_HUBS = [
  { x: 0, z: 120, r: 40 },       // 商店岛
  { x: -118, z: -34, r: 36 },    // 家
  { x: -58, z: 40, r: 30 },      // 两岛之间的航道
  { x: -96, z: 78, r: 26 },
  { x: -20, z: 70, r: 26 },
]

/** 基础鱼群数量倍率：在原有编成上整体放大 5 倍（鱼潮/晨间潮另算） */
const FISH_QUANTITY_MULT = 5

/** 单条自由游的鱼（按种类） */
const FISH_SPAWN_PLAN = {
  clown: 43, tang: 43, yellow: 43, butterfly: 35, purple: 35, cyan: 35, pink: 33,
  angel: 33, parrot: 33, koi: 30, rainbow: 30,
  grouper: 23, tuna: 20, bluefish: 23, shark: 15, golden: 10,
}

/** 鱼群：[种类, 数量, 中心x, 中心z] */
const FISH_SCHOOL_PLAN = [
  ['clown', 52, -60, 40], ['tang', 47, 70, -30], ['yellow', 54, -30, -80],
  ['cyan', 45, 40, 60], ['butterfly', 38, -80, 20], ['purple', 34, 60, -60],
  ['angel', 34, 90, 60], ['parrot', 34, -90, -50], ['koi', 29, 50, 90],
  ['rainbow', 29, -40, 100],
  // 出生点周围再补几群，开局视野里就有鱼群掠过
  ['clown', 45, 12, 26], ['yellow', 43, -22, -18], ['cyan', 38, 24, -24],
  // 家的周围（数量和商店岛一个量级）
  ['clown', 47, -128, -20], ['tang', 45, -108, -48], ['yellow', 45, -100, -6],
  ['butterfly', 38, -140, -40], ['cyan', 40, -114, -74], ['parrot', 34, -130, -8],
  ['angel', 31, -96, -60], ['koi', 29, -150, -22],
  // 两岛之间的航道，保证路上也有鱼
  ['rainbow', 31, -62, 40], ['grouper', 27, -88, 66], ['bluefish', 29, -36, 78],
  ['purple', 36, -70, 20], ['clown', 38, -46, 54],
  // 补给：让海面到处都有鱼影，而不是只有几个「鱼点」
  ['butterfly', 34, 60, 100], ['cyan', 38, -60, -100], ['tang', 38, 0, -60],
  ['clown', 40, 80, 20], ['angel', 31, 30, 110], ['koi', 27, -20, 150],
  ['grouper', 25, 120, -20], ['rainbow', 29, -30, 40],
  // 外海：跑远了也不至于空荡荡
  ['clown', 38, 150, 40], ['tang', 36, -160, 90], ['yellow', 34, 100, -140],
  ['cyan', 34, -40, -170], ['butterfly', 32, 20, 170], ['purple', 30, 180, -80],
]

/** 海啸过后涌进来的“大群”（额外加的鱼群，第二天天亮就会散去） */
const FISH_BLOOM_PLAN = [
  ['tang', 52, 20, 60], ['cyan', 50, -70, -60], ['yellow', 48, 70, 40],
  ['koi', 36, -30, 20], ['parrot', 40, 100, -40], ['grouper', 32, -110, 40],
  ['rainbow', 34, 40, -90], ['bluefish', 34, -60, 90],
  // 水墙把深海的鱼整片卷上来：再补四群，退潮后海面明显比平时热闹
  ['clown', 44, 0, -20], ['angel', 32, 130, 60], ['butterfly', 36, -140, -30],
  ['purple', 34, 60, 120],
]

/** 天刚亮时涌上来的“晨间鱼潮”（天亮刷新时额外叠一层，当天有效） */
const FISH_DAWN_PLAN = [
  ['clown', 40, 10, 90], ['tang', 38, -70, 70], ['yellow', 36, 80, -50],
  ['cyan', 36, -40, -70], ['butterfly', 32, 40, 30], ['rainbow', 30, -110, 0],
]

/** 画面分级：饱和度 / 冷暖分离 / 暗角（让画面更像电影镜头） */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSat: { value: 1.22 },
    uVignette: { value: 0.92 },
    uWarm: { value: 0.022 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSat;
    uniform float uVignette;
    uniform float uWarm;
    varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // 只增强低饱和中间调，保留珊瑚、肤色和浪花的细节。
      float chroma = max(c.r,max(c.g,c.b)) - min(c.r,min(c.g,c.b));
      float mids = 4.0 * l * (1.0 - l);
      c = mix(vec3(l), c, 1.0 + (uSat - 1.0) * mids * (1.0 - smoothstep(0.12,0.65,chroma)));
      c += 0.045 * mids * (l - 0.45);
      // 暗部压一点冷、亮部提一点暖，增强空气感
      c = mix(c, c * vec3(0.95, 0.99, 1.06), (1.0 - l) * 0.35);
      c += vec3(uWarm, uWarm * 0.72, 0.0) * smoothstep(0.55, 1.0, l);
      // 柔和暗角
      vec2 p = vUv - 0.5;
      float vig = 1.0 - smoothstep(0.22, 0.86, length(p) * 1.28);
      c *= mix(1.0 - (1.0 - uVignette) * 0.55, 1.0, vig);
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }
  `,
}

const WORLD_BOUND = 1500      // 一望无际：船几乎不受边界限制

/** 包装 GLTFLoader.load 为 Promise */
function loadGLB(loader, url) {
  return new Promise((resolve, reject) => {
    loader.load(url, resolve, undefined, reject)
  })
}

/** 生成水平圆环的顶点数组（用于 LineLoop 范围指示） */
function ringPoints(radius, seg) {
  const pts = []
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2
    pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius))
  }
  return pts
}

/** 好友名字牌贴图：海面大号 / 室内小号共用同一套画法 */
function drawNameplate(canvas, name) {
  const ctx = canvas.getContext('2d')
  const W = canvas.width
  const H = canvas.height
  ctx.clearRect(0, 0, W, H)
  const text = `🤝 ${name || '好友'}`
  ctx.font = 'bold 58px "Microsoft YaHei", "PingFang SC", sans-serif'
  const tw = Math.min(W - 60, ctx.measureText(text).width)
  const bw = Math.min(W - 16, tw + 72)
  const x = (W - bw) / 2
  const r = 34
  ctx.beginPath()
  ctx.moveTo(x + r, 20)
  ctx.lineTo(x + bw - r, 20)
  ctx.quadraticCurveTo(x + bw, 20, x + bw, 20 + r)
  ctx.lineTo(x + bw, H - 20 - r)
  ctx.quadraticCurveTo(x + bw, H - 20, x + bw - r, H - 20)
  ctx.lineTo(x + r, H - 20)
  ctx.quadraticCurveTo(x, H - 20, x, H - 20 - r)
  ctx.lineTo(x, 20 + r)
  ctx.quadraticCurveTo(x, 20, x + r, 20)
  ctx.closePath()
  ctx.fillStyle = 'rgba(6, 32, 60, 0.82)'
  ctx.fill()
  ctx.lineWidth = 5
  ctx.strokeStyle = 'rgba(143, 227, 255, 0.92)'
  ctx.stroke()
  ctx.fillStyle = '#eafaff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, W / 2, H / 2 + 3, W - 48)
}

export class FishingGame {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} hooks 与 Vue 通信的回调
   */
  constructor(canvas, hooks) {
    this.canvas = canvas
    this.hooks = hooks
    this.state = hooks.state
    this.floorTop = OCEAN.floorDepth + 0.6

    // ----- Three.js 基础 -----
    const probe = document.createElement('canvas')
    const glProbe = probe.getContext('webgl2') || probe.getContext('webgl')
    if (!glProbe) {
      throw new Error('WEBGL_UNSUPPORTED: 当前环境未启用 WebGL，请使用 Chrome / Edge 浏览器打开')
    }
    this.scene = new THREE.Scene()
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false })
    this.renderer.localClippingEnabled = true
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 0.98
    this.renderer.outputColorSpace = THREE.SRGBColorSpace

    // 远平面要盖住整片海域（天穹另有跟随相机的处理，不会被裁）
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.12, 2000)
    this.camera.position.set(0, 6, 12)
    this.camera.lookAt(0, 0, 0)

    // ----- 后期：轻量 Bloom + 色调分级（水面碎光会自然晕开） -----
    this.composer = new EffectComposer(this.renderer)
    this.composer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderPass = new RenderPass(this.scene, this.camera)
    // 阈值抬高到 1.0：只让太阳/浪尖等真正的超白点发光，避免整片天空被泛光糊成白色
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.16, 0.45, 1.2)
    this.outputPass = new OutputPass()
    this.gradePass = new ShaderPass(GradeShader)
    this.composer.addPass(this.renderPass)
    this.composer.addPass(this.bloomPass)
    this.composer.addPass(this.outputPass)
    this.composer.addPass(this.gradePass)

    // ----- 大世界探索视角 -----
    this.camYaw = Math.PI
    this.camPitch = 0.68     // 中低俯角：海面、珊瑚与天空都能入画
    this.camDist = 18
    this.camMinDist = 6
    this.camMaxDist = 40
    this.camDragging = false
    this.camLastX = 0
    this.camLastY = 0

    // ----- 昼夜循环：白天 120s + 夜晚 30s，天空/光照/海色连续过渡 -----
    this.cycleDuration = 150        // 一个完整昼夜的秒数
    this.daySpan = 120              // 白天时长
    this.nightSpan = 30             // 夜晚时长
    this.dayCycle = 0.30            // 0~1：0.8 开始入夜，1.0 天亮
    this.warn30 = false
    this.warn15 = false
    this.nightPunished = false
    this.dayCount = 0               // 过了一天 +1（开局是第 1 天）
    // 海啸：每隔两天一场，登陆时刻每天随机（白天或夜里都可能）
    this.tsunami = {
      warn30: false, warn15: false, active: false, t: 0, done: false, safe: false,
      at: 0.55,          // 这一场海啸发生在 dayCycle 的哪一刻
      night: false,      // 是否夜间来袭（用于播报文案）
    }
    this.rollTsunamiAt()
    this.dying = false              // 被海啸卷入海中的死亡动画
    this.deathT = 0
    this.gameOver = false
    this.deathBubbles = []          // 溺水气泡
    this.lastCycleStage = ''        // day / dusk / night，用于播报
    this.updateDayFlags(0)
    this.ambientAccum = 0

    this.raycaster = new THREE.Raycaster()
    this.clock = new THREE.Timer()
    this.simTime = 0
    this.paused = false
    this.pixelBudget = 3000000
    this.rafId = 0
    this.running = false
    this.controlLocked = false

    // ----- 输入 -----
    this.keys = new Set()
    this.bindInput()

    // ----- 世界 -----
    this.ocean = createOcean(this.scene)
    this.colliders = this.ocean.colliders || []   // 固体碰撞体（水面岩石），异步加载后填充
    // ----- 神秘海域（时光胶囊解锁） -----
    this.mystic = new MysticZone(this.scene)
    this.mysticPromptOpen = false   // 确认是否开启神秘海域的弹窗是否正开着
    this.mysticPromptCd = 0         // 玩家点「否」后的冷却
    this.mysticDeniedHint = 0       // 锁区提示的节流
    this.enteringMystic = false
    this.enterT = 0
    this.mermaidRealm = false
    this.kingdom = null          // 人鱼王国场景（首次进入时创建，之后复用）
    this.inMysticLull = false   // 是否处在「人鱼王国的长昼」里（回海面时恢复昼夜/海啸）
    this.fish = []
    this.schools = []
    this.jellies = []
    this.turtles = []
    this.sharks = []
    this.sharkCooldown = 0
    this.eels = []
    this.eelCooldown = 0
    this.seagulls = []
    this.particles = []
    this.baitSprites = []
    // 专属着色器：捕获涟漪（只在捕到鱼的瞬间出现，平时不参与渲染）
    this.fishingFX = createFishingFX(this.scene)
    this.baitActive = false
    this.baitTimeLeft = 0
    this.baitRange = 0
    this.baitAccum = 0
    this.baitSpawnAccum = 0
    // 上岛 / 步行
    this.islandCenter = new THREE.Vector3(0, 0, 120)
    this.islandRadius = 36
    // 两座岛：商店岛 + 玩家家的岛（靠近任意一座都会自动下船步行）
    const hm = this.ocean.home
    this.islands = [
      { key: 'shop', name: '商店岛', x: 0, z: 120, r: 40, center: new THREE.Vector3(0, 0, 120) },
      {
        key: 'home', name: '家', x: hm ? hm.center.x : -118, z: hm ? hm.center.z : -34,
        r: hm ? hm.radius : 36,
        center: new THREE.Vector3(hm ? hm.center.x : -118, 0, hm ? hm.center.z : -34),
      },
    ]
    this.landedIsland = null
    // 鲨鱼 / 电鳗的绕岛避让圈（岛是实心陆地，它们不会冲上沙滩）
    this.islandAvoid = { x: 0, z: 120, r: 48 }
    this.landed = false
    this.firstPerson = false   // 岛上第一人称视角（Tab 切换）
    this.interior = null
    // 室内家具互动：{ act:'sit'|'lie', aid, slot } 以及起身后回到的位置
    this.use = null
    this.useReturn = null
    this.useYaw = 0
    this.useHintShown = ''
    this.interaction = ''
    this.playerOnBoardPos = new THREE.Vector3(0, 0.80, -0.1)
    this.followTarget = new THREE.Vector3(0, 0, 0)
    this.walkPhase = 0
    // 船尾波纹
    this.wakeRipples = []
    this.wakeAccum = 0

    this.initWorld()
    // ----- 全场景物体着色器 -----
    // 给鱼、水母、珊瑚、海草、椰树、木船、沙滩、木屋、遮阳伞、渔具、
    // 海鸥、云、星星分别装上专属的着色器片段（不改配色，只加细节）
    this.shaderStats = installObjectShaders(this.scene)
    this.onResize()
    this.startLoop()
    this.loadAssets()
    window.__game = this // 调试句柄
  }

  // ==================== 世界构建 ====================

  /** 在某个鱼群中心（岛 / 航道）的环带里刷一条鱼，避免直接刷到岛上 */
  spawnAtHub(f, i = 0, avoidPlayer = false) {
    const hubs = this.fishHubs || [{ x: 0, z: 120, r: 40 }]
    const bx = this.boatPos ? this.boatPos.x : 0
    const bz = this.boatPos ? this.boatPos.z : 0
    let hub = hubs[i % hubs.length]
    /* 玩家正好停在默认的那个 hub 上时，换一个最远的中心补鱼：
     * 否则船旁边 30m 的鱼会「凭空长出来」，谁都看得出是刷的。 */
    if (avoidPlayer && Math.hypot(hub.x - bx, hub.z - bz) < 70) {
      let far = hub
      let farD = -1
      for (const h of hubs) {
        const hd = Math.hypot(h.x - bx, h.z - bz)
        if (hd > farD) { far = h; farD = hd }
      }
      hub = far
    }
    const a = Math.random() * Math.PI * 2
    const rr = hub.r + rand(5, 44)
    f.respawn(hub.x + Math.cos(a) * rr, hub.z + Math.sin(a) * rr, 7)
  }

  initWorld() {
    // 鱼群的三个分布中心：商店岛、家、两岛之间的航道
    // （用户要求：家门口和商店岛周围鱼一样多，途中也要有鱼）
    this.fishHubs = FISH_HUBS
    this.fishSurgeSchools = []      // 额外涌进来的鱼群（晨间潮 / 海啸潮），天亮时全部散去
    this.fishDay = 0                // 已经刷新过几轮鱼群
    // ----- 单条鱼（集中在船附近 100m，开局就能看到成群的热带鱼） -----
    for (const t of FISH_TYPES) {
      const n = Math.round((FISH_SPAWN_PLAN[t.id] ?? 2) * FISH_QUANTITY_MULT)
      for (let i = 0; i < n; i++) {
        const f = new Fish(t)
        this.spawnAtHub(f, i)
        this.scene.add(f.mesh)
        this.fish.push(f)
      }
    }

    // ----- 鱼群（围绕船附近的多个中心分布，群更大更密，整体数量 ×5） -----
    for (const [id, count, cx, cz] of FISH_SCHOOL_PLAN) {
      this.addSchool(id, Math.round(count * FISH_QUANTITY_MULT), cx, cz, false)
    }
    // 基础编成容量：生态补充逻辑以它为上限（鱼潮另算，不会越补越多）
    this.fishCap = this.fish.length

    // ----- 水母 / 海龟 -----
    for (let i = 0; i < 10; i++) {
      const j = new Jellyfish()
      this.scene.add(j.group)
      this.jellies.push(j)
    }
    for (let i = 0; i < 5; i++) {
      const t = new Turtle()
      this.scene.add(t.group)
      this.turtles.push(t)
    }

    // ----- 巡游鲨鱼（12 条，背鳍露出水面，撞船扣 200 金币；绕船周均匀分布） -----
    for (let i = 0; i < 12; i++) {
      const sh = new Shark()
      const ang = (i / 12) * Math.PI * 2 + 0.5
      sh.cx = Math.cos(ang) * 110
      sh.cz = Math.sin(ang) * 110
      this.scene.add(sh.group)
      this.sharks.push(sh)
    }

    // ----- 电鳗（10 条，深绿条纹电流放电，撞船扣 100 金币；绕船周均匀分布） -----
    for (let i = 0; i < 10; i++) {
      const el = new Eel()
      const ang = (i / 10) * Math.PI * 2 + 0.3
      el.cx = Math.cos(ang) * 130
      el.cz = Math.sin(ang) * 130
      this.scene.add(el.group)
      this.eels.push(el)
    }

    // ----- 海鸥（16 只就够：太多会让画面发乱，只保留零星几只点缀） -----
    for (let i = 0; i < 16; i++) {
      const sg = new Seagull(i < 5 ? 0 : i < 11 ? 1 : 2)
      this.scene.add(sg.group)
      this.seagulls.push(sg)
    }

    // ----- 小船 -----
    this.boat = createBoat()
    this.scene.add(this.boat.group)
    this.boatPos = new THREE.Vector3(0, 0, 0)
    this.boatYaw = 0
    this.boatSpeed = 0
    // ----- 联机好友的小船（收到房间同步后创建） -----
    this.remoteBoat = null
    this.remotePose = null
    this.remoteLabel = null
    this._shipModel = null
    // 联机：好友在室内的位置/家具姿势、好友是否已到家、昼夜时钟同步
    this.remoteInterior = null
    this.remoteInRoom = null
    this.remoteRoomLabel = null
    this.remotePoseKey = ''
    this.remoteHome = true
    this.remoteHomeAt = 0
    this.netRole = ''
    this.netMatch = false
    this.netFollower = false
    this.netClockSnap = null
    this.netClockAt = 0

    // ----- 捕鱼范围指示圈 -----
    // 旧版是一整圈不透明的薄荷绿圆环，铺在水面上像一滩绿水；
    // 改成「径向柔化贴图 + 细边线」，只在边缘留一条淡淡的光圈。
    this.catchRingGroup = new THREE.Group()
    {
      const ringTex = (() => {
        const c = document.createElement('canvas')
        c.width = 8
        c.height = 128
        const ctx = c.getContext('2d')
        const g = ctx.createLinearGradient(0, 0, 0, 128)
        g.addColorStop(0.0, 'rgba(255,255,255,0)')
        g.addColorStop(0.62, 'rgba(255,255,255,0.10)')
        g.addColorStop(0.9, 'rgba(255,255,255,0.85)')
        g.addColorStop(1.0, 'rgba(255,255,255,0)')
        ctx.fillStyle = g
        ctx.fillRect(0, 0, 8, 128)
        const t = new THREE.CanvasTexture(c)
        t.colorSpace = THREE.SRGBColorSpace
        t.needsUpdate = true
        return t
      })()

      const ringMesh = new THREE.Mesh(
        new THREE.RingGeometry(0.80, 1, 96, 1),
        new THREE.MeshBasicMaterial({
          map: ringTex,
          color: 0xd6f7ef,
          transparent: true,
          opacity: 0.55,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      )
      ringMesh.rotation.x = -Math.PI / 2
      ringMesh.position.y = 0.06
      ringMesh.renderOrder = 8
      const edge = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(ringPoints(1, 96)),
        new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.34, depthWrite: false })
      )
      edge.rotation.x = -Math.PI / 2
      edge.position.y = 0.085
      edge.renderOrder = 9
      this.catchRingGroup.add(ringMesh, edge)
      this.catchRing = ringMesh
      this.catchRingEdge = edge
    }
    this.ringPulse = 0
    this.catchRingGroup.visible = false
    this.scene.add(this.catchRingGroup)

    // ----- 捕鱼网兜（徒手 / 渔网） -----
    this.catchNet = new THREE.Group()
    {
      const netRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.3, 0.03, 8, 24),
        new THREE.MeshStandardMaterial({ color: 0xd8b26a, roughness: 0.45, metalness: 0.35 })
      )
      netRing.rotation.x = Math.PI / 2
      const netBody = new THREE.Mesh(
        new THREE.ConeGeometry(0.26, 0.55, 14, 2, true),
        new THREE.MeshStandardMaterial({
          color: 0x9fd8ff, transparent: true, opacity: 0.32,
          side: THREE.DoubleSide, roughness: 0.9,
        })
      )
      netBody.rotation.x = Math.PI
      netBody.position.y = -0.28
      const netHandle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.03, 1.0, 8),
        new THREE.MeshStandardMaterial({ color: 0x8a5a30, roughness: 0.7 })
      )
      netHandle.rotation.x = Math.PI / 2 - 0.15
      netHandle.position.set(0, 0.45, 0.12)
      this.catchNet.add(netRing, netBody, netHandle)
    }
    this.catchNet.visible = false
    this.scene.add(this.catchNet)

    // ----- 鱼竿（鱼竿 / 鱼饵等级） -----
    this.rodGroup = new THREE.Group()
    {
      const rodMat = new THREE.MeshStandardMaterial({ color: 0x7a5a34, roughness: 0.6 })
      this.rodMat = rodMat
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.032, 2.6, 8), rodMat)
      rod.position.y = 0.6
      rod.rotation.x = Math.PI / 2 - 0.55
      this.rodGroup.add(rod)
      // 线（从杆尖到钩）
      const lineMat = new THREE.LineBasicMaterial({ color: 0xdfe8ee })
      const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()])
      const line = new THREE.Line(lineGeo, lineMat)
      this.rodGroup.add(line)
      this.rodLine = line
      // 钩
      const hook = new THREE.Mesh(
        new THREE.ConeGeometry(0.05, 0.16, 6),
        new THREE.MeshStandardMaterial({ color: 0xbfc9d2, metalness: 0.7, roughness: 0.3 })
      )
      hook.rotation.x = Math.PI
      this.rodGroup.add(hook)
      this.rodHook = hook
    }
    this.rodGroup.visible = false
    this.rodPivot = new THREE.Group()
    this.rodPivot.add(this.rodGroup)
    this.scene.add(this.rodPivot)

    this.netAnim = null
    this.bubbleMat = new THREE.MeshBasicMaterial({ color: 0xcfeaff, transparent: true })
    this.splashMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true })
    this.foamTex = makeFoamTexture(256)
    // 尾迹用长条形贴图：拉长后是一条有颗粒的浪迹，而不是一团白雾
    this.wakeTex = makeWakeTexture(256, 128)
    this.foamGeometry = new THREE.PlaneGeometry(1, 1)
  }

  // ==================== 鱼群生态 ====================

  /** 新建一个鱼群并登记进鱼池（surge = 额外涌进来的临时鱼群） */
  addSchool(id, count, cx, cz, surge = false) {
    const type = FISH_TYPES.find((x) => x.id === id)
    if (!type) return null
    const sc = new FishSchool(type, count, this.floorTop, cx, cz)
    sc.isSurge = surge
    this.scene.add(sc.group)
    this.schools.push(sc)
    this.fish.push(...sc.fish)
    if (surge) this.fishSurgeSchools.push(sc)
    return sc
  }

  /** 临时鱼潮散去（第二天天亮时调用） */
  clearFishSurge() {
    if (!this.fishSurgeSchools || !this.fishSurgeSchools.length) return
    for (const sc of this.fishSurgeSchools) {
      this.scene.remove(sc.group)
      const set = new Set(sc.fish)
      this.fish = this.fish.filter((f) => !set.has(f))
      this.schools = this.schools.filter((s) => s !== sc)
    }
    this.fishSurgeSchools = []
  }

  /**
   * 刷新鱼群 —— 每过完一天（天亮）整片海换一批鱼
   * 1) 被捞光的鱼全部复位，不会出现“最后没鱼可捕”
   * 2) 鱼群换到新的巡游轨道（中心 / 半径 / 角度全部重抽）
   * 3) 之前的临时鱼潮（晨间 / 海啸）在这一刻散去，回到基础编成
   * 4) bloom=true 叠“海啸鱼潮”，dawn=true 叠“晨间鱼潮”
   */
  refreshFishPool({ bloom = false, dawn = false } = {}) {
    this.fishDay = (this.fishDay || 0) + 1
    this.clearFishSurge()

    // 1) 全池复位（自由鱼 + 群内鱼）
    this.fish.forEach((f, i) => {
      f.captured = false
      f.respawnTimer = 0
      if (f.inSchool) {
        const sc = this.schools.find((s) => s.fish.includes(f))
        if (sc && f.mesh.parent !== sc.group) sc.group.add(f.mesh)
      } else if (f.mesh.parent !== this.scene) {
        this.scene.add(f.mesh)
      }
      this.spawnAtHub(f, i)
    })

    // 2) 鱼群换轨道
    for (const sc of this.schools) {
      const hub = this.fishHubs[randInt(0, this.fishHubs.length - 1)]
      sc.cx = hub.x + rand(-28, 28)
      sc.cz = hub.z + rand(-28, 28)
      sc.radius = rand(28, 72)
      sc.angle = rand(Math.PI * 2)
      sc.speed = rand(2.2, 3.6)
      sc.yBase = rand(OCEAN.seaLevel - 3.6, OCEAN.seaLevel - 1.2)
    }

    // 3) 水母 / 海龟换一片位置
    for (const c of [...this.jellies, ...this.turtles]) {
      c.captured = false
      c.respawnTimer = 0
      c.respawn(this.boatPos.x, this.boatPos.z)
      if (!c.group.parent) this.scene.add(c.group)
    }

    // 4) 临时鱼潮（海啸 / 晨间）
    //    先记下基础编成容量，再叠鱼潮：补充逻辑以基础量为准，
    //    否则鱼潮散去后会一直按多出来的数量补鱼，越补越多。
    this.fishCap = this.fish.length
    if (bloom) this.spawnFishBloom(true)
    if (dawn) this.spawnDawnSurge(true)
  }

  /** 按编成表往海里加一批临时鱼群（同一种鱼潮只加一次） */
  spawnSurge(plan, kind, silent, msg) {
    if (!this.fishSurgeSchools) this.fishSurgeSchools = []
    if (this.fishSurgeSchools.some((s) => s.surgeKind === kind)) return
    for (const [id, count, cx, cz] of plan) {
      const sc = this.addSchool(id, count, cx, cz, true)
      if (sc) sc.surgeKind = kind
    }
    if (!silent && msg) this.hooks.toast?.(msg, 'success')
  }

  /** 海啸退去 → 鱼群涌进来（加成，直到第二天天亮） */
  spawnFishBloom(silent = false) {
    this.spawnSurge(
      FISH_BLOOM_PLAN, 'tsunami', silent,
      '🐟 海啸把深海的鱼都卷了上来，海里的鱼更多了'
    )
  }

  /** 天刚亮 → 清晨鱼群涌上来（加成，当天有效） */
  spawnDawnSurge(silent = false) {
    this.spawnSurge(
      FISH_DAWN_PLAN, 'dawn', silent,
      '🌅 清晨的鱼群涌了上来，趁现在多撒几网'
    )
  }

  // ==================== 输入 ====================
  bindInput() {
    this.onKeyDown = (e) => {
      const k = e.key.toLowerCase()
      // ---- 隐藏快捷键：Ctrl + `（反引号，Esc 下面那个键）在捕鱼世界 ⇄ 人鱼王国之间切换 ----
      // 同时接受 Ctrl + Shift + 1（也就是 Ctrl + !），两种按法等效
      // 任何界面下都生效（开始界面、暂停中也可以），线上同样可用
      if (e.ctrlKey && !e.altKey && (e.code === 'Backquote' || k === '`' || k === '~' || k === '!')) {
        e.preventDefault()
        if (!e.repeat) this.toggleRealmShortcut()
        return
      }
      if (this.paused) {
        if (k === 'escape' && !e.repeat) { e.preventDefault(); this.hooks.togglePause() }
        return
      }
      if (e.repeat && ['escape', 'tab', 'z', 'b'].includes(k)) { e.preventDefault(); return }
      if (['w', 'a', 's', 'd', ' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault()
      // ---- 人鱼王国：按键全部交给水下场景（WASD 游动 / 空格拾取） ----
      if (this.mermaidRealm && this.kingdom) {
        if (k === 'escape') { e.preventDefault(); this.hooks.togglePause(); return }
        if (k === 'tab') { e.preventDefault(); this.kingdom.onKey('tab', true); return }
        if (k === ' ' && e.repeat) return
        this.kingdom.onKey(k, true)
        return
      }
      if (k === 'tab') {
        e.preventDefault()
        if (this.hooks.shopIsOpen?.()) return this.hooks.toggleShop()
        if (!this.running || this.controlLocked || this.dying || this.gameOver || this.enteringMystic) return
        this.updateShopProximity()
        if (this.interaction === 'exit') return this.leaveInterior()
        if (this.interaction === 'enter-shop' || this.interaction === 'enter-home') return this.enterInterior()
        if (this.interior) {
          if (this.interaction) this.hooks.toggleShop()
          else this.hooks.toast?.('走到箭头地垫处按 Tab 出门', 'info')
          return
        }
        // 岛上（非商店区）：切换第一/第三人称视角；海面上 Tab 无效
        if (this.landed) {
          this.firstPerson = !this.firstPerson
          this.camPitch = this.firstPerson ? 0.1 : 0.82
          this.hooks.toast(this.firstPerson ? '第一人称视角（Tab 切回第三人称）' : '第三人称视角（Tab 切换第一人称）', 'info')
        }
        return
      }
      if (k === 'escape') { e.preventDefault(); this.hooks.togglePause(); return }
      if (this.controlLocked) return
      if (this.interior) {
        if (k === 'e') { e.preventDefault(); if (!e.repeat) this.toggleFurnitureUse(); return }
        if (['w','a','s','d','shift'].includes(k)) this.keys.add(k)
        return
      }
      // 数字键 1-6：快速切换已拥有的渔具
      if (k >= '1' && k <= '6') {
        const idx = Number(k) - 1
        if (idx <= this.state.toolLevel) this.selectTool(idx)
        else this.hooks.toast?.('该渔具还没解锁', 'info')
        return
      }
      if (k === ' ') {
        if (this.running) this.tryCatchNet()
        return
      }
      // 鱼饵（Lv2+）：Z 键
      if (k === 'z' || k === 'b') {
        if (this.running) this.useBait()
        return
      }
      this.keys.add(k)
    }
    this.onKeyUp = (e) => {
      const k = e.key.toLowerCase()
      this.keys.delete(k)
      if (this.mermaidRealm && this.kingdom) this.kingdom.onKey(k, false)
    }

    // 只有按住鼠标中键（滚轮键）才旋转视角，松开立即停止
    this.endCamDrag = (e) => {
      this.camDragging = false
      try {
        if (e && e.pointerId !== undefined && this.canvas.hasPointerCapture?.(e.pointerId)) {
          this.canvas.releasePointerCapture(e.pointerId)
        }
      } catch { /* 忽略指针捕获释放失败 */ }
    }
    this.beginCamDrag = (e) => {
      e.preventDefault()
      this.camDragging = true
      this.camLastX = e.clientX
      this.camLastY = e.clientY
      try { this.canvas.setPointerCapture?.(e.pointerId) } catch { /* 忽略指针捕获失败 */ }
    }
    this.onPointerDown = (e) => {
      if (this.paused) return
      // ---- 人鱼王国：左键推进对白 / 收技能卡，按住中键拖动看四周 ----
      if (this.mermaidRealm && this.kingdom) {
        if (e.button === 0) { this.kingdom.advance(); return }
        if (e.button === 1) this.beginCamDrag(e)
        return
      }
      if (this.controlLocked || !this.running) return
      if (e.button === 1) this.beginCamDrag(e)
    }
    this.onPointerMove = (e) => {
      if (!this.camDragging) return
      // 中键已松开（或丢失 pointerup）时立即停止：不按住就不旋转
      if ((e.buttons & 4) === 0) { this.endCamDrag(e); return }
      const dx = e.clientX - this.camLastX
      const dy = e.clientY - this.camLastY
      this.camLastX = e.clientX
      this.camLastY = e.clientY
      if (this.mermaidRealm && this.kingdom) {
        this.kingdom.drag(dx, dy)
        return
      }
      if (this.interior) return this.interior.drag(dx, dy)
      this.camYaw -= dx * 0.0055
      this.camPitch = clamp(this.camPitch + dy * 0.0045, -0.12, 1.15)
    }
    this.onPointerUp = (e) => {
      if (e.button === 1) this.endCamDrag(e)
    }
    this.onPointerCancel = () => { this.camDragging = false }
    // 阻止浏览器中键自动滚动 / 粘贴，保证中键只用来转视角
    this.onCanvasMouseDown = (e) => { if (e.button === 1) e.preventDefault() }
    this.onCanvasAuxClick = (e) => { if (e.button === 1) e.preventDefault() }
    this.onWheel = (e) => {
      if (this.paused) return
      if (this.mermaidRealm && this.kingdom) {
        e.preventDefault()
        this.kingdom.zoom(e.deltaY)
        return
      }
      if (this.controlLocked || !this.running) return
      e.preventDefault()
      if (this.interior) return this.interior.zoom(e.deltaY)
      this.camDist = clamp(this.camDist + e.deltaY * 0.014, this.camMinDist, this.camMaxDist)
    }
    this.onContextMenu = (e) => e.preventDefault()
    this.onResize = () => {
      const w = this.canvas.clientWidth || window.innerWidth || 1
      const h = this.canvas.clientHeight || window.innerHeight || 1
      this.interior?.resize(w / h)
      this.camera.aspect = w / h
      this.camera.updateProjectionMatrix()
      const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(this.pixelBudget / Math.max(1, w * h)))
      if (this.renderer.getPixelRatio() !== ratio) {
        this.renderer.setPixelRatio(ratio)
        this.composer.setPixelRatio(ratio)
      }
      this.renderer.setSize(w, h, false)
      this.composer.setSize(w, h)
      this.resizeKingdom()
      this.redrawPaused = true
    }
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('resize', this.onResize)
    window.addEventListener('pointerup', this.onPointerUp)
    window.addEventListener('pointercancel', this.onPointerCancel)
    window.addEventListener('blur', this.onPointerCancel)
    this.canvas.addEventListener('pointerdown', this.onPointerDown)
    this.canvas.addEventListener('pointermove', this.onPointerMove)
    this.canvas.addEventListener('mousedown', this.onCanvasMouseDown)
    this.canvas.addEventListener('auxclick', this.onCanvasAuxClick)
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false })
    this.canvas.addEventListener('contextmenu', this.onContextMenu)
  }

  /**
   * 室内独立帧：切到室内场景渲染。
   * 单人时「蓝潮海上精品店」购物期间冻结昼夜与海啸计时，自家住宅照常计时；
   * 联机对局中商店也不再冻结时间：双方共用房主的一条昼夜/海啸时间线，
   * 即使一方正在逛店，天黑、海啸与宵禁也同时推进。
   */
  stepInteriorFrame(dt, t) {
    const room = this.interior
    if (!room) return false
    const shop = room.kind === 'shop'
    const freeze = shop && !this.netMatch
    if (this.running) {
      if (freeze) this.syncPausedDayClock()
      else if (this.netMatch || !this.controlLocked) this.tickClock(dt)
    } else if (freeze) {
      this.syncPausedDayClock()
    }
    if (this.running && !this.controlLocked && this.interior === room) {
      // 坐在椅子/躺在床上时：按 E 起身；按方向键也会自动起身再走动
      if (this.use) {
        if (['w', 'a', 's', 'd'].some(k => this.keys.has(k))) this.standFromFurniture()
      }
      if (!this.use) room.walk(this.boat, this.keys, dt)
      this.updateShopProximity()
      this.updateUsePrompt(room)
    }
    if (this.interior !== room) return false
    this.updateRemoteInRoom(room, dt, t)
    // 打开购买面板（controlLocked）时停住脚步动画，避免人在面板后面原地跑
    if (this.controlLocked) this.boat.setRun?.(false)
    this.boat.update(t, dt)
    if (this.remoteInRoom === room) this.remoteBoat?.update?.(t, dt)
    room.frame(this.boat.player.position, this.dayStageAt(this.dayCycle) === 'night')
    updateObjectShaders(t)
    this.composer.render()
    return true
  }

  /** 每帧推进昼夜与海啸：单人本地模拟，联机好友端改为跟随房主时钟 */
  tickClock(dt) {
    if (this.netFollower && this.netClockSnap && performance.now() - this.netClockAt < 3000 && !this.mermaidRealm && !this.enteringMystic) {
      this.followNetClock(dt)
      return
    }
    this.updateDayCycle(dt)
    this.updateTsunami(dt)
  }

  /** 商店内暂停计时：仍把当前时间同步给 HUD，并标记 paused 供界面显示 */
  syncPausedDayClock() {
    this.hooks.onDayTime?.({
      cycle: this.dayCycle,
      stage: this.dayStageAt(this.dayCycle),
      secondsToNight: this.secondsToNight,
      night: this.dayStageAt(this.dayCycle) === 'night',
      tsunamiIn: this.tsunamiTimeLeft(),
      paused: true,
    })
  }

  /** 角色 GLB（含跑步动作）与鲨鱼 GLB 是否都已替换掉程序化备用模型 */
  modelsReady() {
    const hero = this.boat?.isHeroReady?.() === true
    const sharks = !this.sharks?.length || this.sharks.every(s => s.usedModel)
    return hero && sharks
  }

  // ==================== 生命周期 ====================
  startLoop() {
    const animate = () => {
      this.rafId = requestAnimationFrame(animate)
      this.clock.update()
      if (this.paused) {
        if (this.redrawPaused) {
          this.redrawPaused = false
          this.composer.render()
        }
        return
      }
      const dt = Math.min(this.clock.getDelta(), 0.05)
      this.simTime += dt
      const t = this.simTime
      this.hooks.onFrame?.(dt)

      if (this.interior) {
        if (this.stepInteriorFrame(dt, t)) return
      }
      if (this.dying) {
        // 死亡动画：镜头被浪卷走，其余逻辑冻结
        try {
          this.ocean.update(t, this.dayCycle)
          this.updateDeath(dt, t)
        } catch (err) {
          console.error('[engine] 死亡动画异常:', err)
          this.dying = false
        }
      } else if (this.running && !this.gameOver && !this.mermaidRealm && (this.enteringMystic || !this.controlLocked)) {
        // 单帧逻辑异常不能中断渲染（否则画面会直接黑掉且无从排查）
        try {
          // 昼夜循环（天空 / 太阳 / 灯光 / 海色一起推进）；联机好友端跟随房主时钟
          this.tickClock(dt)
          this.ocean.update(t, this.dayCycle)
          this.updateFish(dt, t)
          if (!this.enteringMystic) {
            this.updateBoat(dt, t)
            this.updateShopProximity()
            this.updateCatchRing(dt)
            this.updateCatchAnim(dt)
            this.updateBait(dt, t)
            this.updateWake(dt)
          }
          this.updateMystic(dt, t)
          this.updateCamera(dt)
          if (!this.enteringMystic) this.boat.update(t, dt)
          this.updateRemoteBoat(dt, t)
          this.updateParticles(dt)
          // 专属着色器：涟漪推进（贴着实时海面走）+ 同步光照/相机
          if (this.fishingFX) {
            this.fishingFX.setEnv(this.ocean.sunDirV, this.camera.position)
            this.fishingFX.update(dt, t)
          }
        } catch (err) {
          if (!this._loopError) {
            this._loopError = err
            console.error('[engine] 帧更新异常（已跳过，渲染继续）:', err && err.stack ? err.stack : err)
          }
        }
      }
      // ---- 人鱼王国：独立的场景与镜头，仍然走同一个后期管线 ----
      if (this.mermaidRealm && this.kingdom) {
        if (this.remoteBoat) this.remoteBoat.group.visible = false
        try {
          if (!this.kingdom.heroRoot) {
            const hero = this.boat.getHero?.()
            if (hero?.root) this.kingdom.attachHero(hero)
          }
          this.kingdom.update(dt, t)
        } catch (err) {
          if (!this._realmError) {
            this._realmError = err
            console.error('[engine] 人鱼王国更新异常（已跳过，渲染继续）:', err && err.stack ? err.stack : err)
          }
        }
        updateObjectShaders(t)
        this.renderPass.scene = this.kingdom.scene
        this.renderPass.camera = this.kingdom.camera
        this.composer.render()
        return
      }
      // 物体着色器统一走时（所有材质共享同一个 uOshTime，只改一个值）
      updateObjectShaders(t)
      this.composer.render()
    }
    animate()
  }

  setRunning(v) {
    this.running = v
    if (v) {
      this.keys.clear()
      this.clock.reset()
      // 必须在用户手势（点击「进入游戏」）之后才拿得到音频权限
      this.ocean.enableAudio?.()
    }
  }

  releaseControls() {
    this.keys.clear()
    this.kingdom?.keys.clear()
    this.camDragging = false
  }

  setPaused(value) {
    this.paused = value
    this.releaseControls()
    this.clock.reset()
    this.redrawPaused = value
  }

  setQuality(mode) {
    this.pixelBudget = mode === 'eco' ? 1350000 : mode === 'high' ? 5000000 : 3000000
    this.bloomPass.enabled = mode !== 'eco'
    this.onResize()
  }

  setControlLock(v) {
    this.controlLocked = v
    if (v) this.releaseControls()
  }

  // ==================== 昼夜循环 ====================
  /**
   * 阶段判定（0~1 的 dayCycle）
   * 0.00 → 0.80 白天（其中 0.70 之后进入黄昏），0.80 → 1.00 夜晚
   */
  dayStageAt(k) {
    if (k >= 0.8) return 'night'
    if (k >= 0.7) return 'dusk'
    return 'day'
  }

  updateDayFlags(k) {
    this.dayStage = this.dayStageAt(k)
    this.secondsToNight = this.dayStage === 'night' ? 0 : (0.8 - k) * this.cycleDuration
  }

  /**
   * 人鱼王国里的「长昼」：把黑夜、海啸、宵禁回家全部收掉
   * 只保留鱼群按天换新（原来靠天亮事件，这里改成自己的计时）
   *
   * 触发条件只有「人进了王国」：驶入漩涡的过场也算（不然过场中途会突然天黑）。
   * 仅仅拿到时光胶囊、或者只是把漩涡打开，玩家还在海面上 —— 昼夜与海啸照常。
   */
  enterMysticLull() {
    this.inMysticLull = true
    this.dayStage = 'day'
    this.secondsToNight = 1e9
    this.warn30 = true
    this.warn15 = true
    const T = this.tsunami
    if (T) {
      if (T.active) {
        T.active = false
        this.ocean.endTsunami?.()
      }
      T.done = true
      T.warn30 = true
      T.warn15 = true
    }
    this.ocean.setStorm?.(0)
    const home = this.ocean.home
    if (home && home.gateLocked) home.setGateLocked(false)
  }

  /**
   * 从人鱼王国回到海面：长昼结束，昼夜循环、海啸、宵禁全部恢复
   * （回到海面那一刻天色直接接着走，今天来不及的海啸顺延到明天）
   */
  endMysticLull() {
    if (!this.inMysticLull) return
    this.inMysticLull = false
    this.nightPunished = false
    this.warn30 = false
    this.warn15 = false
    this.ocean.setStorm?.(0)
    const T = this.tsunami
    if (T) {
      if (T.active) {
        T.active = false
        this.ocean.endTsunami?.()
      }
      T.t = 0
      T.done = false
      T.warn30 = false
      T.warn15 = false
      this.rerollTsunamiAfterRealm()
    }
    this.updateDayFlags(this.dayCycle)
    this.hooks.toast?.('🌗 回到海面——昼夜与海啸重新开始运转', 'info')
  }

  /**
   * 回到海面后重新抽一场「还来得及」的海啸
   * 至少要留出 30s + 15s 两段预警的铺垫，来不及就顺延到明天（T.done）。
   */
  rerollTsunamiAfterRealm() {
    const T = this.tsunami
    if (!T) return
    const runway = 48 / this.cycleDuration        // 预警铺垫，约 0.32 个昼夜
    const cands = []
    if (this.dayCycle + runway < 0.78) cands.push([this.dayCycle + runway, 0.78, false])
    // 夜里那一场（0.80~0.83，25 秒的海啸正好在天亮前结束）
    const nightLo = Math.max(0.80, this.dayCycle + 0.30)
    if (nightLo < 0.83) cands.push([nightLo, 0.83, true])
    if (!cands.length) {
      // 今天剩下的时间已经不够铺垫了，明天再来
      T.done = true
      return
    }
    const [lo, hi, night] = cands[(Math.random() * cands.length) | 0]
    T.at = rand(lo, Math.max(lo + 0.004, hi))
    T.night = night
  }

  updateMysticLull(dt) {
    this.enterMysticLull()
    // 若开启漩涡时已是黄昏/夜里，几秒内把天色拉回白天（不再有黑天）
    if (this.dayCycle > 0.362) {
      this.dayCycle += (0.34 - this.dayCycle) * Math.min(1, dt * 1.6)
      if (this.dayCycle < 0.362) this.dayCycle = 0.34
    }
    // 鱼群照样按「一天」的节奏换新
    this._lullT = (this._lullT || 0) + dt
    if (this._lullT >= this.cycleDuration) {
      this._lullT = 0
      this.refreshFishPool()
      this.hooks.toast?.('🌊 海里的鱼群换了一批', 'info')
    }
    this.hooks.onDayTime?.({
      cycle: this.dayCycle,
      stage: 'day',
      secondsToNight: 1e9,
      night: false,
      tsunamiIn: null,
    })
  }

  updateDayCycle(dt) {
    // 只有「进了人鱼王国」才停掉昼夜与海啸（含驶入漩涡的过场）；
    // 只拿到胶囊 / 只是把漩涡打开，玩家还在海面上，该天黑还是天黑。
    if (this.mermaidRealm || this.enteringMystic) {
      this.updateMysticLull(dt)
      return
    }
    // 刚从王国回到海面：把长昼期间收掉的东西全部恢复
    if (this.inMysticLull) this.endMysticLull()
    this.dayCycle += dt / this.cycleDuration
    let wrapped = false
    while (this.dayCycle >= 1) {
      this.dayCycle -= 1
      wrapped = true
    }
    const k = this.dayCycle
    const stage = this.dayStageAt(k)
    const before = this.dayStage
    this.updateDayFlags(k)

    // 新的一天：重置提示与惩罚标记
    if (wrapped) {
      this.dayCount++
      this.warn30 = false
      this.warn15 = false
      this.nightPunished = false
      this.tsunami.warn30 = false
      this.tsunami.warn15 = false
      if (!this.tsunami.active) {
        this.tsunami.done = false
        // 新的一天重新抽签：这一场海啸白天来还是夜里来
        this.rollTsunamiAt()
      }
      if (before === 'night') {
        // 天亮 = 鱼群刷新：捞走的鱼全部复位，鱼群换一条巡游轨道，
        // 并且额外涌进来一批「晨间鱼潮」，清晨是最好下网的时候。
        this.refreshFishPool({ dawn: true })
        this.hooks.toast?.('🌅 天亮了，清晨的鱼群涌了上来，海里格外热闹', 'info')
        this.hooks.onDayStart?.()
      }
    }

    // 只在「距天黑 30 秒」和「15 秒」各提示一次，其它时刻不再打扰
    if (stage !== 'night') {
      const left = this.secondsToNight
      if (!this.warn30 && left <= 30.05) {
        this.warn30 = true
        this.hooks.onNightWarning?.(30)
      }
      if (!this.warn15 && left <= 15.05) {
        this.warn15 = true
        this.hooks.onNightWarning?.(15)
        this.hooks.shake?.()
      }
    }

    // ---------- 锁门：天黑之后 / 海啸已经登陆，人进了院子才锁 ----------
    // 注意：预警期（30 秒 / 15 秒倒计时）绝不锁门 —— 这时候玩家还在赶回家的路上，
    // 门必须保持感应开启状态，否则人还没进院就被关在门外。
    const homeNow = this.ocean.home
    if (homeNow) {
      const wantLock = (stage !== 'day' || this.tsunami.active) && this.isPlayerAtHome()
      if (wantLock && !homeNow.gateLocked) {
        homeNow.setGateLocked(true)
        if (this.tsunami.active) {
          this.hooks.toast?.('🌊 海啸已经登陆！院门锁死，等海啸过去再出门', 'danger')
        } else {
          this.hooks.toast?.('🔒 天快黑了，院门已上锁——宵禁开始，天亮才能出门', 'info')
        }
      } else if (!wantLock && homeNow.gateLocked && stage === 'day' && !this.tsunami.active) {
        homeNow.setGateLocked(false)
        this.hooks.toast?.('🔓 天亮了，院门解锁', 'info')
      }
    }

    // 入夜结算：联机时两个人都必须回家才算安全；没回家的一方（互助为共享金币）受罚
    if (stage === 'night' && !this.nightPunished) {
      this.nightPunished = true
      const localSafe = this.isPlayerAtHome()
      const partnerSafe = this.isPartnerAtHome()
      const safe = localSafe && partnerSafe
      if (this.hooks.netNightPenalty?.({ safe, localSafe, partnerSafe })) {
        // 联机对局：由主界面统一结算（互助模式由房主记账并广播）
      } else if (!localSafe) {
        // 渔具价格拉高之后，「全部归零」等于抹掉几个小时，改成掉一半金币、渔具保留
        const lost = Math.round(Math.max(0, this.state.gold) * 0.5)
        this.addGold(-lost, 'night', { lost })
        this.hooks.onNightPenalty?.({ lost })
        this.hooks.shake?.()
        this.hooks.onDayTime?.({ cycle: k, stage, secondsToNight: 0 })
        this.hooks.onNightfall?.({ safe: false })
      } else {
        this.hooks.toast?.('🏠 你已安全待在院子里，安然度过夜晚', 'info')
        this.hooks.onNightfall?.({ safe: true })
      }
    }

    // 每帧同步给 HUD（App.vue 只做轻量展示）
    this.hooks.onDayTime?.({
      cycle: k,
      stage,
      secondsToNight: this.secondsToNight,
      night: stage === 'night',
      tsunamiIn: this.tsunamiTimeLeft(),
    })
  }

  // ==================== 联机：昼夜 / 海啸时间线同步 ====================
  /** 联机角色：'' 单人 / 'host' 房主（权威时钟，广播快照）/ 'guest' 好友（跟随房主时钟） */
  setNetRole(role) {
    const r = role === 'host' || role === 'guest' ? role : ''
    this.netRole = r
    this.netMatch = !!r
    this.netFollower = r === 'guest'
    this.netClockSnap = null
    this.netClockAt = 0
    if (!r) {
      this.remoteHome = true
      this.remoteHomeAt = 0
    }
  }

  /** 房主广播的时钟快照（随 pose 消息发出） */
  clockSnapshot() {
    const T = this.tsunami || {}
    return {
      dc: Number(this.dayCycle.toFixed(5)),
      day: this.dayCount | 0,
      ta: Number((T.at ?? .55).toFixed(4)),
      tn: T.night ? 1 : 0,
      td: T.done ? 1 : 0,
      tac: T.active ? 1 : 0,
      tt: Number((T.t || 0).toFixed(2)),
    }
  }

  applyNetClock(snap) {
    if (!snap || !this.netFollower) return
    this.netClockSnap = snap
    this.netClockAt = performance.now()
  }

  /**
   * 好友端：让本地昼夜 / 海啸时间线贴住房主，同时照常触发
   * 天黑/海啸预警、入夜结算、海啸登陆与结束等事件（具体结算仍走同一套逻辑）。
   */
  followNetClock(dt) {
    const s = this.netClockSnap
    const T = this.tsunami
    if (!s || !T) {
      this.updateDayCycle(dt)
      this.updateTsunami(dt)
      return
    }
    const wrap = (v) => {
      while (v > 0.5) v -= 1
      while (v < -0.5) v += 1
      return v
    }
    const diff = wrap(s.dc - this.dayCycle)
    if (Math.abs(diff) > 0.02) {
      // 偏差很大（刚重连 / 刚回海面）：直接对齐房主的完整时间
      this.dayCycle = s.dc
      if (this.dayCount !== s.day) {
        this.dayCount = s.day
        this.nightPunished = false
        this.warn30 = false
        this.warn15 = false
      }
      this.updateDayFlags(this.dayCycle)
      this.updateDayCycle(0)
    } else {
      // 平时缓慢贴合，不出现肉眼可见的时间跳变
      this.dayCycle += dt / this.cycleDuration + diff * Math.min(1, dt * 8)
      this.updateDayCycle(0)
    }
    // 海啸计划（登陆时刻 / 是否夜袭 / 是否已结束）以房主为准，覆盖客机本地随机抽签
    if (this.dayCount === s.day) {
      T.at = Number.isFinite(s.ta) ? s.ta : T.at
      T.night = !!s.tn
      T.done = !!s.td
      if (T.active) {
        // 房主那边结束了就推进到收尾；还在进行则对齐浪高时间轴
        T.t = s.tac ? Math.max(0, Number(s.tt) || 0) : 99
      }
    }
    this.updateTsunami(dt)
  }

  /** 好友是否也算「已回家」（联机对局中由对方 pose 消息里的 home 标记得出） */
  setRemoteAtHome(atHome) {
    this.remoteHome = !!atHome
    this.remoteHomeAt = performance.now()
  }

  isPartnerAtHome() {
    if (!this.netMatch) return true
    if (!this.remoteHomeAt || performance.now() - this.remoteHomeAt > 5000) return true
    return !!this.remoteHome
  }

  /** 玩家此刻是否「安全到家」：真正跨进了院子围墙里（站在门外不算） */
  isPlayerAtHome() {
    if (this.interior) return this.interior.kind === 'home'
    const home = this.ocean.home
    if (!home) return false
    const p = this.landed ? this.boat.player.position : this.boatPos
    return home.isInsideWalls(p.x, p.z)
  }

  // ==================== 海啸 ====================
  /**
   * 抽取这一场海啸的登陆时刻
   * - 白天段 0~0.8（0~120s），夜晚段 0.8~1.0（120~150s）
   * - 以夜间为主（七成左右在夜里），白天偶尔来一场
   * - 至少留 45 秒（30s 预警 + 15s 预警）的铺垫，白天最早 0.32；
   *   夜里最晚 0.83，保证 25 秒的海啸不会跨过天亮
   */
  rollTsunamiAt() {
    const T = this.tsunami
    const night = Math.random() < 0.7
    T.night = night
    T.at = night ? rand(0.80, 0.83) : rand(0.32, 0.74)
  }

  /** 距海啸登陆的秒数；今天不是海啸日 / 已结束 → null */
  tsunamiTimeLeft() {
    const T = this.tsunami
    // 每隔两天一场（第 1、4、7… 天），中间留两个平静的日子
    if (this.dayCount < 1 || this.dayCount % 3 !== 1 || T.done || T.active) return null
    const left = (T.at - this.dayCycle) * this.cycleDuration
    return left
  }

  updateTsunami(dt) {
    const T = this.tsunami
    const left = this.tsunamiTimeLeft()
    if (left != null) {
      if (left <= 30.05 && left > 0) {
        /* 起风要「循序渐进」：一响警报就把海面顶到 0.3 以上等于瞬间变天，
         * 玩家看到的不是海况恶化，而是特效开关被打开。
         * 这里用 0 → 0.95 的幂曲线：警报刚响时几乎看不出变化，
         * 20 秒前后开始明显起浪，10 秒内海面彻底翻白，登陆那一刻最猛。 */
        const k = clamp(1 - left / 30, 0, 1)
        /* 乌云要「先到」：0.72 次幂让前段爬得更快 —— 警报响后 8~10 秒
         * 天就黑透了（stormK 约 0.4，闪电开始劈），最后 10 秒再顶到 0.95。
         * 先变天、再起浪、最后才是水墙，恐怖的层次才出得来。 */
        this.ocean.setStorm(0.95 * Math.pow(k, 0.72))
        if (!T.warn30) {
          T.warn30 = true
          this.hooks.onTsunamiWarning?.(30)
          this.hooks.shake?.()
        }
        if (!T.warn15 && left <= 15.05) {
          T.warn15 = true
          this.hooks.onTsunamiWarning?.(15)
          this.hooks.shake?.()
        }
        /* 最后 15 秒：隔几秒来一次低频的「震」，配合船身被扳到 30°，
         * 让倒计时不是干等数字，而是真的站不稳 */
        if (left <= 15) {
          this.rumbleT = (this.rumbleT ?? rand(1.2, 2.2)) - dt
          if (this.rumbleT <= 0) {
            // 越接近登陆，震得越密：从「隔几秒一下」变成「连着抖」
            this.rumbleT = rand(1.6, 3.0) * (0.55 + (left / 15) * 0.45)
            this.hooks.shake?.()
          }
        }
      }
      if (left <= 0) {
        // ---------- 海啸登陆 ----------
        T.active = true
        T.t = 0
        T.safe = this.isPlayerAtHome()
        this.ocean.setStorm(1.0)
        // 巨浪从镜头正前方的远海压过来（保证任何视角都看得见「由远及近」）
        const waveFwd = new THREE.Vector3()
        this.camera.getWorldDirection(waveFwd)
        waveFwd.y = 0
        if (waveFwd.lengthSq() < 1e-6) waveFwd.set(0, 0, 1)
        this.ocean.startTsunami(waveFwd.normalize())
        this.hooks.shake?.()
        this.hooks.onTsunamiLand?.(T.safe)
        if (!T.safe) {
          this.startDeath()
        } else {
          this.hooks.toast?.('🌊 海啸来了！你已躲进院子，抓紧了！', 'danger')
        }
      }
    }
    if (T.active) {
      T.t += dt
      // 海啸持续 25 秒：前 2.5 秒冲到最猛，最后 6 秒缓缓平息
      const DUR = 25
      const k = T.t <= 2.5 ? T.t / 2.5 : T.t > 19 ? Math.max(0, 1 - (T.t - 19) / 6) : 1
      this.ocean.setStorm(0.45 + 0.55 * k)
      if (T.t >= DUR) {
        T.active = false
        T.done = true
        this.ocean.endTsunami()
        this.hooks.toast?.(
          T.safe
            ? '🌊 海啸退去了，你安然无恙——可以出门了，深海的鱼群也涌了上来'
            : '🌊 海啸退去了……深海的鱼群被卷了上来，鱼更多了',
          T.safe ? 'success' : 'info'
        )
        // 海啸过后鱼群涌进来（比平时更多，直到第二天天亮散去）
        this.spawnFishBloom(true)
        // 海啸彻底过去 → 解除避难锁门（夜晚仍由宵禁接管）
        const homeNow = this.ocean.home
        if (homeNow && this.dayStageAt(this.dayCycle) === 'day') {
          homeNow.setGateLocked(false)
        }
      }
    }
  }

  // ==================== 死亡动画：被海浪卷入深海 ====================
  startDeath() {
    if (this.dying || this.gameOver) return
    this.leaveInterior()
    this.setInteraction('')
    this.dying = true
    this.deathT = 0
    this.keys.clear()
    // 人从船上被甩出去：切到场景根节点，用世界坐标做抛物线
    const p = this.boat.player
    if (p.parent !== this.scene) {
      const wp = p.getWorldPosition(new THREE.Vector3())
      p.parent.remove(p)
      this.scene.add(p)
      p.position.copy(wp)
      p.rotation.set(0, 0, 0)
      this.landed = false
    }
    this.deathCamStart = p.position.clone()
    this.camera.position.copy(this.deathCamStart).add(new THREE.Vector3(2, 3.2, 8))
    this.camera.lookAt(this.deathCamStart)
    this.ocean.setCameraPos(this.camera.position)
    this.hooks.onDrownStart?.()
  }

  /** 溺水气泡 */
  spawnDeathBubble(pos) {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(rand(0.05, 0.14), 8, 6),
      new THREE.MeshStandardMaterial({ color: '#d8f0ff', transparent: true, opacity: 0.55, roughness: 0.15 })
    )
    m.position.set(pos.x + rand(-0.35, 0.35), OCEAN.seaLevel - rand(0.1, 1.1), pos.z + rand(-0.35, 0.35))
    this.scene.add(m)
    this.deathBubbles.push({ mesh: m, life: rand(0.9, 1.8) })
  }

  updateDeath(dt, t) {
    this.deathT += dt
    const T = this.deathT
    const sp = this.deathCamStart
    const p = this.boat.player

    if (T < 0.85) {
      // ---------- 第一幕：巨浪掀翻船，人被抛上天 ----------
      const k = T / 0.85
      if (this.boat.group.parent) {
        this.boat.group.rotation.z = k * 1.6
        this.boat.group.rotation.x = Math.sin(k * 7) * 0.3
        this.boat.group.position.y = OCEAN.seaLevel + k * 0.6
      }
      // 抛物线：先上后下，落水点在船前方
      p.position.set(
        sp.x + k * 3.2,
        sp.y + Math.sin(k * Math.PI) * 2.6 + 0.35,
        sp.z - k * 1.3
      )
      p.rotation.z = k * 2.8
      p.rotation.x = k * 1.3
    } else {
      // ---------- 第二幕：落水溺水 —— 缓缓下沉，气泡上冒 ----------
      const wt = T - 0.85
      p.position.y = OCEAN.seaLevel + 0.5 - Math.min(1.7, wt * 0.62)
      p.rotation.x += dt * 0.85
      p.rotation.z += dt * 0.5
      this.bubbleAccum = (this.bubbleAccum || 0) + dt
      if (this.bubbleAccum > 0.13) {
        this.bubbleAccum = 0
        this.spawnDeathBubble(p.position)
      }
    }

    // 气泡上浮消散
    for (let i = this.deathBubbles.length - 1; i >= 0; i--) {
      const b = this.deathBubbles[i]
      b.life -= dt
      b.mesh.position.y += dt * 1.15
      b.mesh.position.x += Math.sin(t * 7 + i * 2.1) * dt * 0.35
      if (b.life <= 0) {
        this.scene.remove(b.mesh)
        b.mesh.geometry.dispose()
        b.mesh.material.dispose()
        this.deathBubbles.splice(i, 1)
      }
    }

    // 镜头：先在水面上环绕看人扑腾，再跟着沉入水下
    const under = T > 1.25
    const ang = T * 0.8
    const dist = (under ? 2.6 : 6.5) + Math.min(3, T * 2)
    const camY = under
      ? OCEAN.seaLevel - 0.35 - (T - 1.25) * 0.45
      : sp.y + 2.8 + Math.sin(T * 9) * 0.12
    this.camera.position.set(
      p.position.x + Math.cos(ang) * dist,
      camY,
      p.position.z + Math.sin(ang) * dist
    )
    this.camera.lookAt(p.position.x, p.position.y, p.position.z)
    this.ocean.setCameraPos(this.camera.position)

    if (T > 3.8 && !this.gameOver) {
      this.gameOver = true
      this.dying = false
      this.hooks.onGameOver?.()
    }
  }

  reset() {
    this.leaveInterior()
    this.state.furniture = []
    this.boatPos.set(0, 0, 0)
    this.boatYaw = 0
    this.boatSpeed = 0
    // 昼夜与海啸全部回到开局状态
    this.dayCycle = 0.30
    this.dayCount = 0
    this._lullT = 0
    this.inMysticLull = false
    this.warn30 = false
    this.warn15 = false
    this.nightPunished = false
    this.tsunami = {
      warn30: false, warn15: false, active: false, t: 0, done: false, safe: false,
      at: 0.55, night: false,
    }
    this.rollTsunamiAt()
    this.dying = false
    this.deathT = 0
    this.gameOver = false
    this.updateDayFlags(0.3)
    this.ocean.setStorm(0)
    this.ocean.endTsunami()
    if (this.ocean.home) this.ocean.home.setGateLocked(false)
    if ((this.state.activeTool ?? 0) > this.state.toolLevel) {
      this.state.activeTool = this.state.toolLevel
    }
    // 神秘海域 / 时光胶囊回到开局状态（重新开始 = 一切重来）
    this.state.fragments = 0
    this.state.capsule = false
    this.state.mysticOpen = false
    this.mysticPromptOpen = false
    this.mysticPromptCd = 0
    this.mysticDeniedHint = 0
    this.enteringMystic = false
    this.enterT = 0
    this.mermaidRealm = false
    this.renderPass.scene = this.scene
    this.renderPass.camera = this.camera
    this.boat.player.visible = true
    this.boat.setCinematic?.(false)
    this.setInteraction('')
    this.kingdom?.reset()
    this._realmViaHotkey = false
    this._realmReturnPose = null
    if (this.mystic) {
      this.mystic.openAmount = 0
      this.mystic.opening = false
      this.mystic.vortexGroup.visible = false
      this.mystic.vortexUniforms.uOpen.value = 0
      this.mystic.fogUniforms.uFade.value = 1
      this.mystic.markerGroup.visible = true
    }
    this.boat.group.visible = true
    this.boat.group.scale.setScalar(1)
    // 若在岛上则恢复上船
    if (this.landed) {
      this.scene.remove(this.boat.player)
      this.boat.group.add(this.boat.player)
      this.boat.player.position.copy(this.playerOnBoardPos)
      this.boat.player.rotation.set(0, 0, 0)
      if (this.boat.setRun) this.boat.setRun(false)
      this.landed = false
      this.firstPerson = false
      this.camPitch = 0.82
      this.followTarget.copy(this.boatPos)
    }
    // 死亡动画可能把船 / 人掀翻，这里全部摆正
    this.boat.group.rotation.set(0, 0, 0)
    this.boat.player.rotation.set(0, 0, 0)
    // 死亡时人被甩到场景里：统一接回船上
    for (const b of this.deathBubbles) {
      this.scene.remove(b.mesh)
      b.mesh.geometry.dispose()
      b.mesh.material.dispose()
    }
    this.deathBubbles = []
    if (this.boat.player.parent !== this.boat.group) {
      if (this.boat.player.parent) this.boat.player.parent.remove(this.boat.player)
      this.boat.group.add(this.boat.player)
      this.boat.player.position.copy(this.playerOnBoardPos)
    }
    this.landed = false
    this.firstPerson = false
    this.followTarget.copy(this.boatPos)
    // 联机：重置时先隐藏好友的船，等新位置同步到达后再显示
    this.detachRemoteAvatar()
    this.remoteInterior = null
    this.use = null
    this.useReturn = null
    this.useHintShown = ''
    this.hooks.onUsePrompt?.('')
    if (this.remoteBoat) {
      this.remoteBoat.group.visible = false
      this.remoteBoat.group.scale.setScalar(1)
      this.remoteBoat.group.rotation.set(0, 0, 0)
    }
    this.remotePose = null
    this._mysticWaitHint = 0
    this.camYaw = Math.PI
    this.camPitch = 0.68
    this.camDist = 18
    this.releaseControls()
    this.baitActive = false
    this.baitTimeLeft = 0
    this.baitSprites.forEach((s) => this.scene.remove(s))
    this.baitSprites = []
    this.particles.forEach((p) => { this.scene.remove(p.mesh); p.mesh.geometry.dispose(); p.mesh.material.dispose() })
    this.particles = []
    this.fishingFX?.clear()
    if (this.netAnim) {
      const a = this.netAnim
      if (a.fish) {
        for (const f of a.fish) {
          if (f.mesh.parent === this.catchNet || f.mesh.parent === this.rodGroup) {
            (f.mesh.parent === this.catchNet ? this.catchNet : this.rodGroup).remove(f.mesh)
          }
        }
      }
      this.catchNet.visible = false
      this.rodGroup.visible = false
      this.netAnim = null
    }
    // 临时鱼潮清掉，重新开始回到基础编成
    this.clearFishSurge()
    for (const f of this.fish) {
      if (f.captured) {
        if (f.inSchool) {
          const sc = this.schools.find((s) => s.fish.includes(f))
          if (sc) sc.addFish(f)
        } else {
          this.scene.add(f.mesh)
        }
      }
      f.respawn()
    }
  }

  dispose() {
    this.leaveInterior()
    cancelAnimationFrame(this.rafId)
    this.removeRemotePlayer()
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('resize', this.onResize)
    window.removeEventListener('pointerup', this.onPointerUp)
    window.removeEventListener('pointercancel', this.onPointerCancel)
    window.removeEventListener('blur', this.onPointerCancel)
    this.canvas.removeEventListener('pointerdown', this.onPointerDown)
    this.canvas.removeEventListener('pointermove', this.onPointerMove)
    this.canvas.removeEventListener('mousedown', this.onCanvasMouseDown)
    this.canvas.removeEventListener('auxclick', this.onCanvasAuxClick)
    this.canvas.removeEventListener('wheel', this.onWheel)
    this.canvas.removeEventListener('contextmenu', this.onContextMenu)
    this.scene.traverse((o) => {
      if (o.isInstancedMesh) o.dispose()
      if (o.geometry) o.geometry.dispose()
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material]
        mats.forEach((m) => m.dispose())
      }
    })
    this.composer.dispose?.()
    this.fishingFX?.dispose()
    this.renderer.dispose()
  }

  // ==================== 船与相机 ====================
  updateBoat(dt, t) {
    // 上岛后：人物步行控制（不开船在岛上）
    if (this.landed) {
      this.updateWalk(dt, t)
      return
    }
    // 屏幕前进方向 = 相机视线水平方向 = -(sin, cos)（相机在船后方跟随）
    const cYaw = this.camYaw
    let mx = 0
    let mz = 0
    if (this.keys.has('w')) { mx += -Math.sin(cYaw); mz += -Math.cos(cYaw) }
    if (this.keys.has('s')) { mx += Math.sin(cYaw); mz += Math.cos(cYaw) }
    if (this.keys.has('d')) { mx += Math.cos(cYaw); mz += -Math.sin(cYaw) }
    if (this.keys.has('a')) { mx += -Math.cos(cYaw); mz += Math.sin(cYaw) }
    const moving = mx !== 0 || mz !== 0
    const strafe = (this.keys.has('a') ? -1 : 0) + (this.keys.has('d') ? 1 : 0)
    const boosting = this.keys.has('shift')

    // 速度（Shift 加速）
    const targetSpeed = moving ? (boosting ? 10.5 : 5.8) : 0
    this.boatSpeed = smoothLerp(this.boatSpeed, targetSpeed, 2.6, dt)

    if (moving) {
      const len = Math.hypot(mx, mz)
      const vx = (mx / len) * this.boatSpeed
      const vz = (mz / len) * this.boatSpeed
      this.boatPos.x += vx * dt
      this.boatPos.z += vz * dt
      const targetYaw = Math.atan2(mx, mz)
      let dy = targetYaw - this.boatYaw
      while (dy > Math.PI) dy -= Math.PI * 2
      while (dy < -Math.PI) dy += Math.PI * 2
      this.boatYaw += dy * Math.min(1, 3.4 * dt)
      // 船尾波纹（划水痕迹）
      this.wakeAccum -= dt
      if (this.wakeAccum <= 0 && this.boatSpeed > 1.5) {
        this.wakeAccum = 0.062
        this.spawnWake()
      }
    }

    // 几乎无边界（极远处柔和拉回）
    const d = Math.sqrt(this.boatPos.x ** 2 + this.boatPos.z ** 2)
    if (d > WORLD_BOUND) {
      const k = WORLD_BOUND / d
      this.boatPos.x *= k
      this.boatPos.z *= k
      this.boatSpeed *= 0.9
    }

    // 上岛检测（商店岛 / 家）：船接近任意一座岛的沙滩 → 停靠 + 自动下船步行
    if (!this.landed && this.islands) {
      for (const isl of this.islands) {
        const d = Math.hypot(this.boatPos.x - isl.center.x, this.boatPos.z - isl.center.z)
        if (d < isl.r + 3) {
          this.landOnIsland(isl)
          break
        }
      }
    }

    // 固体碰撞：船撞水面岩石 → 原地停住无法前进（不自动改方向，玩家手动转向）
    if (this.colliders.length && this.boatSpeed > 0.3) {
      for (const c of this.colliders) {
        const dx = this.boatPos.x - c.x
        const dz = this.boatPos.z - c.z
        if (Math.hypot(dx, dz) < c.r + 2.2) {
          // 推出碰撞圈并刹停，船保持原朝向（玩家自己转方向）
          const d = Math.hypot(dx, dz) || 0.01
          this.boatPos.x = c.x + (dx / d) * (c.r + 2.6)
          this.boatPos.z = c.z + (dz / d) * (c.r + 2.6)
          this.boatSpeed = 0
          this.hooks.toast('🪨 撞到礁石！船被挡住，请手动转向', 'info')
          break
        }
      }
    }

    // 船真实随浪浮动（吃水不悬浮）
    const waveH = this.rideWaves(dt, t, 1, strafe)

    if (this.boatSpeed > 1.2 && Math.random() < dt * 6) {
      const mvx = Math.sin(this.boatYaw)
      const mvz = Math.cos(this.boatYaw)
      // 尾板后面（船长的一半 + 0.5m）才有水花：放在船身范围里会直接飘在舱内
      const backOff = 3.1
      this.spawnParticle(
        new THREE.Vector3(
          this.boatPos.x - mvx * backOff + rand(-0.35, 0.35),
          OCEAN.seaLevel + waveH * 0.5 + 0.06,
          this.boatPos.z - mvz * backOff + rand(-0.35, 0.35)
        ),
        rand(0.05, 0.12),
        0.45,
        this.splashMat,
        rand(0.4, 0.9)
      )
    }
  }

  /**
   * 让船「骑」在浪上：升沉 + 横摇 + 纵摇。
   * 开船和停泊共用同一套算法——玩家在岛上避难时，镜头里那条船也不能
   * 像钉在水面上一样纹丝不动，海啸预警那 30 秒里它同样要被浪抬起来、
   * 左右扳过去。
   * @param {number} gainMul 停泊时给 0.9，靠岸的船别摇得比开船还夸张
   * @param {number} strafe  横向移动带来的额外倾斜（开船时才有）
   * @returns {number} 该点水面高度，给尾迹/水花复用
   */
  rideWaves(dt, t, gainMul = 1, strafe = 0) {
    // 吃水线取船身四点的浪高平均。以前只取中心点再打 0.68 折，
    // 波峰时水面会比船舱底板还高，海水就从船头船尾“灌”进船舱了。
    const bS = Math.sin(this.boatYaw)
    const bC = Math.cos(this.boatYaw)
    const hAt = (dx, dz) => this.ocean.getWaveHeight(this.boatPos.x + dx, this.boatPos.z + dz, t)
    const hBow = hAt(bS * 1.9, bC * 1.9)
    const hStern = hAt(-bS * 1.9, -bC * 1.9)
    // 左右基线贴住船宽（1.3 × 2 = 2.6m）：浮体的横倾角本来就等于
    // 船宽范围内的水面坡度，基线拉太宽（原来取 ±2.0m）会把坡度读平。
    const hStbd = hAt(bC * 1.3, -bS * 1.3)
    const hPort = hAt(-bC * 1.3, bS * 1.3)
    const waveH = (hBow + hStern + hStbd + hPort) * 0.25
    // 0.92：贴近浪面浮着，只留 8% 的吃水让它看起来是「压在水里」而不是「浮在水上」。
    // 再叠一个 0.18s 的低通，把残余的短周期碎浪滤掉，只剩长涌浪的缓起伏。
    const heaveTarget = waveH * 0.92
    this.boatHeave = this.boatHeave ?? heaveTarget
    this.boatHeave += (heaveTarget - this.boatHeave) * (1 - Math.exp(-dt / 0.18))
    this.boat.group.position.set(
      this.boatPos.x,
      OCEAN.seaLevel + this.boatHeave,
      this.boatPos.z
    )
    this.boat.group.rotation.y = this.boatYaw
    // 同步船位给水体着色器（船舱位置不画水面）
    this.ocean.setBoatState(this.boatPos.x, this.boatPos.z, this.boatYaw)

    /* 姿态：用「弹簧 + 阻尼」模拟船体惯性。
     * 目标角 = 浪面坡度 + 升沉速度带来的倾斜；
     * 船不是被浪瞬间扳平的积木，所以让它带一点过冲再回摆，
     * 视觉上就是「左右摇晃」，而不是像电梯一样直上直下地跳。 */
    const rise = (waveH - (this.boatHeavePrev ?? waveH)) / Math.max(dt, 1e-3)
    this.boatHeavePrev = waveH
    /* 风暴增益：浪坡给的是「水面倾角」，但 1.4m 宽的小艇是被浪从侧面
     * 顶起来的，实际横倾远大于水面坡度。晴天增益 ~1.3（保持原来温和的
     * 摇晃），海啸逼近时给到 3.3 以上——30° 的横摇，舷沿几乎贴到水面，
     * 就是「船快被浪推翻」的观感。 */
    const storm = clamp(this.ocean.storm ?? 0, 0, 1)
    const rollK = (1.30 + 3.10 * storm) * gainMul
    const pitchK = (1.25 + 1.05 * storm) * gainMul
    /* 阵风：风暴里每隔几秒有一股横风从一侧压过来，船猛地歪一下再摆回去。
     * 只跟着浪坡摇是「规律」的，加了阵风才像随时会翻——玩家会下意识去扶舵。 */
    this.gustT = (this.gustT ?? rand(2.4, 4.6)) - dt
    if (this.gustT <= 0) {
      this.gustT = rand(2.6, 5.4) * (1.25 - storm * 0.55)
      this.gustDir = Math.random() < 0.5 ? -1 : 1
      this.gustK = 1
    }
    this.gustK = Math.max(0, (this.gustK ?? 0) - dt * 0.85)
    const gust = (this.gustK ?? 0) * storm * 0.20 * (this.gustDir ?? 1)
    const tRoll = clamp(Math.atan2(hStbd - hPort, 2.6) * rollK + rise * 0.05 + gust, -0.62, 0.62)
    const tPitch = clamp(-Math.atan2(hBow - hStern, 3.8) * pitchK - rise * 0.03, -0.46, 0.46)
    const sdt = Math.min(dt, 0.05)
    this.boatRollVel = (this.boatRollVel ?? 0) + (-34 * (this.boatRoll ?? 0) - 6.2 * (this.boatRollVel ?? 0) + 34 * tRoll) * sdt
    this.boatRoll = (this.boatRoll ?? 0) + this.boatRollVel * sdt
    this.boatPitchVel = (this.boatPitchVel ?? 0) + (-30 * (this.boatPitch ?? 0) - 6.6 * (this.boatPitchVel ?? 0) + 30 * tPitch) * sdt
    this.boatPitch = (this.boatPitch ?? 0) + this.boatPitchVel * sdt
    this.boat.group.rotation.x = this.boatPitch
    this.boat.group.rotation.z = this.boatRoll + strafe * 0.02

    /* 风暴里船砸进浪里 / 被顶起来时，舷侧会炸开一片水花，
     * 比单纯「船身摇」更能说明海况有多糟 */
    if (storm > 0.42) {
      this.stormSprayAcc = (this.stormSprayAcc ?? 0) + dt * (0.6 + storm * 2.2)
      if (this.stormSprayAcc >= 1) {
        this.stormSprayAcc = 0
        const side = this.boatRoll >= 0 ? 1 : -1
        const sx = bC * side * 0.85
        const sz = -bS * side * 0.85
        this.spawnParticle(
          new THREE.Vector3(
            this.boatPos.x + sx + rand(-0.2, 0.2),
            OCEAN.seaLevel + this.boatHeave + rand(0.05, 0.28),
            this.boatPos.z + sz + rand(-0.2, 0.2)
          ),
          rand(0.05, 0.13),
          rand(0.4, 0.85),
          this.splashMat,
          rand(0.5, 1.4)
        )
      }
    }
    return waveH
  }

  /** 检测玩家是否靠近岛上商店（靠近后 Tab 可打开购买/升级界面） */
  // ==================== 神秘海域（时光胶囊） ====================
  /** 玩家当前世界坐标（在船上是 boatPos，上岛是人物位置） */
  playerWorldPos() {
    return this.landed ? this.boat.player.position : this.boatPos
  }

  updateMystic(dt, t) {
    this.mystic.update(dt, t, this.camera)
    if (this.mermaidRealm) return

    if (this.mysticPromptCd > 0) this.mysticPromptCd -= dt
    if (this.mysticDeniedHint > 0) this.mysticDeniedHint -= dt

    // 消失动画进行中：只推进镜头与漩涡，不再判定距离
    if (this.enteringMystic) {
      this.updateMysticEnter(dt)
      return
    }

    const p = this.playerWorldPos()
    const dx = p.x - MYSTIC.x
    const dz = p.z - MYSTIC.z
    const d = Math.hypot(dx, dz)

    // 竞争模式：只有胜者才能开启；败者即使集齐渔具也仍被迷雾挡住
    const unlocked = this.state.capsule && (this.hooks.canUnlockMystic ? this.hooks.canUnlockMystic() !== false : true)
    if (!unlocked) {
      // ---------- 未解锁：迷雾挡路 ----------
      if (!this.landed && d < MYSTIC.r + 14) {
        const k = (MYSTIC.r + 14) / (d || 0.001)
        this.boatPos.x = MYSTIC.x + dx * k
        this.boatPos.z = MYSTIC.z + dz * k
        this.boatSpeed = Math.min(this.boatSpeed, 0.6)
        if (this.mysticDeniedHint <= 0) {
          this.mysticDeniedHint = 4.5
          this.hooks.onMysticLocked?.()
        }
      }
      return
    }

    // ---------- 已获得胶囊，尚未开启 ----------
    if (!this.state.mysticOpen) {
      if (!this.landed && d < MYSTIC.r + 14) {
        const k = (MYSTIC.r + 14) / (d || 0.001)
        this.boatPos.x = MYSTIC.x + dx * k
        this.boatPos.z = MYSTIC.z + dz * k
        this.boatSpeed = Math.min(this.boatSpeed, 0.6)
      }
      if (!this.landed && d < MYSTIC.promptR && !this.mysticPromptOpen && this.mysticPromptCd <= 0) {
        this.mysticPromptOpen = true
        this.boatSpeed = 0
        this.hooks.onMysticPrompt?.()
      }
      return
    }

    // ---------- 已开启：驶入漩涡 ----------
    if (!this.landed && d < MYSTIC.enterR) {
      // 联机互助：要等队友也靠近漩涡，两个人一起驶入
      if (this.hooks.canEnterMystic && !this.hooks.canEnterMystic()) {
        const k = (MYSTIC.enterR + 2.5) / (d || 0.001)
        this.boatPos.x = MYSTIC.x + dx * k
        this.boatPos.z = MYSTIC.z + dz * k
        this.boatSpeed = Math.min(this.boatSpeed, 0.8)
        this._mysticWaitHint = (this._mysticWaitHint ?? 0) - dt
        if (this._mysticWaitHint <= 0) {
          this._mysticWaitHint = 3
          this.hooks.onMysticWait?.()
        }
        return
      }
      this.startMysticEnter()
    }
  }

  /** 联机：队友替本端开启了神秘海域（由房主广播） */
  openMysticFromNet() {
    if (this.state.mysticOpen) return
    this.mysticPromptOpen = false
    this.state.mysticOpen = true
    this.mystic.open?.()
    this.setControlLock(false)
  }

  /** 联机互助：两位玩家都靠近漩涡后，重置提示冷却让引擎重新弹出确认框 */
  resetMysticPrompt() {
    if (this.state.mysticOpen || this.mysticPromptOpen) return
    this.mysticPromptCd = 0
  }

  /** 玩家在弹窗里选了「是」 */
  confirmOpenMystic() {
    this.mysticPromptOpen = false
    this.state.mysticOpen = true
    this.mystic.open()
    // 注意：开启漩涡不再停昼夜 / 海啸 —— 只有真的进了人鱼王国才停
    this.hooks.toast?.('🌀 迷雾正在散去……神秘海域开启了', 'success')
    this.hooks.shake?.()
  }

  /** 玩家在弹窗里选了「否」 */
  declineOpenMystic() {
    this.mysticPromptOpen = false
    this.mysticPromptCd = 25      // 25 秒内不再弹，避免一直骚扰
  }

  /**
   * 驶入漩涡：船和船上的人被水流撕开，一起卷进漩涡
   * 螺旋 5 圈 / 约 13 秒，转向与漩涡旋臂一致（屏幕上看是逆时针）
   */
  startMysticEnter() {
    if (this.enteringMystic) return
    this.enteringMystic = true
    this.enterT = 0
    // 记下「进隧道之前」的船位与朝向：从王国回来时原样还原到这里
    this._realmReturnPose = { x: this.boatPos.x, z: this.boatPos.z, yaw: this.boatYaw, capsule: true }
    this.boatSpeed = 0
    this.setControlLock(true)
    this.catchRingGroup.visible = false

    // ---- 船与人分离：把少女从船上摘下来交给场景（保留世界变换） ----
    if (this.boat.player.parent !== this.scene) this.scene.attach(this.boat.player)
    this.boat.player.visible = true
    this.boat.player.scale.setScalar(GIRL_SCALE)

    const girlWorld = new THREE.Vector3()
    this.boat.player.getWorldPosition(girlWorld)
    // 漩涡正面的朝向：以进场时的机位为准，整段过场都用这条轴
    const faceYaw = Math.atan2(this.camera.position.x - MYSTIC.x, this.camera.position.z - MYSTIC.z)
    this.cine = {
      a0: faceYaw + 2.2,
      rad0: 11,                       // 螺旋起始半径
      cam0: this.camera.position.clone(),
      look0: new THREE.Vector3(this.boatPos.x, 1.4, this.boatPos.z),
      boat0: this.boat.group.position.clone(),
      girl0: girlWorld,
      faceYaw,
    }
    // 时空隧道 / 雾罩登场
    this.mystic.vortexBoost = 1
    this.mystic.vortexFade = 1
    this.mystic.beginTunnel()
    this.mystic.setSpinScale(1.6)
    // 隧道里雾罩会把整船刷成白剪影：切到过场材质（保持木色）
    this.boat.setCinematic?.(true)
    this.hooks.onMysticEnterStart?.()
    this.hooks.shake?.()
  }

  updateMysticEnter(dt) {
    const c = this.cine || (this.cine = {
      a0: 0, rad0: 11, cam0: this.camera.position.clone(), look0: this.boatPos.clone(),
      boat0: this.boatPos.clone(), girl0: this.boatPos.clone(), faceYaw: 0,
    })
    this.enterT += dt
    const p = clamp(this.enterT / MYSTIC_ENTER_T, 0, 1)

    const yaw = c.faceYaw
    const ux = Math.cos(yaw)
    const uz = -Math.sin(yaw)
    const nx = Math.sin(yaw)
    const nz = Math.cos(yaw)

    // ---- 螺旋前进：一边绕隧道轴转、一边向深处飞，半径越收越小 ----
    const dive = clamp((p - 0.07) / 0.85, 0, 1)
    const fly = Math.pow(dive, 1.75)
    const ang = c.a0 + Math.PI * 2 * TUNNEL.turns * Math.pow(dive, 0.95)
    const rad = 1.8 + (c.rad0 - 1.8) * Math.pow(1 - dive, 1.4)
    const cz = 6 - fly * TUNNEL.len * 0.93   // 起步就在洞口边，很快扎进去
    const ex = MYSTIC.x + ux * Math.cos(ang) * rad + nx * cz
    const ey = MYSTIC.vortexY + Math.sin(ang) * rad * TUNNEL.sy * 0.45
    const ez = MYSTIC.z + uz * Math.cos(ang) * rad + nz * cz

    // ---- 视线：严格平行隧道轴 → 漩涡盘心与隧道消失点永远钉在画面正中 ----
    // 镜头绕轴公转、再由 rotateZ 滚转，都是绕着这个中心转，中心本身不动。
    const lookD = 240
    const tx = ex - nx * lookD
    const ty = ey
    const tz = ez - nz * lookD

    // ---- 镜头：从原机位接到少女的眼睛（第一视角），之后一路螺旋前进 ----
    const w0 = clamp(p / 0.09, 0, 1)
    const cw = w0 * w0 * (3 - 2 * w0)
    if (!this._lookTmp) this._lookTmp = new THREE.Vector3()
    this.camera.position.set(
      c.cam0.x + (ex - c.cam0.x) * cw,
      c.cam0.y + (ey - c.cam0.y) * cw,
      c.cam0.z + (ez - c.cam0.z) * cw
    )
    this._lookTmp.set(
      c.look0.x + (tx - c.look0.x) * cw,
      c.look0.y + (ty - c.look0.y) * cw,
      c.look0.z + (tz - c.look0.z) * cw
    )
    this.camera.up.set(0, 1, 0)
    this.camera.lookAt(this._lookTmp)
    // 画面翻滚：绕视线轴自转，中心不动，但整个漩涡在转（保留旋转效果）
    this.camera.rotateZ(((ang - c.a0) * 0.9 + p * 1.2) * cw)
    this.ocean.setCameraPos(this.camera.position)

    // ---- 少女：被托着卷进隧道（镜头贴到眼睛之后就看不见她了）----
    const pl = this.boat.player
    pl.position.set(ex, ey - GIRL_EYE, ez)
    pl.rotation.set(Math.sin(p * 6) * 0.3, -(ang + Math.PI / 2), Math.sin(p * 10) * 0.42)
    pl.scale.setScalar(GIRL_SCALE)
    pl.visible = cw < 0.9

    // ---- 船：在斜前方的水流里翻滚着被卷进隧道中心 ----
    const su0 = clamp(p / 0.10, 0, 1)
    const su = su0 * su0 * (3 - 2 * su0)
    const ba = ang - 1.12
    const brad = rad * 0.62 + 0.9
    const bcz = cz - 16 - 14 * dive
    const bx0 = MYSTIC.x + ux * Math.cos(ba) * brad + nx * bcz
    const by0 = MYSTIC.vortexY + Math.sin(ba) * brad * TUNNEL.sy * 0.9 - 1.5
    const bz0 = MYSTIC.z + uz * Math.cos(ba) * brad + nz * bcz
    const g = this.boat.group
    g.position.set(
      c.boat0.x + (bx0 - c.boat0.x) * su,
      c.boat0.y + (by0 - c.boat0.y) * su,
      c.boat0.z + (bz0 - c.boat0.z) * su
    )
    g.rotation.y += dt * (2.2 + 6.5 * p)
    g.rotation.z = Math.sin(p * 22) * 0.6 * (0.25 + p)
    g.rotation.x = Math.cos(p * 17) * 0.4 * (0.2 + p)
    g.scale.setScalar(Math.max(0.02, (1 - p * 0.5) * (1 - clamp((p - 0.72) / 0.18, 0, 1))))

    // ---- 漩涡：先是「眼前巨大的漩涡」，进隧道后淡出 ----
    this.mystic.vortexBoost = 1 + 2.1 * clamp(p / 0.16, 0, 1)
    this.mystic.vortexFade = p < 0.10 ? 1 : Math.max(0, 1 - (p - 0.10) / 0.26)
    this.mystic.setSpinScale(1 + 1.5 * (1 - p))
    this.mystic.vortexUniforms.uOpen.value = Math.min(1.12, this.mystic.vortexUniforms.uOpen.value + dt * 1.6)

    // ---- 隧道内壁 / 雾罩 / 隧道里的雾团 ----
    this.mystic.updateTunnel(dt, p, this.camera.position, yaw)

    // ---- 走完全程：进入人鱼王国 ----
    if (p >= 1 && !this.mermaidRealm) {
      this.mermaidRealm = true
      this._realmViaHotkey = false   // 走隧道进来：离开时要按正常流程复位船的位置
      this.boat.setCinematic?.(false)
      this.boat.group.visible = false
      pl.visible = false
      this.enteringMystic = false
      this.enterRealm()
      this.hooks.onMermaidRealm?.()
    }
  }

  /* ------------------------------------------------------------
   *  隐藏快捷键：Ctrl + `（或 Ctrl + Shift + 1）在捕鱼世界 ⇄ 人鱼王国之间切换。
   *  1. 进王国 = 直接落到出生岛，界面和走完隧道那次一样（开场对白 → 技能卡）；
   *  2. 只是「跳过去看」，不碰时空胶囊 / 时空隧道的解锁状态；
   *  3. 再按一次 = 回捕鱼世界，金币、钥匙碎片、已拾取的珠宝全部保留。
   *  任何界面下都能用，线上同样生效。
   * ---------------------------------------------------------- */
  toggleRealmShortcut() {
    if (this.mermaidRealm) this.shortcutExitRealm()
    else this.shortcutEnterRealm()
  }

  shortcutEnterRealm() {
    this.leaveInterior()
    this.setInteraction('')
    if (this.hooks.shopIsOpen?.()) this.hooks.closeShop?.()
    if (!this.boat) return
    // 记下当前位置：回来时若没被迷雾挡在反侧，就原样回到这里
    this._realmReturnPose = { x: this.boatPos.x, z: this.boatPos.z, yaw: this.boatYaw, capsule: false }
    this.enteringMystic = false          // 不启动漩涡过场，也就不会顺带开隧道
    this.mermaidRealm = true
    this._realmViaHotkey = true
    this.boat.setCinematic?.(false)
    this.boat.group.visible = false
    if (this.boat.player) this.boat.player.visible = false
    if (!this.kingdom) {
      this.enterRealm()                  // 首次：建场景 + 播开场对白
    } else {
      // keepProgress = true：只回出生点，不清碎片 / 钥匙 / 已捡的珠宝
      this.kingdom.reset(true)
      this.kingdom.startDialogue(DIALOGUE_INTRO, 'intro')
    }
    this.hooks.onMermaidRealm?.()
  }

  shortcutExitRealm() {
    // 如果是走隧道正经进来的，回去时按原流程复位船；快捷键进来的只做最小还原
    if (this._realmViaHotkey !== true) {
      this.returnFromMermaid()
      this.hooks.onRealmExitKeepProgress?.()
      return
    }
    this.mermaidRealm = false
    if (this.renderPass) {
      this.renderPass.scene = this.scene
      this.renderPass.camera = this.camera
    }
    if (this.boat) {
      this.boat.group.visible = true
      if (this.boat.player) this.boat.player.visible = true
    }
    // 船放回海面：正面朝着家，不用绕过迷雾
    this.placeBoatOnRealmReturn()
    // 船的位置、昼夜、海面状态都不动，捕鱼玩法完全不打断
    this.hooks.onRealmExitKeepProgress?.()
  }

  /* ------------------------------------------------------------
   *  人鱼王国：首次进入时创建场景（主角模型交给它克隆），
   *  之后每次进入只重置状态，不重复构建。
   * ---------------------------------------------------------- */
  enterRealm() {
    if (!this.kingdom) {
      // 先把船上的角色切回站立姿态，再交给王国克隆，这样克隆出来的姿势是干净的
      this.boat.setRun?.(false)
      const hero = this.boat.getHero?.()
      this.kingdom = new MermaidKingdom(hero?.root || null)
      this.kingdom.hooks = {
        onDialogue: (d) => this.hooks.onKingdomDialogue?.(d),
        onSkillCard: (v) => this.hooks.onSkillCard?.(v),
        onHint: (s) => this.hooks.onKingdomHint?.(s),
        onPickup: (p) => this.hooks.onJewelPickup?.(p),
        onFragments: (n, tt) => this.hooks.onJewelFragments?.(n, tt),
        onKeyReady: () => this.hooks.onKeyReady?.(),
        onRescueStart: () => this.hooks.onRescueStart?.(),
        onReward: (reward) => this.hooks.onRealmReward?.(reward),
        onRescueDone: () => this.hooks.onRescueDone?.(),
        onDive: () => this.hooks.onDive?.(),
        onPhase: (p) => this.hooks.onRealmPhase?.(p),
      }
      this.resizeKingdom()
      // 王国自己的材质也吃一遍物体着色器（沙、石、金、玻璃各有一套细节）
      this.kingdom.startDialogue(DIALOGUE_INTRO, 'intro')
    } else {
      this.kingdom.reset()
      this.kingdom.startDialogue(DIALOGUE_INTRO, 'intro')
    }
  }

  resizeKingdom() {
    if (!this.kingdom) return
    const w = this.canvas.clientWidth || window.innerWidth || 1
    const h = this.canvas.clientHeight || window.innerHeight || 1
    this.kingdom.camera.aspect = w / h
    this.kingdom.camera.updateProjectionMatrix()
  }

  /** 从人鱼王国回到海面：船与人都回到神秘海域外侧 */
  returnFromMermaid() {
    this.mermaidRealm = false
    this.enteringMystic = false
    this.enterT = 0
    // 渲染管线切回海面场景
    if (this.renderPass) {
      this.renderPass.scene = this.scene
      this.renderPass.camera = this.camera
    }
    // 回到海面：长昼立刻结束，昼夜与海啸恢复运转
    this.endMysticLull()
    this.mystic.endTunnel()
    this.boat.setCinematic?.(false)
    // 人接回船上
    if (this.boat.player.parent !== this.boat.group) {
      if (this.boat.player.parent) this.boat.player.parent.remove(this.boat.player)
      this.boat.group.add(this.boat.player)
    }
    this.boat.player.position.copy(this.playerOnBoardPos)
    this.boat.player.rotation.set(0, 0, 0)
    this.boat.player.scale.setScalar(GIRL_SCALE)
    this.boat.player.visible = true
    this.boat.group.visible = true
    this.boat.group.scale.setScalar(1)
    this.boat.group.rotation.set(0, 0, 0)
    // 船放回海面：胶囊进来的回到进隧道前的位置，其余落到迷雾正面（朝着家）
    this.placeBoatOnRealmReturn()
    this.setControlLock(false)
  }

  /**
   * 「从人鱼王国回来」时船停在哪：
   *  1. 走时光胶囊隧道进去的 —— 原样回到进隧道之前那一刻的船位与朝向；
   *  2. 快捷键进去的 —— 原来位置正常就回原位；若被迷雾圈挡在「家的反侧」，
   *     就挪到迷雾正面（靠家这一侧、圈外一点），抬头正对着家，不用绕圈子；
   *  3. 没有记录 —— 同样落到迷雾正面。
   */
  realmReturnPose() {
    const home = this.ocean.home?.center
    const hx = home ? home.x : -118
    const hz = home ? home.z : -34
    const dx = hx - MYSTIC.x
    const dz = hz - MYSTIC.z
    const len = Math.hypot(dx, dz) || 1
    const ux = dx / len
    const uz = dz / len
    // 迷雾正面：从迷雾中心朝家的方向退到圈外，船头正对着家
    // 注意朝向约定：相机在 look + (sin(yaw), cos(yaw)) 一侧，所以「看向 u」= atan2(-ux, -uz)
    const front = {
      x: MYSTIC.x + ux * (MYSTIC.r + 14),
      z: MYSTIC.z + uz * (MYSTIC.r + 14),
      yaw: Math.atan2(-ux, -uz),
      snapped: true,
    }
    const saved = this._realmReturnPose
    if (saved && saved.capsule) return { x: saved.x, z: saved.z, yaw: saved.yaw, snapped: false }
    if (!saved) return front
    // 家在反方向（投影为负）= 站在迷雾背后；贴着迷雾圈也算被挡
    const rel = (saved.x - MYSTIC.x) * ux + (saved.z - MYSTIC.z) * uz
    const dist = Math.hypot(saved.x - MYSTIC.x, saved.z - MYSTIC.z)
    if (rel < 0 || dist < MYSTIC.r + 8) return front
    return { x: saved.x, z: saved.z, yaw: saved.yaw, snapped: false }
  }

  placeBoatOnRealmReturn() {
    const pose = this.realmReturnPose()
    this.boatPos.set(pose.x, 0, pose.z)
    this.boat.group.position.set(pose.x, OCEAN.seaLevel, pose.z)
    this.boat.group.rotation.set(0, pose.yaw, 0)
    this.boatYaw = pose.yaw
    this.boatSpeed = 0
    this.camYaw = pose.yaw
    // 被挪到迷雾正面时，顺手把视角压平一点，让远处的家露在海平线上（不然俯视角度只看得见脚下水面）
    if (pose.snapped) this.camPitch = 0.5
  }

  setInteraction(action) {
    if (this.interaction === action) return
    this.interaction = action
    this.hooks.onInteraction?.(action)
  }

  updateShopProximity() {
    let action = ''
    const p = this.boat.player.position
    if (this.interior) action = this.interior.interactionAt(p)
    else if (this.landed && !this.dying && !this.mermaidRealm && !this.enteringMystic) {
      const home = this.ocean.home, shop = this.ocean.shopBox
      if (this.landedIsland === 'shop' && shop) {
        const dist = shop.z - shop.hd - p.z
        if (Math.abs(p.x - shop.x) <= 2.9 && dist >= -.1 && dist <= 4.2) action = 'enter-shop'
      } else if (this.landedIsland === 'home' && home) {
        const local = home.toLocal(p.x, p.z), door = home.doorLocal
        if (Math.abs(local.x-door.x) <= 2.75 && local.z <= door.z+.4 && local.z >= door.z-3.6) action = 'enter-home'
      }
    }
    this.setInteraction(action)
  }

  enterInterior() {
    if (this.interior || !this.landed || this.controlLocked) return
    this.updateShopProximity()
    if (!['enter-shop','enter-home'].includes(this.interaction)) return
    const kind = this.landedIsland, player = this.boat.player
    const room = new IslandInterior(kind, this.camera.aspect, this.state.furniture)
    this.outdoorPose = { parent: player.parent, position: player.position.clone(), rotation: player.rotation.clone(), visible: player.visible }
    this.releaseControls()
    this.interior = room
    this.use = null
    this.useReturn = null
    this.useHintShown = ''
    room.scene.add(player)
    player.visible = true
    player.position.set(0, .66, 3.97)
    player.rotation.set(0, Math.PI, 0)
    this.boat.setRun?.(false)
    room.frame(player.position)
    this.renderPass.scene = room.scene
    this.renderPass.camera = room.camera
    this.hooks.onRoom?.(kind)
    this.updateShopProximity()
  }

  leaveInterior() {
    if (!this.interior) return
    if (this.use) this.standFromFurniture()
    this.detachRemoteAvatar()
    this.useHintShown = ''
    this.hooks.onUsePrompt?.('')
    const player = this.boat.player, saved = this.outdoorPose
    saved.parent.add(player)
    player.position.copy(saved.position)
    player.rotation.copy(saved.rotation)
    player.visible = saved.visible
    this.boat.setRun?.(false)
    this.interior.dispose()
    this.interior = this.outdoorPose = null
    this.renderPass.scene = this.scene
    this.renderPass.camera = this.camera
    this.releaseControls()
    this.hooks.closeShop?.()
    this.hooks.onRoom?.('')
    this.updateShopProximity()
  }

  // ==================== 室内家具互动（E 键坐下 / 躺下） ====================
  toggleFurnitureUse() {
    const room = this.interior
    if (!room || room.kind !== 'home' || this.dying || this.controlLocked) return
    if (this.use) { this.standFromFurniture(); return }
    const spot = room.useSpotAt?.(this.boat.player.position, this.remoteInterior)
    if (!spot) return
    const player = this.boat.player
    this.use = { act: spot.act, aid: spot.aid, slot: spot.slot }
    this.useYaw = spot.yaw || 0
    this.useReturn = { x: player.position.x, z: player.position.z, yaw: player.rotation.y }
    this.applyUsePose(this.boat, spot)
    this.hooks.toast?.(spot.act === 'lie' ? '🛏️ 躺下休息（按 E 起身）' : '🪑 坐下休息（按 E 起身）', 'info')
    this.updateUsePrompt(room)
  }

  /** 从家具上起身：回到按 E 之前的站位（那里一定是空地） */
  standFromFurniture() {
    if (!this.use) return
    this.use = null
    const player = this.boat.player, back = this.useReturn
    if (back) {
      player.position.set(back.x, .66, back.z)
      player.rotation.set(0, back.yaw, 0)
    }
    this.useReturn = null
    this.boat.setPose?.('idle')
    this.boat.setRun?.(false)
    this.updateUsePrompt(this.interior)
  }

  /** 把角色摆到座位 / 床位上：坐着朝向家具正面，躺下时头朝枕头、面朝上 */
  applyUsePose(boat, spot) {
    const player = boat.player
    player.position.set(spot.x, spot.y, spot.z)
    if (spot.act === 'lie') {
      const qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), spot.yaw || 0)
      const qx = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2)
      player.quaternion.copy(qy.multiply(qx))
    } else {
      player.rotation.set(0, spot.yaw || 0, 0)
    }
    boat.setPose?.(spot.act)
  }

  updateUsePrompt(room) {
    let hint = ''
    if (room && room.kind === 'home' && !this.dying) {
      if (this.use) hint = this.use.act === 'lie' ? '起床' : '起身'
      else hint = room.useSpotAt?.(this.boat.player.position, this.remoteInterior)?.label || ''
    }
    if (hint !== this.useHintShown) {
      this.useHintShown = hint
      this.hooks.onUsePrompt?.(hint)
    }
  }

  /** 供联机同步：本地角色当前是否在室内、在哪个房间、坐标朝向与家具姿势 */
  localInteriorPose() {
    const room = this.interior
    if (!room) return null
    const p = this.boat.player.position
    return {
      kind: room.kind,
      x: p.x, z: p.z,
      yaw: this.use ? this.useYaw : (this.boat.player.rotation.y || 0),
      act: this.use?.act || '',
      aid: this.use?.aid || '',
      slot: this.use?.slot || 0,
    }
  }

  /** 上岛：船自动停靠到沙滩边缘（海边），人物下船步行 */
  landOnIsland(isl = null) {
    const island = isl || (this.islands ? this.islands[0] : null)
    if (island) {
      this.islandCenter.copy(island.center)
      this.islandRadius = island.r
      this.landedIsland = island.key
    }
    this.landed = true
    this.boatSpeed = 0
    // 方向：从船指向岛心
    const toIsland = new THREE.Vector3(
      this.islandCenter.x - this.boatPos.x,
      0,
      this.islandCenter.z - this.boatPos.z
    )
    const dist = toIsland.length()
    toIsland.normalize()
    // 船过于深入岛内时，径向推回沙滩边缘（保持进入侧停靠）
    if (dist < this.islandRadius - 10) {
      this.boatPos.set(
        this.islandCenter.x - toIsland.x * (this.islandRadius + 2),
        0,
        this.islandCenter.z - toIsland.z * (this.islandRadius + 2)
      )
    }
    const waveH = this.ocean.getWaveHeight(this.boatPos.x, this.boatPos.z, this.simTime)
    this.boatHeave = waveH * 0.92
    this.boat.group.position.set(
      this.boatPos.x,
      OCEAN.seaLevel + this.boatHeave,
      this.boatPos.z
    )
    this.boat.group.rotation.y = this.boatYaw
    this.playerOnBoardPos = this.boat.player.position.clone()
    // 人物从船位移到沙滩上（朝岛心方向走 6m，深入沙滩）
    this.boat.group.remove(this.boat.player)
    this.scene.add(this.boat.player)
    const landX = this.boatPos.x + toIsland.x * 6
    const landZ = this.boatPos.z + toIsland.z * 6
    const landG = this.ocean.groundY ? this.ocean.groundY(landX, landZ) : null
    this.playerGroundY = (landG == null ? OCEAN.seaLevel + 0.14 : landG) + PLAYER_FOOT_H
    this.boat.player.position.set(landX, this.playerGroundY, landZ)
    this.boat.player.rotation.y = Math.atan2(toIsland.x, toIsland.z)
    this.followTarget.copy(this.boat.player.position)
    // 上岛后立即切换第一人称视角
    this.firstPerson = true
    this.camPitch = 0.1
    this.camDist = Math.max(this.camDist, 6)
    if (this.landedIsland === 'home') {
      this.hooks.toast('🏠 回到家了（WASD 走路，Tab 切换视角）', 'info')
    } else {
      this.hooks.toast('到达商店岛，已下船步行（第一人称视角，Tab 切换第三人称）', 'info')
    }
  }

  /** 岛上步行：WASD 控制人物，靠近船自动上船 */
  updateWalk(dt, t) {
    // 停在岸边的船也要随浪起伏：海上已经翻起大浪时，镜头里那条船
    // 一动不动会非常出戏（海啸预警期间玩家多半已经在岛上）
    this.rideWaves(dt, t, 0.9, 0)
    const prevWX = this.boat.player.position.x
    const prevWZ = this.boat.player.position.z
    const cYaw = this.camYaw
    let mx = 0
    let mz = 0
    if (this.keys.has('w')) { mx += -Math.sin(cYaw); mz += -Math.cos(cYaw) }
    if (this.keys.has('s')) { mx += Math.sin(cYaw); mz += Math.cos(cYaw) }
    if (this.keys.has('d')) { mx += Math.cos(cYaw); mz += -Math.sin(cYaw) }
    if (this.keys.has('a')) { mx += -Math.cos(cYaw); mz += Math.sin(cYaw) }
    const moving = mx !== 0 || mz !== 0
    // Shift 加速跑
    const sprint = this.keys.has('shift')
    const speed = sprint ? 6.6 : 3.0
    if (moving) {
      const len = Math.hypot(mx, mz)
      this.boat.player.position.x += (mx / len) * speed * dt
      this.boat.player.position.z += (mz / len) * speed * dt
      const targetYaw = Math.atan2(mx, mz)
      let dy = targetYaw - this.boat.player.rotation.y
      while (dy > Math.PI) dy -= Math.PI * 2
      while (dy < -Math.PI) dy += Math.PI * 2
      this.boat.player.rotation.y += dy * Math.min(1, 8 * dt)
    }
    // 走路动画：外部模型自带跑步动作，岛上移动时播放；没有模型时用旧的弹跳
    const heroReady = this.boat.isHeroReady ? this.boat.isHeroReady() : false
    this.walkPhase += dt * (heroReady ? 0 : moving ? (sprint ? 15 : 9) : 0)
    this.boat.player.rotation.z = heroReady ? 0 : moving ? Math.sin(this.walkPhase) * 0.05 : 0
    if (this.boat.setRun) this.boat.setRun(moving, sprint ? 1.4 : 0.9)
    // 限制在岛内（沙滩范围内，可走到海边船旁）
    const dd = Math.hypot(
      this.boat.player.position.x - this.islandCenter.x,
      this.boat.player.position.z - this.islandCenter.z
    )
    if (dd > this.islandRadius + 2) {
      const k = (this.islandRadius + 2) / dd
      this.boat.player.position.x = this.islandCenter.x + (this.boat.player.position.x - this.islandCenter.x) * k
      this.boat.player.position.z = this.islandCenter.z + (this.boat.player.position.z - this.islandCenter.z) * k
    }
    // 商店别墅是实心建筑：人物撞上去会被挡住，不会穿墙
    const sb = this.ocean.shopBox
    if (sb && this.landedIsland === 'shop') {
      const p = this.boat.player.position
      const block = (x,z,hw,hd) => {
        const dx = p.x - x, dz = p.z - z
        if (Math.abs(dx) >= hw || Math.abs(dz) >= hd) return
        if (hw - Math.abs(dx) < hd - Math.abs(dz)) p.x = x + Math.sign(dx || 1)*hw
        else p.z = z + Math.sign(dz || 1)*hd
      }
      for (const [x,z,w,d] of sb.obstacles || []) block(sb.x+x, sb.z+z, w,d)
      block(sb.x,sb.z,sb.hw,sb.hd)
    }
    // 自家别墅同样是实心建筑
    const home = this.ocean.home
    if (home && this.landedIsland === 'home') {
      const halfW = home.houseBoxLocal.hw
      const halfD = home.houseBoxLocal.hd
      // 房子是旋转过的，先换算到岛内局部坐标
      const lp = home.toLocal(this.boat.player.position.x, this.boat.player.position.z)
      const dx = lp.x - home.houseBoxLocal.x
      const dz = lp.z - home.houseBoxLocal.z
      if (Math.abs(dx) < halfW && Math.abs(dz) < halfD) {
        const ox = halfW - Math.abs(dx)
        const oz = halfD - Math.abs(dz)
        let nlx = lp.x
        let nlz = lp.z
        // 碰撞盒已经包含人物半径；沿墙滑动时不要每帧弹回 30 厘米。
        if (ox < oz) nlx = home.houseBoxLocal.x + Math.sign(dx || 1) * halfW
        else nlz = home.houseBoxLocal.z + Math.sign(dz || 1) * halfD
        const wp = home.toWorld(nlx, nlz)
        this.boat.player.position.x = wp.x
        this.boat.player.position.z = wp.z
      }
    }
    // 家岛：椰树、廊柱和闭合围栏。唯一出口是临海的感应门。
    if (home && this.landedIsland === 'home') {
      const lp = home.toLocal(this.boat.player.position.x, this.boat.player.position.z)
      const lq = home.toLocal(prevWX, prevWZ)
      const corrected = { ...lp }
      home.pushOut(corrected)
      let nlx = corrected.x
      let nlz = corrected.z
      for (const w of home.yardWalls) {
        const cur = w.axis === 'x' ? nlx : nlz
        const old = w.axis === 'x' ? lq.x : lq.z
        if ((old - w.at) * (cur - w.at) > 0) continue          // 没有穿越这堵墙
        const t01 = (w.at - old) / ((cur - old) || 1e-6)
        const crossOther = (w.axis === 'x' ? lq.z : lq.x) + ((w.axis === 'x' ? nlz : nlx) - (w.axis === 'x' ? lq.z : lq.x)) * t01
        // 关键：只在这段栅栏实际覆盖的范围内才挡人。
        // 否则栅栏线会无限延伸成一堵横贯全岛的隐形墙，房子周围到处走不通。
        const lo = Math.min(w.from, w.to) - 0.2
        const hi = Math.max(w.from, w.to) + 0.2
        if (crossOther < lo || crossOther > hi) continue
        let pass = false
        if (w.gate) {
          // 门板打开的实际宽度减掉角色半径，未完全打开时也能从中间进出。
          pass = home.canCrossGate(crossOther)
        }
        if (!pass) {
          // 撞墙：退回到墙面外 0.25m
          const back = (old > w.at ? 1 : -1) * 0.25
          if (w.axis === 'x') nlx = w.at + back
          else nlz = w.at + back
        }
      }
      if (nlx !== lp.x || nlz !== lp.z) {
        const wp = home.toWorld(nlx, nlz)
        this.boat.player.position.x = wp.x
        this.boat.player.position.z = wp.z
      }
    }
    // 栅栏门感应需要知道玩家位置
    this.ocean.setHomePlayerPos(this.boat.player.position.x, this.boat.player.position.z)

    // 碰撞修正后再取脚下高度，避免隔着廊柱或墙踩上高一级台阶。
    const pos = this.boat.player.position
    const gY = this.ocean.groundY?.(pos.x, pos.z) ?? (OCEAN.seaLevel + 0.14)
    const aimY = gY + PLAYER_FOOT_H
    const steppingUp = this.landedIsland === 'home' && aimY > this.playerGroundY && gY > .31
    this.playerGroundY = this.playerGroundY == null || steppingUp
      ? aimY
      : this.playerGroundY + (aimY - this.playerGroundY) * Math.min(1, dt * 10)
    const bounce = heroReady ? 0 : moving ? Math.abs(Math.sin(this.walkPhase)) * (sprint ? 0.11 : 0.07) : 0
    pos.y = this.playerGroundY + bounce
    this.followTarget.copy(this.boat.player.position)

    // 回船检测：靠近船 → 上船恢复航行
    const dBack = Math.hypot(
      this.boat.player.position.x - this.boatPos.x,
      this.boat.player.position.z - this.boatPos.z
    )
    if (dBack < 4) {
      this.scene.remove(this.boat.player)
      this.boat.group.add(this.boat.player)
      this.boat.player.position.copy(this.playerOnBoardPos)
      this.boat.player.rotation.set(0, 0, 0)
      if (this.boat.setRun) this.boat.setRun(false)
      this.landed = false
      this.landedIsland = null
      this.firstPerson = false
      this.playerGroundY = null
      this.camPitch = 0.82
      // 上船后把船推离沙滩边缘，避免立即再次触发下船
      const away = new THREE.Vector3(
        this.boatPos.x - this.islandCenter.x,
        0,
        this.boatPos.z - this.islandCenter.z
      )
      const ad = away.length()
      if (ad < this.islandRadius + 4) {
        away.normalize()
        this.boatPos.set(
          this.islandCenter.x + away.x * (this.islandRadius + 4),
          0,
          this.islandCenter.z + away.z * (this.islandRadius + 4)
        )
        this.boat.group.position.set(this.boatPos.x, this.boat.group.position.y, this.boatPos.z)
      }
      this.followTarget.copy(this.boatPos)
      this.hooks.toast('已回到船上，可驾船驶离小岛', 'info')
    }
  }

  /**
   * 尾迹泡沫材质：和海水共用「船体投影剪裁」。
   * 泡沫贴片是一直躺在水面上、随时间放大外扩的透明面片，
   * 不剪掉的话会自动长到船身上，看起来就像船身也有水痕。
   */
  makeWakeMaterial(map, opacity) {
    const cut = this.ocean.boatCut
    const mat = new THREE.MeshBasicMaterial({
      map,
      color: 0xf4fdff,
      transparent: true,
      opacity,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uBoatPos = cut.uBoatPos
      shader.uniforms.uBoatRot = cut.uBoatRot
      shader.uniforms.uBoatHalf = cut.uBoatHalf
      shader.uniforms.uBoatProfile = cut.uBoatProfile
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWakeW;')
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvWakeW = (modelMatrix * vec4(transformed, 1.0)).xyz;'
        )
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vWakeW;\n${BOAT_CUT_GLSL}`)
        .replace('void main() {', 'void main() {\n  if (inBoatFootprint(vWakeW.xz)) discard;')
    }
    mat.customProgramCacheKey = () => 'wake-cut-v1'
    return mat
  }

  /** 船行尾迹：螺旋桨冲刷 + 两侧 V 形浪迹 + 船首破浪（让海面留下明显的行驶痕迹） */
  spawnWake() {
    const now = this.simTime
    const mvx = Math.sin(this.boatYaw)
    const mvz = Math.cos(this.boatYaw)
    const sx = -mvz
    const sz = mvx
    // 泡沫片最高只能贴到「船自身的水线」，否则船压进浪里时，
    // 尾迹平面会高过舷沿，从透视上盖到船身/船舱上（看起来像船身也有水痕）。
    const ceiling = OCEAN.seaLevel + (this.boatHeave ?? 0) + 0.02

    /**
     * @param {number} drift 垂直于航向的漂移速度（正=向右舷外扩），
     *   两条 V 形浪迹靠它随时间向外张开，否则尾迹只是一条直线上的白团。
     */
    const addQuad = (px, pz, size, rot, opacity, stretch, drift = 0, streak = true) => {
      const quad = new THREE.Mesh(
        this.foamGeometry,
        this.makeWakeMaterial(streak ? this.wakeTex : this.foamTex, opacity)
      )
      // 每片按自己所在位置的水高贴面，再压到船的水线以下
      const y = Math.min(OCEAN.seaLevel + this.ocean.getWaveHeight(px, pz, now) + 0.03, ceiling)
      quad.rotation.set(-Math.PI / 2, 0, rot)
      quad.position.set(px, y, pz)
      quad.renderOrder = 7
      quad.scale.set(size * stretch, size, 1)
      this.scene.add(quad)
      this.wakeRipples.push({
        mesh: quad,
        life: 0,
        max: rand(1.9, 2.8),
        baseSize: size,
        stretch,
        baseOpacity: opacity,
        dx: sx * drift,
        dz: sz * drift,
      })
    }

    // 螺旋桨冲刷（船尾正中：小而密，形成一条连续的翻白带）
    // 贴图长边要沿航向：平面先绕 X 摊平后，长边与世界 X 的夹角是 (yaw - 90°)
    // 注意：船尾板在 -2.6m，尾迹必须从尾板之后才开始，否则会飘在船舱里
    const streakRot = this.boatYaw - Math.PI / 2
    addQuad(
      this.boatPos.x - mvx * 3.0,
      this.boatPos.z - mvz * 3.0,
      rand(0.7, 0.95), streakRot, 0.6, 2.1, 0, true
    )
    // 两侧 V 形尾迹：起点贴着船尾两舷，随时间向两舷外扩
    for (const s of [1, -1]) {
      addQuad(
        this.boatPos.x - mvx * 3.0 + sx * 1.05 * s,
        this.boatPos.z - mvz * 3.0 + sz * 1.05 * s,
        rand(0.5, 0.75),
        streakRot + s * 0.26 + rand(-0.05, 0.05),
        0.55, 2.2,
        s * rand(2.1, 2.8), true
      )
    }
    // 船首破浪（高速时两舷溅白）
    if (this.boatSpeed > 4) {
      for (const s of [1, -1]) {
        addQuad(
          this.boatPos.x + mvx * 2.3 + sx * 0.85 * s,
          this.boatPos.z + mvz * 2.3 + sz * 0.85 * s,
          rand(0.45, 0.7),
          streakRot + s * 0.85,
          0.42, 2.0,
          s * rand(0.5, 0.9), true
        )
      }
    }
  }

  updateWake(dt) {
    for (let i = this.wakeRipples.length - 1; i >= 0; i--) {
      const w = this.wakeRipples[i]
      w.life += dt
      const k = w.life / w.max
      const s = w.baseSize * (1 + k * 1.5)
      w.mesh.scale.set(s * (w.stretch ?? 1), s, 1)
      // 向外张开：形成 V 形尾迹
      if (w.dx || w.dz) {
        w.mesh.position.x += w.dx * dt
        w.mesh.position.z += w.dz * dt
      }
      w.mesh.material.opacity = (w.baseOpacity ?? 0.62) * (1 - k) * (1 - k)
      if (k >= 1) {
        this.scene.remove(w.mesh)
        w.mesh.material.dispose()
        this.wakeRipples.splice(i, 1)
      }
    }
  }

  updateCamera(dt) {
    // 过场与人鱼王国期间由过场/画面接管镜头
    if (this.enteringMystic || this.mermaidRealm) return
    // 第一人称：相机置于人物眼睛处，视角跟随 camYaw/camPitch
    if (this.firstPerson && this.landed) {
      const p = this.boat.player.position
      const eye = new THREE.Vector3(p.x, p.y + 1.5, p.z)
      this.camera.position.copy(eye)
      const cp = Math.cos(this.camPitch)
      const sp = Math.sin(this.camPitch)
      const target = new THREE.Vector3(
        eye.x - Math.sin(this.camYaw) * cp,
        eye.y - sp,
        eye.z - Math.cos(this.camYaw) * cp
      )
      this.camera.lookAt(target)
      this.ocean.setCameraPos(this.camera.position)
      return
    }
    const cp = Math.cos(this.camPitch)
    const sp = Math.sin(this.camPitch)
    // 跟随目标：船上为船，下船后为人
    const look = this.landed ? this.followTarget.clone() : this.boatPos.clone()
    // 相机的升沉要跟着船走（带很重的平滑）：画框固定不动的话，
    // 船在画面里一上一下地窜，看起来就是在“跳”，而不是浮在水上。
    // 但风暴里反过来了——镜头若把升沉全吃掉，玩家看到的是一条钉在
    // 画面中央的船，海再大也像假的。所以按风暴等级把跟随比例降下来，
    // 浪越高，船在画框里起伏得越明显，海平线才是那个「稳」的参照物。
    const heave = this.landed ? 0 : this.boat.group.position.y - OCEAN.seaLevel
    const storm = clamp(this.ocean.storm ?? 0, 0, 1)
    const follow = 0.92 - 0.52 * storm
    this.camHeave = (this.camHeave ?? 0) + (heave - (this.camHeave ?? 0)) * (1 - Math.exp(-dt / 0.35))
    look.y = (this.landed ? OCEAN.seaLevel + 0.9 : OCEAN.seaLevel + 0.7) + this.camHeave * follow

    const desired = new THREE.Vector3(
      look.x + Math.sin(this.camYaw) * cp * this.camDist,
      look.y + sp * this.camDist,
      look.z + Math.cos(this.camYaw) * cp * this.camDist
    )
    const k = 1 - Math.exp(-6.0 * dt)
    this.camera.position.x += (desired.x - this.camera.position.x) * k
    this.camera.position.y += (desired.y - this.camera.position.y) * k
    this.camera.position.z += (desired.z - this.camera.position.z) * k

    this.camera.lookAt(look)
    this.ocean.setCameraPos(this.camera.position)
  }

  /** 捕鱼范围圈：跟随船，半径 = 当前所选渔具 */
  updateCatchRing(dt) {
    const tool = this.tool
    this.catchRingGroup.position.set(this.boatPos.x, OCEAN.seaLevel + 0.05, this.boatPos.z)
    this.catchRingGroup.scale.setScalar(tool.radius)
    this.catchRingGroup.visible = this.running && !this.controlLocked

    this.ringPulse = Math.max(0, this.ringPulse - dt * 2.2)
    this.catchRing.material.opacity = 0.3 + this.ringPulse * 0.45
    this.catchRingEdge.material.opacity = 0.9 * (1 + this.ringPulse * 0.9)
    const pulseS = 1 + this.ringPulse * 0.14
    this.catchRing.scale.setScalar(pulseS)
    this.catchRingEdge.scale.setScalar(pulseS)
  }

  // ==================== 生物更新 ====================
  /**
   * 海岛实心检测：把 (px, pz) 推到所有岛缘之外
   * @returns {null|{x:number,z:number}} 未越界返回 null
   */
  blockIsland(px, pz, pad = 3) {
    const zones = this.islands
    if (!zones) return null
    let x = px
    let z = pz
    let hit = false
    for (let i = 0; i < zones.length; i++) {
      const c = zones[i].center
      const r = zones[i].r + pad
      const dx = x - c.x
      const dz = z - c.z
      const d = Math.hypot(dx, dz)
      if (d < r) {
        const k = r / (d || 0.001)
        x = c.x + dx * k
        z = c.z + dz * k
        hit = true
      }
    }
    return hit ? { x, z } : null
  }

  /**
   * 海岛是一整块实心陆地（水下同样堵死）：
   * 鱼群 / 鱼 / 水母 / 海龟都不能从岛底下穿过去，只能贴着岛缘绕游
   */
  keepFishOffIslands() {
    if (!this.islands || !this.islands.length) return
    // 1) 自由游的鱼
    for (const f of this.fish) {
      if (f.captured || f.inSchool) continue
      const p = this.blockIsland(f.pos.x, f.pos.z, 3.5)
      if (!p) continue
      const ox = p.x - f.pos.x
      const oz = p.z - f.pos.z
      const ol = Math.hypot(ox, oz) || 1
      f.pos.x = p.x
      f.pos.z = p.z
      f.mesh.position.x = p.x
      f.mesh.position.z = p.z
      // 目标点顺着岸边往外甩，避免下一帧又朝岛心钻
      f.target.set(p.x + (ox / ol) * 16, 0, p.z + (oz / ol) * 16)
      f.newTargetTimer = Math.max(f.newTargetTimer, 2.5)
    }
    // 2) 鱼群：整体推出岛外，同时把绕游轨道中心也慢慢挪出去
    for (const sc of this.schools) {
      const gp = sc.group.position
      const p = this.blockIsland(gp.x, gp.z, 9)
      if (!p) continue
      const dx = p.x - gp.x
      const dz = p.z - gp.z
      sc.group.position.x = p.x
      sc.group.position.z = p.z
      sc.cx += dx * 1.2
      sc.cz += dz * 1.2
      for (const f of sc.fish) {
        f.pos.x += dx
        f.pos.z += dz
      }
    }
    // 3) 水母 / 海龟
    for (const list of [this.jellies, this.turtles]) {
      if (!list) continue
      for (const c of list) {
        if (c.captured || !c.pos) continue
        const p = this.blockIsland(c.pos.x, c.pos.z, 3)
        if (!p) continue
        c.pos.x = p.x
        c.pos.z = p.z
      }
    }
  }

  updateFish(dt, t) {
    // 鱼群生态：离船太远的单条鱼自动游回船附近（船走到哪，鱼就跟到哪，永远有鱼可捕）
    for (const f of this.fish) {
      if (f.captured || f.inSchool) continue
      const dd = Math.hypot(f.pos.x - this.boatPos.x, f.pos.z - this.boatPos.z)
      if (dd > 130) {
        f.target.set(
          this.boatPos.x + rand(-45, 45),
          0,
          this.boatPos.z + rand(-45, 45)
        )
        f.desiredY = rand(OCEAN.seaLevel - 3.4, OCEAN.seaLevel - 0.9)
        f.newTargetTimer = rand(1.5, 3.5)
      }
    }
    // 鱼群中心也缓慢向船漂移，保持近船
    for (const sc of this.schools) {
      const ddx = sc.cx - this.boatPos.x
      const ddz = sc.cz - this.boatPos.z
      const dsc = Math.hypot(ddx, ddz)
      if (dsc > 170) {
        const k = (dsc - 170) / dsc * 6 * dt
        sc.cx -= ddx * k
        sc.cz -= ddz * k
      }
    }

    // 让鱼始终围绕两座岛与航道：跑得太远的鱼悄悄搬回鱼群中心
    // （只在远离玩家时搬，视野内不会出现“瞬移”）
    this.fishRelocateAccum = (this.fishRelocateAccum || 0) + dt
    if (this.fishRelocateAccum > 2.5) {
      this.fishRelocateAccum = 0
      const hubs = this.fishHubs || []
      for (const f of this.fish) {
        if (f.inSchool || f.captured) continue
        if (Math.hypot(f.pos.x - this.boatPos.x, f.pos.z - this.boatPos.z) < 85) continue
        let near = false
        for (const h of hubs) {
          if (Math.hypot(f.pos.x - h.x, f.pos.z - h.z) < h.r + 72) { near = true; break }
        }
        if (!near) this.spawnAtHub(f, Math.floor(Math.random() * hubs.length))
      }
    }

    // 船边的鱼保底：船周围 60m 里可捕的鱼少于 12 条时，从远处（>90m，视野外）
    // 搬几条过来，保证任何时刻都有鱼可捕，又不会当着玩家的面瞬移
    this.nearFishAccum = (this.nearFishAccum || 0) + dt
    if (this.nearFishAccum > 4) {
      this.nearFishAccum = 0
      let near = 0
      const far = []
      for (const f of this.fish) {
        if (f.captured || f.inSchool) continue
        const dd = Math.hypot(f.pos.x - this.boatPos.x, f.pos.z - this.boatPos.z)
        if (dd < 60) near++
        else if (dd > 90) far.push(f)
      }
      if (near < 12 && far.length) {
        const need = Math.min(12 - near, far.length)
        for (let i = 0; i < need; i++) {
          const f = far.splice(Math.floor(Math.random() * far.length), 1)[0]
          const a = rand(Math.PI * 2)
          const r = rand(26, 56)
          f.pos.set(
            this.boatPos.x + Math.cos(a) * r,
            rand(OCEAN.seaLevel - 3.2, OCEAN.seaLevel - 1.0),
            this.boatPos.z + Math.sin(a) * r
          )
          f.desiredY = f.pos.y
          f.target.copy(f.pos)
          f.newTargetTimer = rand(1.5, 3.5)
          f.mesh.position.copy(f.pos)
        }
      }
    }

    /* 鱼放到 1500 条之后，主要开销不是 CPU 而是 draw call：
     * 每条鱼 2 个 mesh，一帧就是 3000 次提交。
     * 水面在 40m 外就几乎不透明（alpha→0.99），95m 外的鱼一个像素都看不到，
     * 直接按距离剔掉：观感零损失，draw call 能砍掉一大半。 */
    const fishCut2 = 95 * 95
    for (const f of this.fish) {
      if (f.captured) {
        f.respawnTimer -= dt
        if (f.respawnTimer <= 0) {
          this.spawnAtHub(f, Math.floor(Math.random() * 5), true)
          if (f.inSchool) {
            const sc = this.schools.find((s) => s.fish.includes(f))
            if (sc) sc.addFish(f)
          } else {
            this.scene.add(f.mesh)
          }
        }
      } else if (!f.inSchool) {
        const fdx = f.pos.x - this.boatPos.x
        const fdz = f.pos.z - this.boatPos.z
        const fvis = fdx * fdx + fdz * fdz < fishCut2
        if (f.mesh.visible !== fvis) f.mesh.visible = fvis
        f.update(dt, t, this.floorTop)
      }
    }
    for (const sc of this.schools) {
      const sdx = sc.group.position.x - this.boatPos.x
      const sdz = sc.group.position.z - this.boatPos.z
      const svis = sdx * sdx + sdz * sdz < fishCut2
      if (sc.group.visible !== svis) sc.group.visible = svis
      sc.update(dt, t)
    }
    // 海岛是一整块实心陆地（水下同样实心）：鱼群不能从岛底下穿过去
    this.keepFishOffIslands()
    for (const j of this.jellies) {
      if (j.captured) {
        j.respawnTimer -= dt
        if (j.respawnTimer <= 0) {
          j.respawn(this.boatPos.x, this.boatPos.z)
          this.scene.add(j.group)
        }
      } else j.update(dt, t)
    }
    for (const tu of this.turtles) {
      if (tu.captured) {
        tu.respawnTimer -= dt
        if (tu.respawnTimer <= 0) {
          tu.respawn(this.boatPos.x, this.boatPos.z)
          this.scene.add(tu.group)
        }
      } else tu.update(dt, t)
    }
    // 海岛是实心陆地：鲨鱼 / 电鳗只能贴着岛缘绕游，不会冲上沙滩
    // 两座岛都是实心陆地：鲨鱼 / 电鳗只能贴着岛缘绕游
    const avoid = this.islands
      ? this.islands.map((i) => ({ x: i.center.x, z: i.center.z, r: i.r + 8 }))
      : this.islandAvoid
    // 巡游鲨鱼：游动 + 撞船检测（撞一次扣 200，金币可为负）
    for (const sh of this.sharks) sh.update(dt, t, avoid)
    this.sharkCooldown -= dt
    // 人在岛上时不可能被咬 —— 只有驾船才会触发撞击扣钱
    if (this.sharkCooldown <= 0 && !this.landed) {
      for (const sh of this.sharks) {
        const dSh = Math.hypot(sh.pos.x - this.boatPos.x, sh.pos.z - this.boatPos.z)
        if (dSh < 5.5) {
          this.sharkCooldown = 3.5   // 冷却，避免连续扣
          this.addGold(-200, 'penalty', { label: '鲨鱼' })
          this.hooks.toast('🦈 被鲨鱼撞到！扣除 200 金币', 'danger')
          this.hooks.onDamage?.(200)
          this.spawnSharkHit(this.boatPos.x, this.boatPos.z)
          this.hooks.shake && this.hooks.shake()
          break
        }
      }
    }
    // 电鳗：放电巡游 + 撞船检测（扣 100，金币可为负）
    for (const el of this.eels) el.update(dt, t, avoid)
    this.eelCooldown -= dt
    if (this.eelCooldown <= 0 && !this.landed) {
      for (const el of this.eels) {
        const dEl = Math.hypot(el.pos.x - this.boatPos.x, el.pos.z - this.boatPos.z)
        if (dEl < 5.0) {
          this.eelCooldown = 3.5
          this.addGold(-100, 'penalty', { label: '电鳗' })
          this.hooks.toast('⚡ 被电鳗电到！扣除 100 金币', 'danger')
          this.hooks.onDamage?.(100)
          this.spawnSharkHit(this.boatPos.x, this.boatPos.z, 0x5fd0ff)
          this.hooks.shake && this.hooks.shake()
          break
        }
      }
    }
    // 海鸥：分高度巡航，低飞的会俯冲到水面拍翅
    for (const sg of this.seagulls) {
      sg.update(dt, t, this.boatPos)
      if (sg.justSplashed) {
        this.spawnWaterRing(sg.justSplashed.x, sg.justSplashed.z)
        this.spawnSplash(new THREE.Vector3(sg.justSplashed.x, OCEAN.seaLevel, sg.justSplashed.z))
        sg.justSplashed = null
      }
    }

    // 固体碰撞：鱼 / 鲨鱼 / 电鳗不可穿过水面岩石（进入碰撞圈则弹开）
    if (this.colliders.length) {
      for (const f of this.fish) {
        if (f.captured) continue
        for (const c of this.colliders) {
          const dx = f.pos.x - c.x
          const dz = f.pos.z - c.z
          const d2 = dx * dx + dz * dz
          if (d2 < (c.r + 1.2) * (c.r + 1.2)) {
            const d = Math.sqrt(d2) || 0.01
            f.pos.x = c.x + (dx / d) * (c.r + 1.2)
            f.pos.z = c.z + (dz / d) * (c.r + 1.2)
            f.target.x = f.pos.x + (dx / d) * 12
            f.target.z = f.pos.z + (dz / d) * 12
            break
          }
        }
      }
      for (const sh of this.sharks) {
        for (const c of this.colliders) {
          const d2 = (sh.pos.x - c.x) ** 2 + (sh.pos.z - c.z) ** 2
          if (d2 < (c.r + 2) * (c.r + 2)) { sh.angle -= 0.4; break }   // 反向绕行
        }
      }
      for (const el of this.eels) {
        for (const c of this.colliders) {
          const d2 = (el.pos.x - c.x) ** 2 + (el.pos.z - c.z) ** 2
          if (d2 < (c.r + 2) * (c.r + 2)) { el.angle -= 0.4; break }
        }
      }
    }

    // 生态持续补充：鱼群永远游不完（加速补充，捕获后快速回补）
    this.ambientAccum -= dt
    if (this.ambientAccum <= 0) {
      this.ambientAccum = rand(1.5, 2.5)
      /* 上限跟着基础编成走：以前写死 480，比实际鱼数（1900+）小得多，
       * 等于这段补充逻辑从来没执行过。改成 fishCap 后才真正生效。 */
      if (this.fish.length < (this.fishCap || 480)) {
        const type = FISH_TYPES[randInt(0, FISH_TYPES.length - 1)]
        const f = new Fish(type)
        const a = rand(Math.PI * 2)
        const r = rand(30, 110)
        f.pos.set(
          this.boatPos.x + Math.cos(a) * r,
          rand(OCEAN.seaLevel - 3.4, OCEAN.seaLevel - 0.9),
          this.boatPos.z + Math.sin(a) * r
        )
        f.desiredY = f.pos.y
        f.target.copy(f.pos)
        f.mesh.position.copy(f.pos)
        this.scene.add(f.mesh)
        this.fish.push(f)
      }
    }
  }

  // ==================== 捕鱼：空格（按所选渔具执行动作） ====================
  get tool() {
    const i = this.state.activeTool ?? this.state.toolLevel ?? 0
    return TOOL_LEVELS[i] ?? TOOL_LEVELS[0]
  }

  /** 切换当前渔具（只能换成已拥有的等级） */
  selectTool(level) {
    if (level < 0 || level > this.state.toolLevel) return false
    if (level === this.state.activeTool) return false
    this.state.activeTool = level
    const t = TOOL_LEVELS[level]
    this.hooks.toast?.(`已换上 ${t.name}（范围 ${t.radius.toFixed(1)}m）`, 'info')
    return true
  }

  tryCatchNet() {
    // 按住空格可连续收网，上一网结算之前不能覆盖动画与待结算渔获。
    if (this.netAnim || this.landed || this.paused) return false
    const tool = this.tool
    // 用水平距离判定（鱼游在水面下，垂直距离不影响是否在船边）
    const bx = this.boatPos.x
    const bz = this.boatPos.z
    const candidates = []
    for (const f of this.fish) {
      if (f.captured) continue
      const dx = f.pos.x - bx
      const dz = f.pos.z - bz
      if (Math.hypot(dx, dz) < tool.radius) candidates.push(f)
    }
    // 水母 / 海龟也可捕捉（捕获换金币）
    for (const j of this.jellies) {
      if (j.captured) continue
      const dx = j.pos.x - bx
      const dz = j.pos.z - bz
      if (Math.hypot(dx, dz) < tool.radius) candidates.push(j)
    }
    for (const tu of this.turtles) {
      if (tu.captured) continue
      const dx = tu.pos.x - bx
      const dz = tu.pos.z - bz
      if (Math.hypot(dx, dz) < tool.radius) candidates.push(tu)
    }
    // 按距离排序，取最近的 maxCatch 条
    candidates.sort((a, b) => {
      const da = Math.hypot(a.pos.x - bx, a.pos.z - bz)
      const db = Math.hypot(b.pos.x - bx, b.pos.z - bz)
      return da - db
    })
    const list = candidates.slice(0, tool.maxCatch)
    if (list.length === 0) {
      this.hooks.toast('捕鱼范围内没有能捕到的鱼', 'info')
      return false
    }

    if (tool.level <= 1) {
      // 徒手 / 鱼竿：一次一条
      this.startCatchAnim(list[0])
    } else if (tool.level <= 3) {
      // 鱼饵 / 鱼枪 等级：鱼竿钓最远一条（范围更大更醒目）
      this.startRodAnim(list[list.length - 1])
    } else {
      // 渔网：撒网一次捕多条
      this.startNetCatch(list)
    }
    return true
  }

  settleCatch(fish, kind) {
    if (!fish.length) return
    let gold = 0, largest = 1
    const names = new Set()
    for (const f of fish) {
      f.mesh.removeFromParent()
      const info = f.type || f
      gold += info.price
      largest = Math.max(largest, info.size || 1)
      names.add(info.name)
    }
    const name = names.size === 1 ? names.values().next().value : `${names.size} 种海货`
    this.addGold(gold, 'catch', { count: fish.length, name })
    this.hooks.onCatch({ name, size: largest, count: fish.length, price: gold }, gold, kind)
  }

  /** 徒手（网兜）动画：单条 */
  startCatchAnim(f) {
    const fwd = new THREE.Vector3(Math.sin(this.boatYaw), 0, Math.cos(this.boatYaw))
    const side = new THREE.Vector3(fwd.z, 0, -fwd.x)
    const from = this.boatPos.clone().addScaledVector(fwd, 1.2).addScaledVector(side, 1.2)
    from.y = OCEAN.seaLevel - 0.55
    const to = f.pos.clone()
    to.y = Math.max(to.y, OCEAN.seaLevel - 1.6)
    const back = this.boatPos.clone().addScaledVector(fwd, 0.5)
    back.y = OCEAN.seaLevel + 0.9
    this.captureMark(f)
    this.catchNet.visible = true
    this.netAnim = { kind: 'net', fish: [f], from, to, back, phase: 0, t: 0 }
    this.ringPulse = 1
  }

  /** 鱼竿动画：钩飞向鱼 → 拉回 */
  startRodAnim(f) {
    const fwd = new THREE.Vector3(Math.sin(this.boatYaw), 0, Math.cos(this.boatYaw))
    const side = new THREE.Vector3(fwd.z, 0, -fwd.x)
    const from = this.boatPos.clone().addScaledVector(fwd, 1.0).addScaledVector(side, 0.9)
    from.y = OCEAN.seaLevel - 0.4
    const to = f.pos.clone()
    to.y = Math.max(to.y, OCEAN.seaLevel - 2.2)
    const back = this.boatPos.clone().addScaledVector(fwd, 0.4)
    back.y = OCEAN.seaLevel + 0.8
    this.captureMark(f)
    this.rodGroup.visible = true
    // 高级鱼竿（Lv3）：杆更长、杆身镀金，抛得比鱼竿远、比渔网近
    const upgraded = this.tool.level >= 3
    this.rodGroup.scale.setScalar(upgraded ? 1.42 : 1)
    if (this.rodMat) this.rodMat.color.set(upgraded ? 0xd7a446 : 0x7a5a34)
    this.netAnim = { kind: 'rod', fish: [f], from, to, back, phase: 0, t: 0 }
    this.ringPulse = 1
  }

  /** 渔网动画：撒网捕多条 */
  startNetCatch(list) {
    const fwd = new THREE.Vector3(Math.sin(this.boatYaw), 0, Math.cos(this.boatYaw))
    const side = new THREE.Vector3(fwd.z, 0, -fwd.x)
    const from = this.boatPos.clone().addScaledVector(fwd, 1.4).addScaledVector(side, 1.4)
    from.y = OCEAN.seaLevel - 0.5
    // 目标 = 鱼群质心
    const to = new THREE.Vector3()
    for (const f of list) to.add(f.pos)
    to.divideScalar(list.length)
    to.y = Math.max(to.y, OCEAN.seaLevel - 1.6)
    const back = this.boatPos.clone().addScaledVector(fwd, 0.6)
    back.y = OCEAN.seaLevel + 0.9
    for (const f of list) this.captureMark(f)
    this.catchNet.visible = true
    // 渔网放大（体现一次捕多条）
    this.catchNet.scale.setScalar(1 + Math.min(0.9, list.length * 0.16))
    this.netAnim = { kind: 'net', fish: list, from, to, back, phase: 0, t: 0 }
    this.ringPulse = 1
  }

  /** 标记捕获（禁止重复、脱离鱼群） */
  captureMark(f) {
    f.captured = true
    /* 补鱼不要「刚捞走就原地补一条」：那等于玩家捕了个寂寞，
     * 眼前的水永远是满的。给 14~26 秒的空窗，让捕过的地方真的变稀，
     * 玩家才会想开着船去找下一群。 */
    f.respawnTimer = rand(14, 26)
    if (f.inSchool) {
      const sc = this.schools.find((s) => s.fish.includes(f))
      if (sc) sc.removeFish(f)
    }
  }

  /** 捕捞动画推进（去 / 回） */
  updateCatchAnim(dt) {
    const a = this.netAnim
    if (!a) return
    a.t += dt
    const GO = a.kind === 'rod' ? 0.3 : 0.24
    const BACK = a.kind === 'rod' ? 0.5 : 0.5

    if (a.phase === 0) {
      const k = Math.min(1, a.t / GO)
      const e = 1 - (1 - k) * (1 - k)
      if (a.kind === 'rod') {
        // 鱼竿：杆尖指向目标，钩飞向鱼
        const hookPos = new THREE.Vector3().lerpVectors(a.from, a.to, e)
        this.rodHook.position.copy(hookPos)
        // 杆从船侧斜指钩方向
        this.rodPivot.position.copy(this.boatPos)
        this.rodPivot.position.y = OCEAN.seaLevel + 0.35
        this.rodPivot.rotation.y = this.boatYaw
        this.rodGroup.lookAt(hookPos)
        this.rodGroup.rotation.x = -0.5
        this.updateRodLine(hookPos)
      } else {
        this.catchNet.position.lerpVectors(a.from, a.to, e)
      }
      if (k >= 1) {
        a.phase = 1
        a.t = 0
        for (const f of a.fish) {
          if (f.mesh.parent) f.mesh.parent.remove(f.mesh)
          if (a.kind === 'rod') {
            this.rodGroup.add(f.mesh)
            f.mesh.position.set(0, -0.25, 0.1)
            f.mesh.rotation.set(0, rand(Math.PI * 2), 0)
          } else {
            this.catchNet.add(f.mesh)
            f.mesh.position.set(rand(-0.16, 0.16), -0.32, rand(-0.16, 0.16))
            f.mesh.rotation.set(0, rand(Math.PI * 2), rand(-0.35, 0.35))
          }
        }
        this.boat.startCatchAction()   // 弯腰 → 抬右胳膊
        this.spawnSplash(a.to)
        /* 捕获涟漪：自定义着色器（fishingShader.js）。
         * 圈的大小按鱼的体型走，渔网一次捞多条时叠一圈更强的，
         * 看上去就是「一网下去水花更大」。只做加法混合，不改原有颜色。 */
        if (this.fishingFX) {
          const f0 = a.fish && a.fish[0]
          const fSize = (f0 && (f0.type ? f0.type.size : f0.size)) || 1
          const many = a.fish ? a.fish.length : 1
          this.fishingFX.spawnRipple(a.to.x, a.to.z, {
            size: fSize + Math.min(1.2, (many - 1) * 0.22),
            strength: Math.min(1.5, 0.85 + (many - 1) * 0.14),
          })
        }
      }
    } else {
      const k = Math.min(1, a.t / BACK)
      const e = k * k * (3 - 2 * k)
      if (a.kind === 'rod') {
        const hookPos = new THREE.Vector3().lerpVectors(a.to, a.back, e)
        this.rodHook.position.copy(hookPos)
        this.rodGroup.lookAt(hookPos)
        this.rodGroup.rotation.x = -0.5
        this.updateRodLine(hookPos)
      } else {
        this.catchNet.position.lerpVectors(a.to, a.back, e)
      }
      if (k >= 1) {
        this.netAnim = null
        this.catchNet.visible = false
        this.rodGroup.visible = false
        this.catchNet.scale.setScalar(1)
        this.settleCatch(a.fish, a.kind)
        this.spawnBubbles(
          this.boatPos.clone().add(new THREE.Vector3(rand(-0.6, 0.6), 0.5, rand(-0.6, 0.6)))
        )
      }
    }
  }

  /** 更新鱼线：从杆尖到钩 */
  updateRodLine(hookPos) {
    const lineGeo = this.rodLine.geometry
    const tip = new THREE.Vector3(0, 1.1, 0)
    this.rodGroup.localToWorld(tip)
    lineGeo.setFromPoints([tip, hookPos.clone()])
    lineGeo.computeBoundingSphere()
  }

  // ==================== 鱼饵（Z 键，Lv2+） ====================
  useBait() {
    if (!this.tool.bait) {
      this.hooks.toast('鱼饵需升级到 3 级解锁（按 Z 撒饵）', 'info')
      return
    }
    if (this.baitActive) {
      this.hooks.toast('鱼饵效果进行中', 'info')
      return
    }
    this.baitActive = true
    this.baitTimeLeft = 16
    this.baitRange = 15
    this.baitAccum = 0
    this.baitSpawnAccum = 0.4

    for (let i = 0; i < 18; i++) {
      const mat = new THREE.SpriteMaterial({
        color: 0xffe066,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      })
      const sp = new THREE.Sprite(mat)
      const a = rand(Math.PI * 2)
      const r = rand(0.5, this.baitRange * 0.75)
      sp.position.set(
        this.boatPos.x + Math.cos(a) * r,
        OCEAN.seaLevel + 0.1,
        this.boatPos.z + Math.sin(a) * r
      )
      sp.scale.setScalar(rand(0.14, 0.32))
      sp.renderOrder = 8
      this.scene.add(sp)
      this.baitSprites.push(sp)
    }
    this.hooks.onBait(true, 16)
    this.hooks.toast('撒下鱼饵，鱼群正在聚集…', 'info')
  }

  updateBait(dt, t) {
    if (!this.baitActive) return
    this.baitTimeLeft -= dt
    for (const sp of this.baitSprites) {
      sp.material.opacity = 0.55 + 0.4 * Math.sin(t * 6)
    }
    this.baitAccum -= dt
    if (this.baitAccum <= 0) {
      this.baitAccum = 0.5
      for (const f of this.fish) {
        if (f.captured || f.inSchool) continue
        const dd = Math.hypot(f.pos.x - this.boatPos.x, f.pos.z - this.boatPos.z)
        if (dd < this.baitRange * 2.0) {
          f.target.set(
            this.boatPos.x + rand(-this.baitRange * 0.5, this.baitRange * 0.5),
            0,
            this.boatPos.z + rand(-this.baitRange * 0.5, this.baitRange * 0.5)
          )
          f.desiredY = rand(OCEAN.seaLevel - 3.0, OCEAN.seaLevel - 1.0)
          f.newTargetTimer = rand(1.2, 2.6)
        }
      }
    }
    this.baitSpawnAccum -= dt
    if (this.baitSpawnAccum <= 0 && this.fish.length < (this.fishCap || 380)) {
      this.baitSpawnAccum = rand(0.8, 1.7)
      const type = FISH_TYPES[randInt(0, 6)]
      const f = new Fish(type)
      const a = rand(Math.PI * 2)
      const r = this.baitRange + rand(3, 10)
      f.pos.set(
        this.boatPos.x + Math.cos(a) * r,
        rand(OCEAN.seaLevel - 3.2, OCEAN.seaLevel - 1.0),
        this.boatPos.z + Math.sin(a) * r
      )
      f.desiredY = f.pos.y
      f.target.copy(f.pos)
      f.mesh.position.copy(f.pos)
      this.scene.add(f.mesh)
      this.fish.push(f)
    }
    if (this.baitTimeLeft <= 0) {
      this.baitActive = false
      for (const sp of this.baitSprites) {
        this.scene.remove(sp)
        sp.material.dispose()
      }
      this.baitSprites = []
      this.hooks.onBait(false, 0)
    }
  }

  // ==================== 特效粒子 ====================
  spawnParticle(pos, size, life, mat, vy = 0) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(size, 6, 5), mat.clone())
    mesh.position.copy(pos)
    this.scene.add(mesh)
    this.particles.push({ mesh, life, maxLife: life, vy })
  }

  spawnBubbles(pos) {
    for (let i = 0; i < 10; i++) {
      this.spawnParticle(
        new THREE.Vector3(pos.x + rand(-0.35, 0.35), pos.y + rand(-0.2, 0.2), pos.z + rand(-0.35, 0.35)),
        rand(0.03, 0.09),
        rand(0.6, 1.2),
        this.bubbleMat,
        rand(1.4, 2.6)
      )
    }
  }

  spawnSplash(pos) {
    for (let i = 0; i < 8; i++) {
      this.spawnParticle(
        new THREE.Vector3(pos.x + rand(-0.25, 0.25), OCEAN.seaLevel + 0.15, pos.z + rand(-0.25, 0.25)),
        rand(0.04, 0.1),
        rand(0.35, 0.7),
        this.splashMat,
        rand(0.8, 1.6)
      )
    }
  }

  /** 水面涟漪环（海鸥贴水拍翅、鱼跃出水面用） */
  spawnWaterRing(x, z) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.22, 0.5, 22),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.6,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    )
    ring.rotation.x = -Math.PI / 2
    ring.position.set(x, OCEAN.seaLevel + 0.14, z)
    ring.renderOrder = 9
    this.scene.add(ring)
    this.particles.push({ mesh: ring, life: 0.9, maxLife: 0.9, vy: 0, grow: 2.4 })
  }

  /** 鲨鱼/电鳗撞击特效：水花 + 冲击环（鲨鱼红 / 电鳗蓝） */
  spawnSharkHit(x, z, color = 0xff5555) {
    for (let i = 0; i < 16; i++) {
      this.spawnParticle(
        new THREE.Vector3(x + rand(-1.2, 1.2), OCEAN.seaLevel + 0.25, z + rand(-1.2, 1.2)),
        rand(0.5, 1.1),
        rand(0.5, 1.2),
        this.splashMat,
        rand(0.7, 1.4)
      )
    }
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.4, 2.2, 24),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    )
    ring.rotation.x = -Math.PI / 2
    ring.position.set(x, OCEAN.seaLevel + 0.2, z)
    ring.renderOrder = 8
    this.scene.add(ring)
    this.particles.push({ mesh: ring, life: 0, maxLife: 0.6, vy: 0 })
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]
      p.life -= dt
      p.mesh.position.y += p.vy * dt
      p.mesh.position.x += Math.sin(p.mesh.position.y * 3 + p.maxLife) * dt * 0.4
      p.mesh.material.opacity = clamp(p.life / p.maxLife, 0, 1)
      p.mesh.scale.multiplyScalar(1 + dt * (p.grow ?? 0.6))
      if (p.life <= 0) {
        this.scene.remove(p.mesh)
        p.mesh.geometry.dispose()
        p.mesh.material.dispose()
        this.particles.splice(i, 1)
      }
    }
  }

  // ==================== 商店升级（单线渔具） ====================
  /**
   * 联机互助：由房主统一扣除共享金币并升级全队渔具。
   * 不检查「是否站在商店门口」（购买请求来自队友，由请求方在商店旁校验），
   * silent = true 时不弹拼图/胶囊演出，由联机界面统一提示。
   */
  buyUpgrade(opts = {}) {
    if (!opts.shared && this.interior?.interactionAt(this.boat.player.position) !== 'gear') return { ok:false, msg:'请走到店内渔具架旁' }
    const lv = this.state.toolLevel
    const target = opts.target === undefined ? lv + 1 : opts.target
    const quote = upgradeQuote(lv, target)
    if (!quote) return { ok:false, msg:'该渔具已拥有或不存在' }
    if (this.state.gold < quote.cost) return { ok:false, msg:`金币不足（需要 ${quote.cost}）` }
    const next = TOOL_LEVELS[target]
    this.state.gold -= quote.cost
    this.state.toolLevel = target
    this.state.activeTool = this.state.toolLevel   // 升级后自动换上新的渔具
    // ---- 时光胶囊：每升一级得到一枚拼图碎片 ----
    const total = MYSTIC.fragmentTotal
    this.state.fragments = Math.min(total, this.state.toolLevel)
    if (this.state.fragments >= total && !this.state.capsule) {
      this.state.capsule = true
      if (!opts.silent) this.hooks.onCapsuleComplete?.()
    }
    if (!opts.silent) {
      this.hooks.onFragment?.({ index: this.state.fragments, total, toolName: next.name })
    }
    this.hooks.onEconomyChanged?.('upgrade', -quote.cost, { level: target, previous: lv, silent: !!opts.silent })
    return { ok: true, msg: `${next.name} 已解锁！`, info: next, cost: quote.cost }
  }

  buyFurniture(id, opts = {}) {
    if (!opts.shared && this.interior?.interactionAt(this.boat.player.position) !== 'furniture') return { ok:false, msg:'请走到店内家具展台旁' }
    const item = FURNITURE.find(f => f.id === id)
    if (!item) return { ok:false, msg:'没有这件家具' }
    if (this.state.furniture.includes(id)) return { ok:false, msg:'家里已经有这件家具了' }
    if (this.state.gold < item.price) return { ok:false, msg:`还差 ${item.price-this.state.gold} 金币` }
    this.state.gold -= item.price
    this.state.furniture.push(id)
    this.hooks.onEconomyChanged?.('furniture', -item.price, { id })
    this.interior?.syncFurniture(this.state.furniture, this.boat.player.position)
    return { ok:true, info:item, msg:`${item.name} 已送到家中` }
  }

  /** 统一的金币变更入口：联机互助时好友端交给房主结算；其余照常本地修改 */
  addGold(delta, reason = 'catch', meta = null) {
    const d = Number(delta) || 0
    if (this.hooks.onGoldDelta?.(d, reason, meta)) return
    this.state.gold += d
    if (reason === 'night') this.state.gold = Math.max(0, this.state.gold)
    if (reason === 'catch' && meta?.count) this.state.fishCount += meta.count
    this.hooks.onEconomyChanged?.(reason, d, meta)
  }

  // ==================== 联机：好友的小船 ====================
  /** 联机对局开始（或好友加入）时创建好友的小船；重复调用只更新名字 */
  setRemotePlayer(profile = {}) {
    if (!profile || !profile.id) return
    const name = String(profile.name || profile.id || '好友').slice(0, 12)
    if (!this.remoteBoat) {
      const boat = createBoat()
      boat.group.visible = false
      boat.setCinematic?.(false)
      if (this._shipModel) {
        try { boat.setShipModel(this._shipModel.clone(true)) } catch (e) { console.warn('好友木船模型附加失败', e) }
      }
      this.scene.add(boat.group)
      this.remoteBoat = boat
    }
    this.remoteProfile = { id: String(profile.id), name }
    if (!this.remoteLabel) this.remoteLabel = this.createRemoteLabel(name)
    else this.drawRemoteLabel(name)
    this.remoteShow = false
    this.remotePose = null
    this.remoteInterior = null
  }

  /** 好友离开房间：只把船从场景拿走（模型材质与本地共用，不释放） */
  removeRemotePlayer() {
    this.detachRemoteAvatar()
    if (this.remoteBoat) this.scene.remove(this.remoteBoat.group)
    if (this.remoteLabel) this.scene.remove(this.remoteLabel.sprite)
    this.remoteBoat = null
    this.remoteLabel = null
    this.remotePose = null
    this.remoteInterior = null
    this.remoteShow = false
  }

  /** 好友在不在海面场景（进了人鱼王国 / 过场时隐藏他的小船） */
  setRemoteRealm(show) {
    this.remoteShow = !!show
  }

  createRemoteLabel(name) {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 128
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false })
    const sprite = new THREE.Sprite(mat)
    sprite.scale.set(4.6, 1.15, 1)
    sprite.renderOrder = 40
    sprite.visible = false
    this.scene.add(sprite)
    const label = { canvas, tex, sprite, name: '' }
    this.remoteLabel = label
    this.drawRemoteLabel(name)
    return label
  }

  drawRemoteLabel(name) {
    const label = this.remoteLabel
    if (!label) return
    label.name = name || '好友'
    drawNameplate(label.canvas, label.name)
    label.tex.needsUpdate = true
  }

  /** 收到好友室内状态：所在房间、位置朝向、是否坐在椅子/躺在床上 */
  setRemoteInterior(info) {
    if (!info || !info.kind) {
      this.remoteInterior = null
      return
    }
    const prev = this.remoteInterior
    const now = performance.now()
    if (!prev || prev.kind !== info.kind) {
      this.remoteInterior = {
        kind: info.kind,
        x: +info.x || 0, z: +info.z || 0, yaw: +info.yaw || 0,
        act: info.act || '', aid: info.aid || '', slot: info.slot | 0,
        at: now, sx: NaN, sz: NaN, syaw: NaN,
      }
    } else {
      prev.x = +info.x || 0
      prev.z = +info.z || 0
      prev.yaw = +info.yaw || 0
      prev.act = info.act || ''
      prev.aid = info.aid || ''
      prev.slot = info.slot | 0
      prev.at = now
    }
  }

  ensureRemoteRoomLabel(room) {
    if (this.remoteRoomLabel && this.remoteRoomLabel.parent === room.scene) return this.remoteRoomLabel
    this.disposeRemoteRoomLabel()
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 128
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false })
    const sprite = new THREE.Sprite(mat)
    sprite.scale.set(2.3, 0.58, 1)
    sprite.renderOrder = 40
    room.scene.add(sprite)
    drawNameplate(canvas, this.remoteProfile?.name || '好友')
    tex.needsUpdate = true
    this.remoteRoomLabel = { canvas, tex, sprite, parent: room.scene }
    return this.remoteRoomLabel
  }

  disposeRemoteRoomLabel() {
    const l = this.remoteRoomLabel
    if (l) {
      try {
        l.sprite.removeFromParent()
        l.tex.dispose()
        l.sprite.material.dispose()
      } catch { /* 忽略释放失败 */ }
    }
    this.remoteRoomLabel = null
  }

  /** 好友头像离开室内：把好友角色放回他自己的小船 */
  detachRemoteAvatar() {
    if (this.remoteInRoom) {
      this.remoteBoat?.resetPlayer?.()
      this.remoteInRoom = null
      this.remotePoseKey = ''
    }
    this.disposeRemoteRoomLabel()
  }

  /**
   * 室内帧：如果好友也在同一个房间（住宅 / 商店），把他的角色放进当前室内场景，
   * 同步走动、坐下、躺下的姿势；好友离开后收回小船。
   */
  updateRemoteInRoom(room, dt, t) {
    const boat = this.remoteBoat
    const ri = this.remoteInterior
    const player = boat?.player
    const fresh = !!(boat && player && ri && ri.kind === room.kind && this.remoteShow !== false &&
      performance.now() - ri.at < 6000)
    if (!fresh) {
      if (this.remoteInRoom) this.detachRemoteAvatar()
      return
    }
    if (player.parent !== room.scene) {
      room.scene.add(player)
      player.visible = true
      this.remoteInRoom = room
      ri.sx = ri.x
      ri.sz = ri.z
      ri.syaw = ri.yaw
      this.remotePoseKey = ''
    }
    const spot = (ri.act === 'sit' || ri.act === 'lie')
      ? room.spotFor?.(ri.act, ri.aid, ri.slot)
      : null
    const label = this.ensureRemoteRoomLabel(room)
    if (spot) {
      const key = `${ri.act}:${ri.aid}:${ri.slot}`
      if (this.remotePoseKey !== key) {
        this.remotePoseKey = key
        boat.setPose?.(ri.act)
      }
      const k = 1 - Math.exp(-dt * 14)
      if (!Number.isFinite(ri.sx)) { ri.sx = spot.x; ri.sz = spot.z }
      ri.sx += (spot.x - ri.sx) * k
      ri.sz += (spot.z - ri.sz) * k
      player.position.set(ri.sx, spot.y, ri.sz)
      if (spot.act === 'lie') {
        const qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), spot.yaw || 0)
        const qx = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2)
        player.quaternion.copy(qy.multiply(qx))
      } else {
        player.rotation.set(0, spot.yaw || 0, 0)
      }
      if (label) label.sprite.position.set(spot.x, spot.act === 'lie' ? 1.9 : 1.98, spot.z)
      return
    }
    if (this.remotePoseKey) {
      this.remotePoseKey = ''
      boat.setPose?.('idle')
    }
    if (!Number.isFinite(ri.sx)) { ri.sx = ri.x; ri.sz = ri.z; ri.syaw = ri.yaw }
    const k = 1 - Math.exp(-dt * 12)
    ri.sx += (ri.x - ri.sx) * k
    ri.sz += (ri.z - ri.sz) * k
    let dy = ri.yaw - ri.syaw
    while (dy > Math.PI) dy -= Math.PI * 2
    while (dy < -Math.PI) dy += Math.PI * 2
    ri.syaw += dy * k
    player.position.set(ri.sx, .66, ri.sz)
    player.rotation.set(0, ri.syaw, 0)
    const moving = Math.hypot(ri.x - ri.sx, ri.z - ri.sz) > 0.035
    boat.setRun?.(moving, 1)
    if (label) label.sprite.position.set(ri.sx, 1.98, ri.sz)
  }

  /** 收到好友位置：记下目标点，渲染时平滑追过去 */
  setRemotePose(pose) {
    if (!pose) return
    if (!this.remotePose) {
      this.remotePose = { x: pose.x, z: pose.z, yaw: pose.yaw, tx: pose.x, tz: pose.z, tyaw: pose.yaw, sp: pose.sp || 0 }
    } else {
      const p = this.remotePose
      p.tx = pose.x
      p.tz = pose.z
      p.tyaw = pose.yaw
      p.sp = pose.sp || 0
    }
  }

  updateRemoteBoat(dt, t) {
    const boat = this.remoteBoat
    if (!boat) return
    const show = this.remoteShow && !!this.remotePose && !this.mermaidRealm && !this.enteringMystic
    boat.group.visible = show
    if (this.remoteLabel) this.remoteLabel.sprite.visible = show
    if (!show) return
    const p = this.remotePose
    const k = 1 - Math.exp(-dt * 7)
    p.x += (p.tx - p.x) * k
    p.z += (p.tz - p.z) * k
    let dy = p.tyaw - p.yaw
    while (dy > Math.PI) dy -= Math.PI * 2
    while (dy < -Math.PI) dy += Math.PI * 2
    p.yaw += dy * (1 - Math.exp(-dt * 9))
    const bob = Math.sin(t * 1.45 + p.x * 0.33) * 0.09
    boat.group.position.set(p.x, OCEAN.seaLevel + bob, p.z)
    boat.group.rotation.set(
      Math.sin(t * 1.15 + p.z * 0.21) * 0.045,
      p.yaw,
      Math.sin(t * 0.95 + p.x * 0.19) * 0.055
    )
    boat.update?.(t, dt)
    if (this.remoteLabel) {
      this.remoteLabel.sprite.position.set(p.x, OCEAN.seaLevel + 3.6 + bob, p.z)
    }
  }

  // ==================== 免费 3D 资产加载 ====================
  /** 单独载入开始按钮门禁需要的礁鲨模型（走三次重试） */
  async loadSharkAssets(loader, modelBase) {
    let sharkGltf = null
    for (let attempt = 0; attempt < 3 && !sharkGltf; attempt++) {
      try {
        sharkGltf = await loader.loadAsync(`${modelBase}shark.glb`)
      } catch (e) {
        if (attempt < 2) {
          console.warn(`[engine] 鲨鱼模型载入失败，第 ${attempt + 1} 次重试`, e)
          await new Promise(r => setTimeout(r, 650 * (attempt + 1)))
        } else {
          console.warn('鲨鱼模型加载失败，保留程序化外形:', e)
        }
      }
    }
    if (sharkGltf) {
      for (const sh of this.sharks) sh.useModel(sharkGltf)
      console.log('[engine] 鲨鱼模型已启用:', sharkGltf.animations.map((a) => a.name).join(', '))
    }
  }

  /** 启动资源进度：总任务 = 各模型任务 + 角色模型（由 boat 单独载入） */
  assetProgress() {
    const total = (this.assetTotal || 0) + 1
    const pending = this.assetJobs?.size || 0
    const heroDone = this.boat?.isHeroSettled?.() === true ? 1 : 0
    return { done: Math.max(0, total - pending - 1) + heroDone, total }
  }

  /** 进入游戏前是否所有启动模型都已载入并替换完成（角色、鲨鱼、木船、鱼群、海岛环境与道具） */
  allModelsReady() {
    return this.modelsReady() && (this.assetJobs?.size || 0) === 0 && this.boat?.isHeroSettled?.() === true
  }

  async loadAssets() {
    const loader = new GLTFLoader()
    // 每个模型独立加载，贴图缺失时保留对应的原外形。
    /* 资源路径统一用 BASE_URL 拼接：托管平台可能把作品放在子路径下，
     * 写死 '/models/' 会导致 404。vite 的 base 已设为 './'。 */
    const modelBase = `${import.meta.env.BASE_URL}models/`
    /* 所有启动模型统一登记到 assetJobs：
     * 开始按钮会等全部模型载入并替换完成后再允许进入游戏，
     * 这样点进游戏时角色、鱼群、木船、海岛与海岸道具都是成品模型，不会先露出程序化占位。 */
    this.assetJobs = new Set()
    this.assetTotal = 0
    const track = (name, promise) => {
      this.assetJobs.add(name)
      this.assetTotal++
      return Promise.resolve(promise).catch(() => {}).finally(() => this.assetJobs.delete(name))
    }
    const jobs = []
    // 礁鲨：核心模型，优先请求（含三次重试）
    jobs.push(track('shark', this.loadSharkAssets(loader, modelBase)))
    // 人鱼公主模型（GLB + 外置贴图）：提前载好，进王国时直接替换程序化人鱼
    jobs.push(track('princess', import('./princessModel.js').then(m => m.preloadPrincess()).catch(e => {
      console.warn('人鱼公主模型加载失败，保留程序化人鱼:', e)
    })))
    // 木船、小丑鱼、海龟
    for (const name of ['rowboat', 'clownfish', 'sea-turtle']) {
      jobs.push(track(`upgrade:${name}`, (async () => {
        try {
          const { scene } = await loader.loadAsync(`${modelBase}${name}.glb`)
          if (name === 'rowboat') {
            this._shipModel = scene
            this.boat.setShipModel(scene)
            // 如果好友先一步进房、木船模型还没加载完，补挂到好友的船上
            if (this.remoteBoat) {
              try { this.remoteBoat.setShipModel(scene.clone(true)) } catch (e) { console.warn('好友木船模型附加失败', e) }
            }
          } else {
            const model = scene.getObjectByProperty('isMesh', true)
            if (!model?.material.map || !model.material.roughnessMap || !model.morphTargetInfluences?.length) {
              throw new Error('生物贴图或形变数据缺失')
            }
            const clown = name === 'clownfish'
            if (clown) {
              // 保留模型原始节点缩放并按单位长度（1.875）等比放大：
              // 之前用 setScalar 直接覆盖 0.0548 的原始缩放，等效放大近 300 倍，
              // 导致小丑鱼变成海里的“巨型红鱼”。现在最终长度 = 1.875 × 鱼群 this.scale。
              const box = new THREE.Box3().setFromObject(model)
              const len = box.max.z - box.min.z
              if (!(len > 0)) throw new Error('小丑鱼尺寸异常')
              model.scale.multiplyScalar(Fish.MODEL_LENGTH / len)
              model.position.y = -model.scale.y * 0.032
              Fish.clownModel = model
              for (const fish of this.fish) fish.useClownModel()
            } else {
              model.scale.setScalar(2.3 / 1.2)
              model.position.y = -model.scale.y * 0.28
              for (const turtle of this.turtles) turtle.useTurtleModel(model)
            }
          }
          this.redrawPaused = true
        } catch (error) {
          console.warn(`保留原模型 ${name}`, error)
        }
      })()))
    }
    // 海岛环境：礁石、海草、海岸道具（遮阳伞、躺椅、货箱、棕榈树、螃蟹等）
    jobs.push(track('environment', this.ocean.loadEnvironment(loader, modelBase).catch(e => {
      console.warn('环境模型加载失败，保留程序化环境:', e)
    })))
    // 可捕获的大白鲨与各鱼类模型（与巡游的礁鲨是两种独立对象）
    for (const { id } of FISH_TYPES) {
      if (id === 'clown') continue
      const file = id === 'shark' ? 'great-white-shark' : id
      jobs.push(track(`fish:${id}`, loader.loadAsync(`${modelBase}coast/${file}.glb`).then(gltf => {
        Fish.registerCoastModel(id, gltf, this.fish)
        this.redrawPaused = true
      }).catch(error => console.warn(`保留原鱼类模型 ${id}`, error))))
    }
    await Promise.all(jobs)
    // 异步模型（礁石、鲨鱼、海岸道具）进来后再补一遍着色器
    installObjectShaders(this.scene)
    const total = { materials: 0, kinds: {} }
    const seen = new Set()
    this.scene.traverse((o) => {
      const raw = o.material
      if (!raw) return
      for (const m of (Array.isArray(raw) ? raw : [raw])) {
        if (!m || !m.userData || !m.userData.oshApplied || seen.has(m.uuid)) continue
        seen.add(m.uuid)
        total.materials++
        const k = m.userData.oshKind
        total.kinds[k] = (total.kinds[k] || 0) + 1
      }
    })
    this.shaderStats = total
    console.log('[shaders] 物体着色器已覆盖', total.materials, '个材质:', total.kinds)
  }
}

