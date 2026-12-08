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
 *  → key → rescue → done。对白 / HUD 通过 hooks 交给 Vue 显示。
 * ============================================================
 */
import * as THREE from 'three'
import { KINGDOM, KEY, JEWELS, JEWEL_COUNT } from './kingdomConfig.js'
import { createMermaid, measureHero } from './mermaid.js'
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js'
import { rand, randInt, clamp, smoothLerp } from './utils.js'
import { patchKingdomMaterial, patchJewelMaterial, updateKingdomShaders } from './kingdomShaders.js'

const SEABED_Y = KINGDOM.seabedY
const ISLAND_TOP = KINGDOM.island.top   // 岛顶高度：出生点就站在这上面
const PLAYER_H = 1.35                   // 人鱼在世界里的身高（米）
const P_Y_OFF = PLAYER_H * 0.5          // 玩家坐标记在身体中心，模型原点在脚底
const TARGET = new THREE.Vector3(KINGDOM.cage.x, KINGDOM.cage.y, KINGDOM.cage.z)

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
  return base + t1 * 10 + (t2 - t1 * 0.35) * 4.2 + t3 * 2.4
}

/* ------------------------------------------------------------
 *  材质工厂：整套场景只用这几种，减少着色器程序数量
 * ---------------------------------------------------------- */
function makeMats() {
  const m = {
    pearl: new THREE.MeshStandardMaterial({ color: 0xf3ece0, roughness: 0.34, metalness: 0.12, emissive: 0x1b2a33, emissiveIntensity: 0.35 }),
    pearlWarm: new THREE.MeshStandardMaterial({ color: 0xfff2dc, roughness: 0.30, metalness: 0.16, emissive: 0x2a1d10, emissiveIntensity: 0.4 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xffd277, roughness: 0.22, metalness: 0.95, emissive: 0x4a2f00, emissiveIntensity: 0.55 }),
    goldSoft: new THREE.MeshStandardMaterial({ color: 0xffe3a8, roughness: 0.38, metalness: 0.7, emissive: 0x3a2500, emissiveIntensity: 0.35 }),
    coral: new THREE.MeshStandardMaterial({ color: 0xff9db8, roughness: 0.62, metalness: 0.05, emissive: 0x3a1020, emissiveIntensity: 0.3 }),
    coral2: new THREE.MeshStandardMaterial({ color: 0xffb27a, roughness: 0.6, metalness: 0.05, emissive: 0x3a1608, emissiveIntensity: 0.3 }),
    violet: new THREE.MeshStandardMaterial({ color: 0xb79bff, roughness: 0.5, metalness: 0.15, emissive: 0x1a0f3a, emissiveIntensity: 0.35 }),
    stone: new THREE.MeshStandardMaterial({ color: 0x2a4a63, roughness: 0.82, metalness: 0.1 }),
    window: new THREE.MeshStandardMaterial({ color: 0x9ff0ff, emissive: 0x49d8ff, emissiveIntensity: 2.4, roughness: 0.3, metalness: 0.1 }),
    windowWarm: new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffab3d, emissiveIntensity: 2.2, roughness: 0.3, metalness: 0.1 }),
  }
  // 每一种材质挂上自己的 GLSL（珍珠虹彩 / 金饰高光 / 珊瑚孔隙 / 石材水渍 / 窗光呼吸）
  patchKingdomMaterial(m.pearl, 'pearl')
  patchKingdomMaterial(m.pearlWarm, 'pearl')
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
    this.missionDone = false
    this.cardVisible = false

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
    s.fog = new THREE.FogExp2(0x0b3550, 0.0125)
    s.background = new THREE.Color(0x0b3550)

    this.buildLights()
    this.buildSky()
    this.buildSeaSurface()
    this.buildIsland()
    this.buildSeabed()
    this.buildRays()
    this.buildCity()
    this.buildPalace()
    this.buildPrincessRoom()
    this.buildTreasureFloor()
    this.buildJewels()
    this.buildDecor()
    this.buildBubbles()
    this.buildGuide()
    this.buildPlayer()
    this.buildFish()
  }

  buildLights() {
    const s = this.scene
    // 水面透过来的天光：上面偏青，下面深蓝
    const hemi = new THREE.HemisphereLight(0x9fe0f0, 0x0a1c28, 1.75)
    s.add(hemi)
    // 主光：从水面斜射下来，给建筑和珠宝明确的明暗
    const sun = new THREE.DirectionalLight(0xcdf1ff, 2.3)
    sun.position.set(40, 120, 60)
    sun.target.position.set(0, SEABED_Y, -40)
    s.add(sun, sun.target)
    // 补一盏暖光，给宫殿的金饰一点反射
    const warm = new THREE.DirectionalLight(0xffd7a4, 1.05)
    warm.position.set(-60, 40, -140)
    s.add(warm)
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
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop; uniform vec3 uHorizon;
        varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uTop, pow(h, 0.42));
          col = mix(col, uHorizon * 1.04, pow(1.0 - h, 14.0) * 0.9);
          // 太阳
          float sun = pow(max(dot(d, normalize(vec3(0.35, 0.55, 0.6))), 0.0), 320.0);
          col += vec3(1.0, 0.96, 0.86) * sun * 2.2;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
    this.sky = new THREE.Mesh(geo, mat)
    this.sky.frustumCulled = false
    this.scene.add(this.sky)
  }

  buildSeaSurface() {
    // 海面：从水下往上看是一层亮膜，从水上往下看是青绿色的海
    const geo = new THREE.PlaneGeometry(1400, 1400, 64, 64)
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      uniforms: { uTime: { value: 0 } },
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
          vec3 deep = vec3(0.055, 0.32, 0.45);
          vec3 bright = vec3(0.55, 0.92, 0.95);
          vec3 col = mix(deep, bright, smoothstep(0.35, 0.95, n) * 0.75);
          // 从水下看：更强的高光，像一扇发亮的天窗
          float fromBelow = step(cameraPosition.y, vW.y + 0.001);
          // 从水下抬头看：海面像一扇晃动的天窗，用噪声做出流动的光纹
          float web = noise(p * 6.0 + vec2(uTime * 0.12, uTime * 0.09));
          web *= noise(p * 12.0 - vec2(uTime * 0.15, 0.0));
          float streak = smoothstep(0.12, 0.34, web);
          vec3 below = mix(bright * 0.55, bright * 1.45, streak);
          col = mix(col * 0.50, below, fromBelow * 0.85);
          float a = mix(0.97, 0.52, fromBelow);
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
    const sandGeo = new THREE.SphereGeometry(isl.r, 40, 18, 0, Math.PI * 2, 0, Math.PI * 0.5)
    const sandMat = patchKingdomMaterial(new THREE.MeshStandardMaterial({ color: 0xf2d9a8, roughness: 0.95, metalness: 0 }), 'sand')
    const sand = new THREE.Mesh(sandGeo, sandMat)
    sand.scale.set(1, 0.135, 1)          // 很扁：低矮的海岸沙丘，不是馒头山
    sand.position.y = ISLAND_TOP - isl.r * 0.135
    g.add(sand)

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
    // 两棵椰子树（简版：干 + 叶）
    for (let i = 0; i < 2; i++) {
      const a = 1.2 + i * 2.4
      const x = Math.cos(a) * isl.r * 0.45
      const z = Math.sin(a) * isl.r * 0.45
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.3, 5.4, 8),
        new THREE.MeshStandardMaterial({ color: 0x9a7a52, roughness: 0.9 })
      )
      trunk.position.set(x, 2.7, z)
      trunk.rotation.z = rand(-0.1, 0.1)
      g.add(trunk)
      const leafMat = new THREE.MeshStandardMaterial({ color: 0x2fa86a, roughness: 0.8, side: THREE.DoubleSide })
      for (let k = 0; k < 6; k++) {
        const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.42, 3.0, 4), leafMat)
        leaf.position.set(x, 5.3, z)
        leaf.rotation.set(0, (k / 6) * Math.PI * 2, 0)
        leaf.rotateX(1.15)
        leaf.scale.z = 0.22
        g.add(leaf)
      }
    }

    g.position.set(isl.x, 0, isl.z)
    this.scene.add(g)
    this.islandGroup = g
  }

  buildSeabed() {
    const geo = new THREE.PlaneGeometry(560, 560, 150, 150)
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
    this.plazaRings = [ringA]
    const ringB = new THREE.Mesh(new THREE.TorusGeometry(24, 0.30, 8, 80), this.mats.gold)
    ringB.rotation.x = -Math.PI / 2
    ringB.position.set(c.x, baseY + 2.75, c.z)
    city.add(ringB)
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
      { n: 7, r0: 34, r1: 44, s0: 0.52, s1: 0.62, ph: 0.2 },
      // 中圈：主街两侧的联排宫殿
      { n: 9, r0: 52, r1: 68, s0: 0.66, s1: 0.86, ph: 1.1 },
      // 外圈：外围的大宅与塔楼（地势最低）
      { n: 10, r0: 82, r1: 106, s0: 0.85, s1: 1.15, ph: 2.3 },
    ]
    for (const ring of rings) {
      for (let i = 0; i < ring.n; i++) {
        const a = (i / ring.n) * Math.PI * 2 + ring.ph
        const r = ring.r0 + (ring.r1 - ring.r0) * ((i % 3) / 2)
        const x = p.x + Math.cos(a) * r
        const z = p.z + Math.sin(a) * r * 0.92
        const sc = ring.s0 + (ring.s1 - ring.s0) * (((i * 7) % 5) / 4)
        // 房子背对中心，门窗朝向主街
        this.buildTower(city, x, bedHeight(x, z), z, sc, a + Math.PI, i + (ring.ph > 1 ? 1 : 0))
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
    this.cityGroup = city
  }

  /** 一座标准宫殿塔楼：台基 + 柱列 + 拱窗 + 穹顶 + 尖塔 */
  buildTower(parent, x, y, z, scale = 1, rotY = 0, variant = 0) {
    const g = new THREE.Group()
    g.position.set(x, y, z)
    g.rotation.y = rotY
    g.scale.setScalar(scale)
    /* 三种配色轮着来：珍珠白 / 珊瑚粉 / 淡金，一座城才不会像复制粘贴 */
    const domes = [this.mats.pearlWarm, this.mats.coral, this.mats.pearl]
    const domeMat = domes[variant % 3]
    const bodyMat = variant % 3 === 1 ? this.mats.pearl : this.mats.pearlWarm

    const R = 6.4
    // 台基
    put(g, new THREE.CylinderGeometry(R * 1.25, R * 1.45, 2.2, 20), this.mats.pearl, 0, 1.1, 0)
    // 柱列
    const nCol = 10
    for (let i = 0; i < nCol; i++) {
      const a = (i / nCol) * Math.PI * 2
      const cx = Math.cos(a) * R
      const cz = Math.sin(a) * R
      put(g, new THREE.CylinderGeometry(0.46, 0.54, 11, 10), bodyMat, cx, 8.4, cz)
      put(g, new THREE.CylinderGeometry(0.72, 0.72, 0.5, 12), this.mats.gold, cx, 14.1, cz)
    }
    // 内墙（比柱子矮，形成围廊）
    put(g, new THREE.CylinderGeometry(R - 0.9, R - 0.9, 10.4, 24), bodyMat, 0, 8.1, 0)
    // 拱窗
    for (let i = 0; i < nCol; i++) {
      const a = ((i + 0.5) / nCol) * Math.PI * 2
      const wx = Math.cos(a) * (R - 0.86)
      const wz = Math.sin(a) * (R - 0.86)
      const w = put(g, new THREE.PlaneGeometry(1.5, 3.4), this.mats.window, wx, 7.6, wz)
      w.lookAt(new THREE.Vector3(wx * 2, 7.6, wz * 2))
    }
    // 檐口
    put(g, new THREE.CylinderGeometry(R + 0.9, R + 0.9, 0.7, 28), this.mats.gold, 0, 14.4, 0)
    // 穹顶
    const dome = new THREE.Mesh(new THREE.SphereGeometry(R + 0.1, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.52), domeMat)
    dome.position.y = 14.7
    dome.scale.y = 0.95
    g.add(dome)
    // 穹顶尖
    put(g, new THREE.ConeGeometry(0.9, 5.2, 12), this.mats.gold, 0, 22.4, 0)
    const tip = put(g, new THREE.SphereGeometry(0.62, 14, 10), this.mats.window, 0, 25.2, 0)
    tip.material = this.mats.window

    // 屋顶珊瑚：从穹顶侧面长出来，是这座城最有辨识度的一笔
    for (let i = 0; i < 3; i++) {
      const a = rand(0, Math.PI * 2)
      const rr = (R + 0.1) * rand(0.45, 0.8)
      put(g, new THREE.ConeGeometry(rand(0.35, 0.6), rand(2.0, 4.2), 5),
        i % 2 ? this.mats.coral2 : this.mats.coral,
        Math.cos(a) * rr, 16.2, Math.sin(a) * rr, rand(-0.3, 0.3), 0, rand(-0.3, 0.3))
    }

    // 珊瑚装饰：贴着台基插一圈
    for (let i = 0; i < 6; i++) {
      const a = rand(0, Math.PI * 2)
      const r = R * rand(1.35, 1.7)
      put(g, new THREE.ConeGeometry(0.5, rand(2.2, 4.0), 6), i % 2 ? this.mats.coral : this.mats.coral2,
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
    g.scale.setScalar(0.60)      // 台地抬高了 10 米，宫殿收到 0.6 仍比民居高出一大截

    // 台基（三层，向上收）
    for (let i = 0; i < 3; i++) {
      const r = 30 - i * 5
      put(g, new THREE.CylinderGeometry(r, r + 1.6, 2.4, 40), this.mats.pearl, 0, 1.2 + i * 2.4, 0)
    }
    // 台阶
    for (let i = 0; i < 7; i++) {
      put(g, new THREE.BoxGeometry(14 - i * 0.6, 0.9, 1.6), this.mats.pearlWarm, 0, 0.4 + i * 0.85, 16 + i * 1.5)
    }

    // 主殿：一圈高柱 + 墙 + 拱门
    const R = 16
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2
      const cx = Math.cos(a) * R
      const cz = Math.sin(a) * R
      put(g, new THREE.CylinderGeometry(0.85, 0.95, 20, 12), this.mats.pearlWarm, cx, 18, cz)
      put(g, new THREE.CylinderGeometry(1.25, 1.25, 0.8, 14), this.mats.gold, cx, 28.2, cz)
      put(g, new THREE.CylinderGeometry(1.1, 1.1, 0.7, 14), this.mats.gold, cx, 7.6, cz)
    }
    // 中庭地面：宫殿里是空的，从柱廊能一眼看到里面的囚室
    put(g, new THREE.CylinderGeometry(R - 1.0, R - 1.0, 0.6, 40), this.mats.pearlWarm, 0, 0.3, 0)

    // 大殿门（朝 +z 对着广场）
    put(g, new THREE.BoxGeometry(9, 13, 0.6), this.mats.windowWarm, 0, 13.4, R - 0.7)
    put(g, new THREE.TorusGeometry(4.5, 0.55, 8, 24, Math.PI), this.mats.gold, 0, 19.9, R - 0.7)

    // 檐口 + 主穹顶
    put(g, new THREE.CylinderGeometry(R + 2.4, R + 2.4, 1.4, 44), this.mats.gold, 0, 27.6, 0)
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(R + 0.6, 36, 22, 0, Math.PI * 2, 0, Math.PI * 0.5),
      this.mats.pearlWarm
    )
    dome.position.y = 28.3
    dome.scale.y = 1.15
    g.add(dome)
    // 穹顶上的金脊（8 条）
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2
      const rib = new THREE.Mesh(new THREE.TorusGeometry(R + 0.7, 0.22, 6, 40, Math.PI * 0.5), this.mats.gold)
      rib.position.y = 28.3
      rib.rotation.y = a
      rib.rotation.z = Math.PI / 2
      g.add(rib)
    }
    // 顶冠 + 明珠 + 第二层金冠（比民居高出一截）
    put(g, new THREE.CylinderGeometry(6.0, 7.6, 1.0, 24), this.mats.gold, 0, 41.4, 0)
    put(g, new THREE.ConeGeometry(4.6, 6.2, 16), this.mats.gold, 0, 45.0, 0)
    put(g, new THREE.ConeGeometry(2.4, 9, 14), this.mats.gold, 0, 47.5, 0)
    const crownOrb = put(g, new THREE.SphereGeometry(1.5, 18, 14), this.mats.window, 0, 51.6, 0)
    this.crownOrb = crownOrb
    // 冠上的八颗明珠
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2
      put(g, new THREE.SphereGeometry(0.55, 12, 10), this.mats.pearl, Math.cos(a) * 6.2, 42.2, Math.sin(a) * 6.2)
    }

    // 两侧副塔
    for (const sx of [-1, 1]) {
      const tower = this.buildTower(g, sx * 23, 2, 4, 0.92, 0)
      tower.rotation.y = sx * 0.15
    }

    // 殿前广场 + 祭坛（公主的房间就建在上面）
    const altar = new THREE.Mesh(
      new THREE.CylinderGeometry(7.4, 8.6, 2.6, 8),
      new THREE.MeshStandardMaterial({ color: 0xf7efdf, roughness: 0.45, metalness: 0.15 })
    )
    altar.position.set(0, 1.3, 30)
    g.add(altar)
    const altarRing = new THREE.Mesh(new THREE.TorusGeometry(7.0, 0.28, 8, 40), this.mats.window)
    altarRing.rotation.x = -Math.PI / 2
    altarRing.position.set(0, 2.7, 30)
    g.add(altarRing)

    // 地面装饰：环绕宫殿的珊瑚花园
    for (let i = 0; i < 18; i++) {
      const a = rand(0, Math.PI * 2)
      const r = rand(20, 30)
      const cx = Math.cos(a) * r
      const cz = Math.sin(a) * r
      put(g, new THREE.ConeGeometry(0.7, rand(2.4, 5.2), 6), i % 3 ? this.mats.coral : this.mats.violet,
        cx, 3, cz, rand(-0.25, 0.25), 0, rand(-0.25, 0.25))
    }

    this.scene.add(g)
    this.palaceGroup = g
    // 祭坛在宫殿局部坐标 (0, 1.3, 30)，乘上整体缩放才是它的世界位置
    const s62 = g.scale.x
    this.altarWorld = new THREE.Vector3(p.x, y + (1.3 + 1.3) * s62, p.z + 30 * s62)
    // 囚室就摆在宫殿正中间：最豪华的那间屋子的中央
    this.cageWorld = new THREE.Vector3(p.x, y + 0.6 * s62, p.z)
  }

  // ---------------- 囚禁公主的房间与公主 ----------------
  buildPrincessRoom() {
    const g = new THREE.Group()
    const cw = this.cageWorld || new THREE.Vector3(KINGDOM.cage.x, KINGDOM.cage.y, KINGDOM.cage.z)
    g.position.copy(cw)

    /* 房间尺度：站在祭坛上，正面（+z）开门，其余三面用半透的珍珠玻璃围起来，
       既像“屋子”，又能让人从外面看见里面的人鱼公主 */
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

    /* 后侧五面墙：半透珍珠玻璃 + 拱形窗 + 金色窗框
       （0 号面留给门，其余从 1 到 6 号面围起来，7 号面在门另一侧） */
    const panelMat = new THREE.MeshStandardMaterial({
      color: 0xdff3f8, roughness: 0.16, metalness: 0.28,
      transparent: true, opacity: 0.30, side: THREE.DoubleSide, depthWrite: false,
    })
    patchKingdomMaterial(panelMat, 'glass')
    const wallAngles = [1, 2, 3, 4, 5, 6]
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
      // 拱形发光窗：贴在墙板中段，让房间从外面看是有“人气”的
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

    /* 双开金门：绕各自的铰链往外转 */
    const doorW = 1.55
    const doorH = 4.4
    const doors = []
    for (const sx of [-1, 1]) {
      const hinge = new THREE.Group()
      hinge.position.set(sx * doorW, y0, R)
      const leaf = new THREE.Group()
      const slab = new THREE.Mesh(new THREE.BoxGeometry(doorW, doorH, 0.16), this.mats.gold)
      slab.position.set(-sx * doorW / 2, doorH / 2, 0)
      leaf.add(slab)
      // 门上的浮雕：三道横条 + 中央宝珠
      for (let i = 0; i < 3; i++) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(doorW * 0.78, 0.1, 0.06), this.mats.goldSoft)
        bar.position.set(-sx * doorW / 2, doorH * (0.22 + i * 0.26), 0.1)
        leaf.add(bar)
      }
      const gem = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 10), this.mats.pearl)
      gem.position.set(-sx * doorW / 2, doorH * 0.55, 0.16)
      gem.scale.z = 0.6
      leaf.add(gem)
      hinge.add(leaf)
      g.add(hinge)
      doors.push({ hinge, sx })
    }
    this.roomDoors = doors
    this.door = doors[0].hinge      // 兼容旧字段

    /* 门楣：金色拱 + 一排小珠子 */
    put(g, new THREE.TorusGeometry(1.62, 0.16, 8, 24, Math.PI), this.mats.gold, 0, y0 + doorH + 0.1, R)
    for (let i = 0; i < 5; i++) {
      const a = Math.PI * (0.1 + 0.2 * i)
      put(g, new THREE.SphereGeometry(0.13, 10, 8), this.mats.pearl,
        Math.cos(a) * 1.62, y0 + doorH + 0.1 + Math.sin(a) * 1.62, R)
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

    /* 门内的一挂珠帘：门一开就垂在门口，是人鱼国特有的门饰 */
    const curtain = new THREE.Group()
    for (let i = 0; i < 13; i++) {
      const x = -doorW + 0.22 + i * 0.236
      for (let j = 0; j < 7; j++) {
        const bead = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 6), this.mats.pearl)
        bead.position.set(x, y0 + doorH - 0.35 - j * 0.30, R - 0.12)
        bead.scale.y = 0.85
        curtain.add(bead)
      }
    }
    g.add(curtain)
    this.curtain = curtain

    /* 室内：暖光 + 一圈珠宝堆（她被困在这里，但仍是公主的待遇） */
    const lamp = new THREE.PointLight(0xffd9a0, 8, 16, 2)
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
      put(g, new THREE.ConeGeometry(rand(0.22, 0.38), rand(1.2, 2.8), 6),
        i % 3 ? this.mats.coral : this.mats.coral2,
        Math.cos(a) * r, 0.2, Math.sin(a) * r, rand(-0.2, 0.2), 0, rand(-0.2, 0.2))
    }

    this.scene.add(g)
    this.cage = g

    // 公主：同款人鱼，金色尾巴 + 王冠，站在屋里
    const princess = createMermaid(this.heroRoot, { height: PLAYER_H })
    princess.uniforms.uTop.value.set('#ffe7b0')
    princess.uniforms.uTip.value.set('#ffc04d')
    princess.uniforms.uGlow.value.set('#fff0bf')
    princess.root.scale.setScalar(0.92)
    const crown = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.035, 8, 20), this.mats.gold)
    crown.position.set(0, 1.52, 0)
    crown.rotation.x = Math.PI / 2
    princess.root.add(crown)
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.16, 6), this.mats.gold)
      spike.position.set(Math.cos(a) * 0.19, 1.6, Math.sin(a) * 0.19)
      princess.root.add(spike)
    }
    princess.root.position.set(0, y0, 0)
    princess.root.rotation.y = Math.PI * 0.85
    g.add(princess.root)
    this.princess = princess
    this.princessHome = new THREE.Vector3(0, y0, 0)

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
    gemShape(new THREE.OctahedronGeometry(0.16, 0), diamondMat, 620, 19,
      0.10, () => palette[randInt(0, palette.length - 1)], () => rand(0.8, 2.0))
    // 祖母绿（二十面体）
    gemShape(new THREE.IcosahedronGeometry(0.15, 0), diamondMat, 340, 20,
      0.08, () => ['#8dffc9', '#4fd6a0', '#b8ffe6'][randInt(0, 2)], () => rand(0.8, 1.8))
    // 珍珠
    gemShape(new THREE.SphereGeometry(0.13, 10, 8), pearlMat, 360, 21,
      0.06, () => ['#fff6e8', '#ffe8f2', '#e6f4ff', '#fff0c8'][randInt(0, 3)], () => rand(0.85, 1.9))
    // 金币（薄圆柱）
    const coinGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.022, 10)
    gemShape(coinGeo, coinMat, 420, 22, 0.05, () => '#ffcf5e', () => rand(0.9, 1.8))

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
    // 按权重分配数量
    const totalW = JEWELS.reduce((a, j) => a + j.weight, 0)
    const plan = JEWELS.map((j) => ({ j, n: Math.round((j.weight / totalW) * JEWEL_COUNT) }))

    const geoByShape = {
      gem: new THREE.OctahedronGeometry(0.5, 0),
      pearl: new THREE.IcosahedronGeometry(0.5, 2),
      shell: new THREE.SphereGeometry(0.5, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.6),
      necklace: new THREE.TorusGeometry(0.55, 0.09, 8, 26),
      crown: new THREE.ConeGeometry(0.5, 0.7, 6),
    }

    const dummy = new THREE.Object3D()
    for (const { j, n } of plan) {
      const geo = geoByShape[j.shape]
      const mat = patchJewelMaterial(new THREE.MeshStandardMaterial({
        color: new THREE.Color(j.color),
        emissive: new THREE.Color(j.emissive),
        emissiveIntensity: 1.5,
        metalness: j.shape === 'pearl' ? 0.25 : 0.65,
        roughness: j.shape === 'pearl' ? 0.18 : 0.12,
      }))
      const mesh = new THREE.InstancedMesh(geo, mat, n)
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      mesh.frustumCulled = false
      this.scene.add(mesh)

      for (let i = 0; i < n; i++) {
        // 分布：宫内 25%、广场 30%、外围 45%
        let x, z
        if (i % 10 < 3) {
          x = KINGDOM.palace.x + rand(-34, 34)
          z = KINGDOM.palace.z + rand(-6, 34)
        } else if (i % 10 < 6) {
          x = KINGDOM.city.x + rand(-62, 62)
          z = KINGDOM.city.z + rand(-62, 62)
        } else {
          const a = rand(0, Math.PI * 2)
          const r = rand(70, 210)
          x = KINGDOM.city.x + Math.cos(a) * r
          z = KINGDOM.city.z + Math.sin(a) * r * 0.9
        }
        const y = bedHeight(x, z) + 0.55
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
    const coralMats = [this.mats.coral, this.mats.coral2, this.mats.violet]
    for (let i = 0; i < 220; i++) {
      const a = rand(0, Math.PI * 2)
      const r = rand(24, 230)
      const x = KINGDOM.city.x + Math.cos(a) * r
      const z = KINGDOM.city.z + Math.sin(a) * r * 0.92
      const y = bedHeight(x, z)
      const kind = i % 3
      if (kind === 0) {
        // 珊瑚枝：几根锥体簇在一起
        const grp = new THREE.Group()
        for (let k = 0; k < 4; k++) {
          const h = rand(1.2, 4.2)
          const c = new THREE.Mesh(new THREE.ConeGeometry(rand(0.16, 0.34), h, 5), coralMats[i % 3])
          c.position.set(rand(-0.6, 0.6), h / 2, rand(-0.6, 0.6))
          c.rotation.set(rand(-0.3, 0.3), rand(0, 3), rand(-0.3, 0.3))
          grp.add(c)
        }
        grp.position.set(x, y, z)
        g.add(grp)
      } else if (kind === 1) {
        // 海草：细长锥体，随水摆（静态摆一个角度）
        const h = rand(2.4, 7)
        const c = new THREE.Mesh(
          new THREE.ConeGeometry(rand(0.12, 0.26), h, 4),
          patchKingdomMaterial(new THREE.MeshStandardMaterial({ color: i % 2 ? 0x2f9c74 : 0x3fb98a, roughness: 0.75 }), 'coral')
        )
        c.position.set(x, y + h / 2, z)
        c.rotation.z = rand(-0.22, 0.22)
        c.rotation.x = rand(-0.22, 0.22)
        g.add(c)
      } else {
        // 扇贝：半圆薄片
        const s = new THREE.Mesh(
          new THREE.SphereGeometry(rand(0.6, 1.5), 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.45),
          patchKingdomMaterial(new THREE.MeshStandardMaterial({ color: 0xf6dfe6, roughness: 0.4, metalness: 0.2, side: THREE.DoubleSide }), 'pearl')
        )
        s.position.set(x, y + 0.2, z)
        s.rotation.set(rand(-0.2, 0.2), rand(0, 3), rand(-0.2, 0.2))
        s.scale.y = 0.45
        g.add(s)
      }
    }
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
    // 拿到钥匙后出现的指引箭头：始终悬在玩家前方，指向公主的房间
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
    beam.position.set(KINGDOM.palace.x, 0, KINGDOM.palace.z + 30 * 0.62)
    beam.visible = false
    this.beam = beam
    this.scene.add(beam)
  }

  buildPlayer() {
    this.mermaid = createMermaid(this.heroRoot, { height: PLAYER_H })
    this.player = this.mermaid.root
    this.player.position.set(this.pos.x, this.pos.y - P_Y_OFF, this.pos.z)
    this.player.rotation.y = this.yaw
    this.player.visible = false      // 出生在岛上时还是人形，见 bodyHuman
    this.scene.add(this.player)

    // 站在岛上时用「人形」：克隆主角，按实测身高归一，脚底贴在岛顶
    if (this.heroRoot) {
      const human = skeletonClone(this.heroRoot)
      human.visible = true
      const m = measureHero(human)
      const hs = PLAYER_H / Math.max(0.001, m.height)
      human.scale.multiplyScalar(hs)
      human.position.set(0, -m.footY * hs, 0)
      const wrap = new THREE.Group()
      wrap.add(human)
      wrap.position.set(this.pos.x, ISLAND_TOP, this.pos.z)
      wrap.rotation.y = Math.PI
      this.scene.add(wrap)
      this.human = wrap
    }
  }

  buildFish() {
    // 简化鱼群：几组 instanced 小鱼，绕城缓慢巡游
    const geo = new THREE.SphereGeometry(0.5, 10, 8)
    geo.scale(0.22, 0.34, 0.9)
    const mat = patchKingdomMaterial(
      new THREE.MeshStandardMaterial({ color: 0x9fe8ff, emissive: 0x1a6b8a, emissiveIntensity: 0.5, roughness: 0.38 }),
      'fish'
    )
    const N = 160
    const mesh = new THREE.InstancedMesh(geo, mat, N)
    mesh.frustumCulled = false
    this.schoolA = new THREE.Group()
    this.schoolA.add(mesh)
    this.scene.add(this.schoolA)
    this.fishMesh = mesh
    this.fishData = []
    const dummy = new THREE.Object3D()
    for (let i = 0; i < N; i++) {
      const a = rand(0, Math.PI * 2)
      const r = rand(10, 60)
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
    if (k === ' ') {
      if (this.phase === 'collect' || this.phase === 'key') this.tryPickup()
      else if (this.nearCage && this.hasKey && this.phase === 'key') this.startRescue()
    }
  }

  /** 左键：推进对白 / 收下技能卡 */
  advance() {
    if (this.phase === 'intro' || this.phase === 'quest') {
      if (!this.dialogue.active) return
      this.dialogue.index++
      if (this.dialogue.index >= this.dialogue.lines.length) {
        this.endDialogue()
      } else {
        this.hooks.onDialogue?.({ ...this.dialogue })
      }
      return
    }
    if (this.cardVisible) {
      this.cardVisible = false
      this.hooks.onSkillCard?.(false)
      this.phase = 'ready'
      this.hooks.onHint?.('按 W A S D 潜入海中')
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
      setTimeout(() => {
        this.cardVisible = true
        this.hooks.onSkillCard?.(true)
      }, 320)
    } else if (this.dialogue.kind === 'quest') {
      this.phase = 'collect'
      this.hooks.onHint?.('拾取珠宝：空格键')
    }
  }

  /** 入水：人形换成美人鱼，开始水下活动 */
  dive() {
    if (this.phase !== 'ready') return
    this.phase = 'dive'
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

  startRescue() {
    if (this.rescueT >= 0) return
    this.rescueT = 0
    this.phase = 'rescue'
    this.hooks.onRescueStart?.()
  }

  // ============================================================
  //  每帧更新
  // ============================================================
  update(dt, t) {
    this.t = t
    this.updateCameraFog(dt)
    this.updatePlayer(dt, t)
    this.updateCamera(dt)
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
    const fogCol = new THREE.Color(0x9cd8e8).lerp(new THREE.Color(0x0b3550), under)
    this.scene.fog.color.copy(fogCol)
    this.scene.fog.density = 0.0035 + under * 0.0085
    this.scene.background.copy(fogCol)
    this.sea.visible = true
    // 光柱 / 气泡只在水下有意义
    this.rays.visible = under > 0.35
    this.bubbles.visible = under > 0.2
  }

  updatePlayer(dt, t) {
    const P = this.player
    if (!P) return

    // 出生在岛上：站着不动，等对白
    if (this.phase === 'intro' || this.phase === 'card' || this.phase === 'ready') {
      if (this.human) {
        this.human.position.set(this.pos.x, ISLAND_TOP, this.pos.z)
        this.human.rotation.y = this.yaw
        this.human.visible = true
      }
      P.visible = false
      // 已经可以看向四周
      if (this.phase === 'ready') {
        const k = this.keys
        if (k.has('w') || k.has('a') || k.has('s') || k.has('d')) this.dive()
      }
      return
    }

    // 入水过渡：人形淡出 → 人鱼出现
    if (this.transformT > 0 && this.transformT < 1) {
      this.transformT = Math.min(1, this.transformT + dt / 1.1)
      const k = this.transformT
      if (this.human) {
        this.human.visible = k < 0.4
        this.human.position.y = ISLAND_TOP + k * 1.2
      }
      P.visible = true
      P.scale.setScalar(0.85 + 0.15 * k)
      this.pos.y = smoothLerp(this.pos.y, -1.2, 3.0, dt)
      P.position.set(this.pos.x, this.pos.y - P_Y_OFF, this.pos.z)
      this.mermaid.update(dt, t, { moving: false })
      return
    }

    // ---- 正常游动 ----
    const k = this.keys
    const fwd = new THREE.Vector3(-Math.sin(this.camYaw) * Math.cos(this.camPitch), Math.sin(this.camPitch), -Math.cos(this.camYaw) * Math.cos(this.camPitch))
    const right = new THREE.Vector3(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw))
    const move = new THREE.Vector3()
    if (k.has('w')) move.add(fwd)
    if (k.has('s')) move.sub(fwd)
    if (k.has('d')) move.add(right)
    if (k.has('a')) move.sub(right)
    // 可选：Q/E 上下
    if (k.has('e')) move.y += 0.8
    if (k.has('q')) move.y -= 0.8

    const moving = move.lengthSq() > 0.0001
    const speed = k.has('shift') ? 15 : 8.5
    if (moving) {
      move.normalize()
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

    this.pos.addScaledVector(this.vel, dt)

    // 边界：不出城太远、不穿海底、不飞出水面
    const dx = this.pos.x - KINGDOM.city.x
    const dz = this.pos.z - KINGDOM.city.z
    const r = Math.hypot(dx, dz)
    const maxR = 230
    if (r > maxR) {
      this.pos.x = KINGDOM.city.x + (dx / r) * maxR
      this.pos.z = KINGDOM.city.z + (dz / r) * maxR
    }
    const floor = bedHeight(this.pos.x, this.pos.z) + 1.1
    if (this.pos.y < floor) { this.pos.y = floor; this.vel.y = Math.max(0, this.vel.y) }
    if (this.pos.y > 1.4) { this.pos.y = 1.4; this.vel.y = Math.min(0, this.vel.y) }

    P.position.set(this.pos.x, this.pos.y - P_Y_OFF, this.pos.z)
    P.rotation.y = this.yaw
    this.mermaid.update(dt, t, { moving, speed: this.vel.length(), turn: this.turn || 0 })

    // 房间门口判定
    const cw = this.cageWorld || { x: KINGDOM.cage.x, z: KINGDOM.cage.z }
    const d = Math.hypot(this.pos.x - cw.x, this.pos.z - cw.z)
    this.nearCage = d < 7.5 && this.hasKey
    if (this.nearCage && !this._cageHint) {
      this._cageHint = true
      this.hooks.onHint?.('按空格键用钥匙打开房门')
    } else if (!this.nearCage && this._cageHint && d > 9) {
      this._cageHint = false
    }
  }

  updateCamera(dt) {
    const cam = this.camera
    // 调试用：给了固定机位就照它来（截图/录屏验收方便，正常游戏不会设置）
    if (this.debugCam) {
      cam.position.set(...this.debugCam.pos)
      cam.lookAt(...this.debugCam.look)
      return
    }
    const target = this.pos.clone()
    // 水上（站在岛上）时镜头抬高一点，把海平线带进画面
    const above = this.pos.y > -0.5
    const dist = this.camDist + (above ? 0.6 : 0)
    const pitch = this.camPitch

    const back = new THREE.Vector3(
      Math.sin(this.camYaw) * Math.cos(pitch),
      Math.sin(pitch),
      Math.cos(this.camYaw) * Math.cos(pitch)
    )
    const want = target.clone().addScaledVector(back, dist)
    want.y += above ? 1.4 : 0.55
    // 别钻进沙子里
    const floor = bedHeight(want.x, want.z) + 1.2
    if (want.y < floor) want.y = floor
    cam.position.lerp(want, 1 - Math.exp(-7 * dt))
    cam.lookAt(target.x, target.y + (above ? 1.0 : 0.15), target.z)
    // 视野随水下深度略微收紧
    const under = this.underK || 0
    const fov = 58 - under * 4
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix() }
  }

  updateJewels(dt, t) {
    // 找最近的可拾取珠宝（只在收集阶段）
    if (this.phase !== 'collect' && this.phase !== 'key') {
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
    if (best !== this.nearestIdx) {
      // 上一个恢复原大小
      if (this.nearestIdx >= 0 && this.pickups[this.nearestIdx]) this.scaleJewel(this.nearestIdx, 1)
      this.nearestIdx = best
      if (best >= 0) this.scaleJewel(best, 1.45)
    } else if (best >= 0) {
      // 轻微上下浮动，提示「可以捡」
      this.scaleJewel(best, 1.45 + Math.sin(t * 6) * 0.12, Math.sin(t * 3) * 0.12)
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
    updateKingdomShaders(t)
    this.sky.visible = this.camera.position.y > -1.5
    this.sea.material.uniforms.uTime.value = t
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
      const dummy = new THREE.Object3D()
      for (let i = 0; i < this.fishData.length; i++) {
        const f = this.fishData[i]
        f.a += f.sp * dt * 0.35
        const x = this.schoolCenter.x + Math.cos(f.a) * f.r
        const z = this.schoolCenter.z + Math.sin(f.a) * f.r
        dummy.position.set(x, f.y + Math.sin(t * 0.7 + f.ph) * 1.2, z)
        dummy.rotation.y = -f.a + Math.PI / 2
        dummy.scale.setScalar(0.9 + Math.sin(f.ph) * 0.2)
        dummy.updateMatrix()
        this.fishMesh.setMatrixAt(i, dummy.matrix)
      }
      this.fishMesh.instanceMatrix.needsUpdate = true
    }

    // 公主在屋里轻轻浮动
    if (this.princess) {
      this.princess.update(dt, t, { moving: false })
      this.princess.root.position.y = -1.8 + Math.sin(t * 1.1) * 0.18
      this.princess.root.rotation.y = Math.PI * 0.85 + Math.sin(t * 0.6) * 0.16
    }

    // 指引箭头
    if (this.guide && this.guide.visible) {
      const cw2 = this.cageWorld || { x: KINGDOM.cage.x, z: KINGDOM.cage.z }
      const dir = new THREE.Vector3(cw2.x - this.pos.x, 0, cw2.z - this.pos.z)
      const d = dir.length()
      dir.normalize()
      const ahead = this.pos.clone().addScaledVector(dir, 3.2)
      ahead.y = this.pos.y + 1.6 + Math.sin(t * 2.2) * 0.18
      this.guide.position.copy(ahead)
      this.guide.rotation.y = Math.atan2(dir.x, dir.z)
      this.guide.visible = d > 12
    }
  }

  updateStory(dt) {
    if (this.phase === 'dive' && this.transformT >= 1) {
      this.diveTimer += dt
      if (this.diveTimer > KINGDOM.diveLine) {
        this.phase = 'quest'
        this.startDialogue(
          ['人鱼王国的公主被掳走了，现在被关在海底宫殿旁的一间屋子里。',
            '希望你能帮忙救出她。',
            '拾取人鱼王国的贝壳、珍珠以及钻石等珠宝，会自动兑换为钥匙碎片。',
            '按空格键就可以拾取，凑齐碎片就能换到打开房门的钥匙。'],
          'quest'
        )
      }
    }

    // 救出动画
    if (this.rescueT >= 0) {
      this.rescueT += dt
      const k = clamp(this.rescueT / 2.2, 0, 1)
      // 两扇金门向外旋开
      if (this.roomDoors) {
        for (const d of this.roomDoors) d.hinge.rotation.y = d.sx * k * 1.45
      }
      // 珠帘跟着往两边收，像被门带起来的风掀开
      if (this.curtain) {
        this.curtain.scale.x = 1 - k * 0.55
        this.curtain.position.y = k * 0.5
      }
      // 公主从屋里游出来，绕玩家一小圈
      if (this.princess) {
        const a = k * Math.PI * 1.2
        const home = this.princessHome || { x: 0, y: 1.1, z: 0 }
        const r = 2.0 + k * 2.6
        this.princess.root.position.set(
          home.x + Math.sin(a) * r,
          home.y + k * 3.4,
          home.z + Math.cos(a) * r
        )
        this.princess.root.rotation.y = a + Math.PI
        this.princess.update(dt, this.t, { moving: true })
      }
      if (k >= 1 && !this.missionDone) {
        this.missionDone = true
        this.phase = 'done'
        this.hooks.onRescueDone?.()
      }
    }
  }

  /** 镜头拖动（右键） */
  drag(dx, dy) {
    this.camYaw -= dx * 0.005
    this.camPitch = clamp(this.camPitch + dy * 0.004, -0.75, 1.15)
  }

  /** 滚轮缩放 */
  zoom(delta) {
    this.camDist = clamp(this.camDist + delta * 0.008, 3.6, 16)
  }

  /** 重新进入时把一切恢复到刚踏上小岛的状态 */
  reset() {
    this.phase = 'intro'
    this.fragments = 0
    this.hasKey = false
    this.missionDone = false
    this.rescueT = -1
    this.cardVisible = false
    this.diveTimer = 0
    this.transformT = 0
    this.nearCage = false
    this._cageHint = false
    this.dialogue = { active: false, lines: [], index: 0, kind: '' }
    this.keys.clear()
    this.pos.set(KINGDOM.island.x, ISLAND_TOP, KINGDOM.island.z)
    this.vel.set(0, 0, 0)
    this.yaw = Math.PI
    this.turn = 0
    this.camYaw = 0          // 0 = 朝向 -Z（面向城市）
    this.camPitch = 0.22
    this.camDist = 7.2
    this.camera.position.set(this.pos.x, 2.6, this.pos.z + 8)
    if (this.human) {
      this.human.visible = true
      this.human.position.set(this.pos.x, ISLAND_TOP, this.pos.z)
      this.human.rotation.y = this.yaw
    }
    if (this.player) {
      this.player.visible = false
      this.player.scale.setScalar(1)
      this.player.position.set(this.pos.x, this.pos.y - P_Y_OFF, this.pos.z)
    }
    // 囚笼 / 公主 / 指引复位
    if (this.door) this.door.rotation.y = 0
    if (this.princess) {
      this.princess.root.position.set(0, -1.8, 0)
      this.princess.root.rotation.y = Math.PI * 0.85
    }
    if (this.guide) this.guide.visible = false
    if (this.beam) this.beam.visible = false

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
