/**
 * ============================================================
 *  海洋生物：程序化鱼模型、单条鱼、鱼群、水母、海龟
 * ============================================================
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js'
import { FISH_TYPES, OCEAN } from './config.js'
import { rand, pick, clamp } from './utils.js'

// ==================== 共享几何体（降低内存与构建成本） ====================
const sharedGeo = (() => {
  const eye = new THREE.SphereGeometry(0.05, 8, 6)
  return { eye }
})()

// 共享材质缓存：按颜色
const matCache = {}
function stdMat(color, opts = {}) {
  const key = color + '|' + (opts.roughness ?? 0.4)
  if (!matCache[key]) {
    const c = new THREE.Color(color)
    // 鳞片湿润感：低粗糙度 + 极轻自发光（颜色透亮但不糊成一片纯色）
    const em = c.clone().multiplyScalar(opts.emissive ?? 0.14)
    matCache[key] = new THREE.MeshStandardMaterial({
      color: c,
      roughness: opts.roughness ?? 0.32,
      metalness: opts.metalness ?? 0.08,
      emissive: em,
      ...opts,
    })
  }
  return matCache[key]
}

/* ------------------------------------------------------------
 *  鱼的合并几何
 *  旧版每条鱼由 10 个 Mesh 组成（身体/腹/背鳍/胸鳍/条纹/眼睛…），
 *  300 条鱼就是 3000 多次 draw call，想加鱼就会掉帧。
 *  这里把「不动的部件」按顶点色合并成 1 个网格，只把尾鳍留作独立网格做摆动，
 *  每条鱼从 10 次 draw call 降到 2 次，鱼群才敢放心加密。
 * ---------------------------------------------------------- */
const fishAssetCache = {}

/** 给几何体刷上顶点色（并去掉 uv，保证 mergeGeometries 属性一致） */
function paint(geo, color) {
  const n = geo.attributes.position.count
  const arr = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    arr[i * 3] = color.r
    arr[i * 3 + 1] = color.g
    arr[i * 3 + 2] = color.b
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3))
  if (geo.attributes.uv) geo.deleteAttribute('uv')
  return geo
}

/** 尾鳍轮廓（在 XY 平面，向 +x 展开） */
function tailShapeGeo() {
  const s = new THREE.Shape()
  s.moveTo(0, 0.26)
  s.quadraticCurveTo(0.26, 0.34, 0.36, 0.18)
  s.quadraticCurveTo(0.30, 0, 0.38, -0.2)
  s.quadraticCurveTo(0.22, -0.36, 0, -0.28)
  s.closePath()
  return new THREE.ShapeGeometry(s)
}

function buildFishAsset(typeDef) {
  const main = new THREE.Color(typeDef.color)
  const accent = new THREE.Color(typeDef.accent)
  const bellyCol = main.clone().lerp(new THREE.Color('#ffffff'), typeDef.stripes ? 0.72 : 0.55)
  const finCol = main.clone().lerp(new THREE.Color('#ffffff'), 0.14)
  const parts = []

  // 身体（纺锤形）
  const body = new THREE.SphereGeometry(0.5, 12, 9)
  body.scale(0.60, 0.62, 1.35)
  parts.push(paint(body, main))

  // 腹部浅色
  const belly = new THREE.SphereGeometry(0.46, 10, 7)
  belly.scale(0.55, 0.45, 1.18)
  belly.translate(0, -0.11, 0.03)
  parts.push(paint(belly, bellyCol))

  // 背鳍（竖直薄片，沿身体前后展开）
  {
    const s = new THREE.Shape()
    s.moveTo(-0.58, 0)
    s.quadraticCurveTo(-0.24, 0.34, 0.26, 0.30)
    s.quadraticCurveTo(0.14, 0.10, 0.56, 0)
    s.closePath()
    const g = new THREE.ShapeGeometry(s)
    g.rotateY(Math.PI / 2)     // 薄片立在 YZ 平面
    g.translate(0, 0.26, 0)
    parts.push(paint(g, finCol))
  }

  // 胸鳍（左右各一，后掠）
  for (const s of [1, -1]) {
    const g = tailShapeGeo()
    g.scale(0.38, 0.26, 1)
    g.rotateX(Math.PI / 2)
    g.rotateY(-s * 0.95)
    g.scale(s, 1, 1)
    g.translate(s * 0.15, -0.07, 0.14)
    parts.push(paint(g, accent.clone().lerp(new THREE.Color('#ffffff'), 0.25)))
  }

  // 条纹（小丑鱼 / 青纹灯鱼 / 蝴蝶鱼 / 锦鲤）
  if (typeDef.stripes) {
    const stripeCol = typeDef.stripeColor
      ? new THREE.Color(typeDef.stripeColor)
      : new THREE.Color('#ffffff').lerp(accent, 0.25)
    for (const z of [0.26, -0.18]) {
      const ring = new THREE.CylinderGeometry(0.305, 0.305, 0.085, 18, 1, true)
      ring.rotateX(Math.PI / 2)
      ring.translate(0, 0, z)
      parts.push(paint(ring, stripeCol))
    }
  }

  // 圆斑（粉斑鱼 / 彩虹鱼 / 石斑鱼）：贴在身体两侧，比条纹更“花”
  if (typeDef.spots) {
    const spotCol = new THREE.Color(typeDef.accent)
    const spots = [
      [0.24, 0.10, 0.30], [-0.24, 0.12, 0.26],
      [0.235, -0.06, -0.02], [-0.235, -0.08, -0.06],
      [0.20, 0.13, -0.34], [-0.20, 0.11, -0.38],
      [0.245, 0.02, 0.10], [-0.245, 0.00, 0.14],
    ]
    for (const [x, y, z] of spots) {
      const sp = new THREE.SphereGeometry(0.072, 6, 5)
      // 压扁贴在体侧，避免鼓出一个小球
      sp.scale(0.42, 1, 1)
      sp.translate(x, y, z)
      parts.push(paint(sp, spotCol))
    }
  }

  // 眼睛
  for (const s of [1, -1]) {
    const eye = new THREE.SphereGeometry(0.048, 7, 5)
    eye.translate(s * 0.255, 0.055, 0.55)
    parts.push(paint(eye, new THREE.Color('#101318')))
  }

  const bodyGeo = mergeGeometries(parts, false)
  const bodyMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.24,
    metalness: 0.14,
    emissive: main.clone().multiplyScalar(0.16),
  })
  // 鱼在水下会被青绿色的水体整体冲淡，把顶点色本身补进自发光通道，
  // 花纹与亮色才不会被水色吃掉（远看一片灰）。
  bodyMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      /* glsl */ `
      #include <emissivemap_fragment>
      totalEmissiveRadiance += vColor.rgb * 0.20;
      `
    )
  }

  // 尾鳍（独立，做左右摆动；竖直薄片沿 -z 展开）
  const tailGeo = tailShapeGeo()
  tailGeo.rotateY(Math.PI / 2)
  tailGeo.translate(0, 0, -0.60)
  const tailMat = new THREE.MeshStandardMaterial({
    color: finCol,
    roughness: 0.3,
    metalness: 0.08,
    emissive: main.clone().multiplyScalar(0.18),
    side: THREE.DoubleSide,
  })

  const asset = { bodyGeo, bodyMat, tailGeo, tailMat }
  fishAssetCache[typeDef.id] = asset
  return asset
}

/**
 * 创建一条鱼的网格（头朝 +z）
 * @returns {{ group:THREE.Group, tail:THREE.Mesh, body:THREE.Mesh }}
 */
export function createFishMesh(typeDef, scale) {
  const asset = fishAssetCache[typeDef.id] || buildFishAsset(typeDef)
  const group = new THREE.Group()

  const body = new THREE.Mesh(asset.bodyGeo, asset.bodyMat)
  group.add(body)

  const tail = new THREE.Mesh(asset.tailGeo, asset.tailMat)
  tail.position.z = -0.6
  group.add(tail)

  group.scale.setScalar(scale)
  return { group, tail, body }
}

// ==================== 单条鱼 ====================
export class Fish {
  /**
   * @param {object} typeDef  FISH_TYPES 中的种类
   * @param {{scale?:number, school?:boolean}} opts
   */
  constructor(typeDef, opts = {}) {
    this.type = typeDef
    this.scale = opts.scale ?? rand(typeDef.scale[0], typeDef.scale[1])
    const { group, tail } = createFishMesh(typeDef, this.scale)
    this.mesh = group
    this.tail = tail
    this.pos = new THREE.Vector3()
    this.yaw = rand(Math.PI * 2)
    this.speed = rand(typeDef.speed[0], typeDef.speed[1])
    this.phase = rand(Math.PI * 2)
    this.captured = false          // 已被捕获（等待重生）
    this.respawnTimer = 0
    this.newTargetTimer = rand(1, 3)
    this.target = new THREE.Vector3()
    this.desiredY = 0
    this.inSchool = !!opts.school
    if (typeDef.id === 'clown' && Fish.clownModel) this.useClownModel()
    else this.useCoastModel()
  }

  static coastModels = new Map()

  /** 程序化鱼在 scale=1 时的模型全长（身体 + 尾鳍）。
   *  成品模型统一缩放到这个“单位长度”，再交给鱼群组的 this.scale 缩放，
   *  因此成品鱼与原程序化鱼完全同尺寸，而不是被二次放大。 */
  static MODEL_LENGTH = 1.875

  static registerCoastModel(id, gltf, fish) {
    const model = gltf.scene
    const clip = gltf.animations.find(a => a.name === 'swim')
    const body = model.getObjectByProperty('isMesh', true)
    if (!body || (!clip && !body.morphTargetInfluences?.length)) throw Error('缺少游动动作')
    const bounds = new THREE.Box3().setFromObject(model, true)
    const length = bounds.max.z - bounds.min.z
    if (!(length > 0)) throw Error('鱼体尺寸异常')
    /* 成品鱼统一恢复到原始程序化鱼的尺寸体系：
     * 模型本身缩放到 MODEL_LENGTH（1.875），之后每条鱼由外层 group 的 this.scale
     * （来自 FISH_TYPES[id].scale 的原始体型区间）缩放，最终长度 = 1.875 × this.scale，
     * 与原始程序化鱼逐条一致；小丑鱼等小鱼约 0.6~0.9m、中型约 1.0~1.5m、
     * 大型约 1.7~2.4m、巨物约 2.5~3.4m。 */
    const targetLength = Fish.MODEL_LENGTH
    const k = targetLength / length
    const center = bounds.getCenter(new THREE.Vector3())
    model.scale.multiplyScalar(k)
    model.position.addScaledVector(center, -k)
    Fish.coastModels.set(id, { model, clip })
    for (const f of fish) if (f.type.id === id) f.useCoastModel()
  }

  useCoastModel() {
    const asset = Fish.coastModels.get(this.type.id)
    if (!asset || this.swimmer || this.swimMixer) return
    const model = skeletonClone(asset.model)
    if (asset.clip) {
      this.swimMixer = new THREE.AnimationMixer(model)
      const action = this.swimMixer.clipAction(asset.clip).play()
      action.time = this.phase / (2 * Math.PI) * asset.clip.duration
      action.timeScale = 0.85 + this.speed * 0.08
    } else this.swimmer = model.getObjectByProperty('isMesh', true)
    this.mesh.clear().add(model)
    this.tail = null
  }

  useClownModel() {
    if (this.type.id !== 'clown' || this.swimmer) return
    this.swimmer = Fish.clownModel.clone()
    this.mesh.clear().add(this.swimmer)
    this.tail = null
  }

  beatTail(angle, dt) {
    if (this.swimMixer) this.swimMixer.update(dt)
    else if (this.swimmer) this.swimmer.morphTargetInfluences[0] = angle
    else this.tail.rotation.y = angle * 0.45
  }

  /** 重生：默认全图随机；传入 cx/cz/spread 可在指定中心附近生成（用于出生点周围布鱼） */
  respawn(cx = 0, cz = 0, spread = OCEAN.worldRadius * 0.8) {
    this.captured = false
    this.pos.set(
      cx + rand(-spread, spread),
      rand(OCEAN.seaLevel - 3.4, OCEAN.seaLevel - 0.9),   // 贴近水面，船上清晰可见且可捕捞
      cz + rand(-spread, spread)
    )
    this.desiredY = this.pos.y
    this.target.copy(this.pos)
    this.yaw = Math.atan2(this.target.x - this.pos.x, this.target.z - this.pos.z) + rand(-0.5, 0.5)
    this.newTargetTimer = rand(1, 3)
    // 群内鱼：网格位置是相对鱼群中心的局部坐标，必须回到自己的偏移点，
    // 否则重生后会被甩到离鱼群几十米外，看起来像“凭空消失的鱼”。
    if (this.inSchool && this.offset) {
      this.mesh.position.copy(this.offset)
      this.mesh.rotation.set(0, this.yaw, 0)
    } else {
      this.mesh.position.copy(this.pos)
      this.mesh.rotation.y = this.yaw
    }
  }

  /** 群内鱼：只做局部摆动（由鱼群控制整体位置） */
  updateSchoolLocal(t, dt = 0) {
    if (this.captured) return
    this.beatTail(Math.sin(t * 6.5 + this.phase), dt)
    this.mesh.rotation.y = Math.sin(t * 2.2 + this.phase) * 0.18
    this.mesh.position.x += Math.sin(t * 1.8 + this.phase) * 0.02
    this.mesh.position.z += Math.cos(t * 1.6 + this.phase) * 0.02
  }

  /** 自由游动的鱼：完整行为更新 */
  update(dt, t, floorTop) {
    if (this.captured) return

    // 定时更换目标点
    this.newTargetTimer -= dt
    if (this.newTargetTimer <= 0) {
      this.newTargetTimer = rand(3, 7)
      this.target.set(this.pos.x + rand(-16, 16), 0, this.pos.z + rand(-16, 16))
      this.desiredY = rand(OCEAN.seaLevel - 3.4, OCEAN.seaLevel - 0.9)
      // 目标不越界
      const d = Math.sqrt(this.target.x ** 2 + this.target.z ** 2)
      if (d > OCEAN.worldRadius * 0.85) {
        const k = OCEAN.worldRadius * 0.85 / d
        this.target.x *= k
        this.target.z *= k
      }
    }

    // 边界约束：太远则目标拉回中心
    const dist = Math.sqrt(this.pos.x ** 2 + this.pos.z ** 2)
    if (dist > OCEAN.worldRadius * 0.9) {
      this.target.set(0, 0, 0)
      this.desiredY = rand(OCEAN.seaLevel - 3.4, OCEAN.seaLevel - 0.9)
    }

    // 转向目标（水平）
    const desiredYaw = Math.atan2(this.target.x - this.pos.x, this.target.z - this.pos.z)
    let dy = desiredYaw - this.yaw
    while (dy > Math.PI) dy -= Math.PI * 2
    while (dy < -Math.PI) dy += Math.PI * 2
    const turnRate = 2.2 * dt
    this.yaw += clamp(dy, -turnRate, turnRate)

    // 移动
    const spd = this.speed * (0.75 + 0.25 * Math.sin(t * 0.8 + this.phase))
    this.pos.x += Math.sin(this.yaw) * spd * dt
    this.pos.z += Math.cos(this.yaw) * spd * dt
    this.pos.y += (this.desiredY - this.pos.y) * Math.min(1, dt * 0.7)

    // 垂直方向轻微倾斜
    this.mesh.position.copy(this.pos)
    this.mesh.rotation.y = this.yaw
    this.mesh.rotation.x = clamp((this.desiredY - this.pos.y) * 0.15, -0.25, 0.25)
    this.beatTail(Math.sin(t * 7 + this.phase), dt)
  }
}

// ==================== 鱼群 ====================
export class FishSchool {
  constructor(typeDef, count, floorTop, cx = 0, cz = 0) {
    this.type = typeDef
    this.group = new THREE.Group()
    this.fish = []
    // 群的体积随数量放大：固定 ±2m 的话，40+ 条的群会挤成一坨「鱼球」，
    // 看起来像一团噪点而不是鱼群。按 sqrt 扩，密度保持稳定。
    const ext = 2.0 + Math.sqrt(count) * 0.24
    for (let i = 0; i < count; i++) {
      const f = new Fish(typeDef, { scale: rand(typeDef.scale[0], typeDef.scale[1]), school: true })
      f.offset = new THREE.Vector3(rand(-ext, ext), rand(-0.75, 0.95), rand(-ext, ext))
      f.mesh.position.copy(f.offset)
      this.group.add(f.mesh)
      this.fish.push(f)
    }
    this.cx = cx
    this.cz = cz
    this.angle = rand(Math.PI * 2)
    this.radius = rand(30, 80)
    this.yBase = rand(OCEAN.seaLevel - 3.6, OCEAN.seaLevel - 1.2)
    this.speed = rand(2.2, 3.6)
    this.bobPhase = rand(Math.PI * 2)
    this.group.position.set(cx + Math.cos(this.angle) * this.radius, this.yBase, cz + Math.sin(this.angle) * this.radius)
    this.group.rotation.y = this.angle
  }

  update(dt, t) {
    this.angle += (this.speed / this.radius) * dt
    const cx = this.cx + Math.cos(this.angle) * this.radius
    const cz = this.cz + Math.sin(this.angle) * this.radius
    const gy = this.yBase + Math.sin(t * 0.35 + this.bobPhase) * 0.8
    this.group.position.set(cx, gy, cz)
    // 朝向切线
    this.group.rotation.y = Math.atan2(-Math.sin(this.angle), Math.cos(this.angle))
    // 同步群内每条鱼的世界坐标（捕鱼距离判定、碰撞检测依赖 f.pos）
    for (const f of this.fish) {
      f.pos.set(cx + f.offset.x, gy + f.offset.y, cz + f.offset.z)
      f.updateSchoolLocal(t, dt)
    }
  }

  /** 群内某鱼被捕获时调用 */
  removeFish(f) {
    this.group.remove(f.mesh)
  }

  addFish(f) {
    this.group.add(f.mesh)
  }
}

// ==================== 水母 ====================
export class Jellyfish {
  constructor() {
    this.group = new THREE.Group()
    const palette = ['#d7ecff', '#ffd6f0', '#d3f9d8', '#fff0c4']
    this.tint = pick(palette)

    const domeMat = new THREE.MeshStandardMaterial({
      color: this.tint,
      transparent: true,
      opacity: 0.42,
      emissive: this.tint,
      emissiveIntensity: 0.5,
      side: THREE.DoubleSide,
      roughness: 0.3,
    })
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.6, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), domeMat)
    dome.rotation.x = Math.PI // 开口朝下
    this.group.add(dome)
    this.dome = dome

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.3, 10, 8),
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        emissive: this.tint,
        emissiveIntensity: 0.9,
        transparent: true,
        opacity: 0.85,
      })
    )
    core.position.y = -0.08
    this.group.add(core)

    const tentMat = new THREE.MeshStandardMaterial({
      color: this.tint,
      transparent: true,
      opacity: 0.55,
      roughness: 0.4,
    })
    this.tents = []
    for (let i = 0; i < 6; i++) {
      const len = rand(0.7, 1.4)
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(rand(-0.12, 0.12), -len * 0.5, 0),
        new THREE.Vector3(rand(-0.22, 0.22), -len, 0),
      ])
      const tent = new THREE.Mesh(new THREE.TubeGeometry(curve, 8, 0.028, 5, false), tentMat)
      const a = (i / 6) * Math.PI * 2
      tent.position.set(Math.cos(a) * 0.42, -0.1, Math.sin(a) * 0.42)
      this.group.add(tent)
      this.tents.push(tent)
    }

    const a = rand(Math.PI * 2)
    const r = rand(12, 55)
    this.baseX = Math.cos(a) * r
    this.baseZ = Math.sin(a) * r
    this.baseY = rand(OCEAN.seaLevel - 4.5, OCEAN.seaLevel - 1.5)
    this.phase = rand(Math.PI * 2)
    this.scale = rand(0.8, 1.5)
    this.group.scale.setScalar(this.scale)
    this.group.position.set(this.baseX, this.baseY, this.baseZ)
    // 可捕捉兼容字段
    this.pos = this.group.position
    this.mesh = this.group
    this.captured = false
    this.respawnTimer = 0
    this.name = '水母'
    this.size = 1
    this.price = 70
  }

  /** 捕获后重生：回到船周附近海域 */
  respawn(nearX = 0, nearZ = 0) {
    this.captured = false
    const a = rand(Math.PI * 2)
    const r = rand(14, 60)
    this.baseX = nearX + Math.cos(a) * r
    this.baseZ = nearZ + Math.sin(a) * r
    this.baseY = rand(OCEAN.seaLevel - 4.5, OCEAN.seaLevel - 1.5)
    this.group.position.set(this.baseX, this.baseY, this.baseZ)
  }

  update(dt, t) {
    this.group.position.y = this.baseY + Math.sin(t * 0.6 + this.phase) * 0.6
    this.group.position.x = this.baseX + Math.sin(t * 0.12 + this.phase) * 2.5
    this.group.position.z = this.baseZ + Math.cos(t * 0.1 + this.phase) * 2.5
    this.dome.scale.setScalar(1 + Math.sin(t * 2.2 + this.phase) * 0.1)
    for (let i = 0; i < this.tents.length; i++) {
      this.tents[i].rotation.z = Math.sin(t * 1.6 + this.phase + i * 1.2) * 0.18
    }
  }
}

// ==================== 海龟 ====================
export class Turtle {
  constructor() {
    this.group = new THREE.Group()
    const skin = stdMat('#51a05b', { roughness: 0.7 })
    const shellMat = stdMat('#3e7d46', { roughness: 0.6 })
    const shellTrim = stdMat('#2f6b38', { roughness: 0.7 })

    const body = new THREE.Mesh(new THREE.SphereGeometry(0.8, 16, 12), skin)
    body.scale.set(1, 0.55, 1.3)
    this.group.add(body)

    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.78, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), shellMat)
    shell.scale.set(1.06, 0.55, 1.32)
    shell.position.y = 0.14
    this.group.add(shell)

    // 甲壳花纹（简化：一圈深色环）
    const trim = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.03, 6, 20), shellTrim)
    trim.rotation.x = Math.PI / 2
    trim.scale.set(1, 1.6, 1)
    trim.position.y = 0.3
    this.group.add(trim)

    // 头
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), skin)
    head.position.set(0, 0.06, 1.0)
    this.group.add(head)
    for (const s of [1, -1]) {
      const eye = new THREE.Mesh(sharedGeo.eye, stdMat('#0b0b0b', { roughness: 0.2 }))
      eye.position.set(s * 0.13, 0.14, 1.14)
      this.group.add(eye)
    }

    // 四肢
    for (const [sx, sz] of [[0.62, 0.72], [-0.62, 0.72], [0.66, -0.78], [-0.66, -0.78]]) {
      const leg = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), skin)
      leg.position.set(sx, -0.24, sz)
      leg.scale.set(1, 0.7, 1.4)
      this.group.add(leg)
    }

    const a = rand(Math.PI * 2)
    const r = rand(18, 55)
    this.baseX = Math.cos(a) * r
    this.baseZ = Math.sin(a) * r
    this.baseY = rand(OCEAN.seaLevel - 4.0, OCEAN.seaLevel - 1.2)
    this.angle = rand(Math.PI * 2)
    this.phase = rand(Math.PI * 2)
    this.group.position.set(this.baseX, this.baseY, this.baseZ)
    // 可捕捉兼容字段
    this.pos = this.group.position
    this.mesh = this.group
    this.captured = false
    this.respawnTimer = 0
    this.name = '海龟'
    this.size = 2
    this.price = 260
  }

  useTurtleModel(model) {
    this.swimmer = model.clone()
    this.group.clear().add(this.swimmer)
  }

  /** 捕获后重生：回到船周附近海域 */
  respawn(nearX = 0, nearZ = 0) {
    this.captured = false
    const a = rand(Math.PI * 2)
    const r = rand(16, 55)
    this.baseX = nearX + Math.cos(a) * r
    this.baseZ = nearZ + Math.sin(a) * r
    this.baseY = rand(OCEAN.seaLevel - 4.0, OCEAN.seaLevel - 1.2)
    this.group.position.set(this.baseX, this.baseY, this.baseZ)
  }

  update(dt, t) {
    this.angle += dt * 0.14
    const r = 14
    this.group.position.set(
      this.baseX + Math.cos(this.angle) * r,
      this.baseY + Math.sin(t * 0.4 + this.phase) * 0.25,
      this.baseZ + Math.sin(this.angle) * r
    )
    this.group.rotation.y = -this.angle
    if (this.swimmer) this.swimmer.morphTargetInfluences[0] = Math.sin(t * 2.3 + this.phase)
  }
}

// ==================== 巡游鲨鱼（背鳍露出水面，撞船扣金币） ====================
export class Shark {
  constructor() {
    this.group = new THREE.Group()
    const skin = stdMat('#5b7a99', { roughness: 0.55 })
    const belly = stdMat('#dbe7f0', { roughness: 0.5 })
    const finMat = stdMat('#4a647e', { roughness: 0.5 })

    // 身体（细长纺锤形）
    const body = new THREE.Mesh(new THREE.SphereGeometry(1.0, 16, 12), skin)
    body.scale.set(1.15, 0.62, 2.4)
    this.group.add(body)
    // 腹部浅色
    const bellyMesh = new THREE.Mesh(new THREE.SphereGeometry(0.82, 14, 10), belly)
    bellyMesh.scale.set(1.05, 0.4, 2.1)
    bellyMesh.position.y = -0.28
    this.group.add(bellyMesh)
    // 背鳍（露出水面，玩家可看见）
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.5, 8), finMat)
    fin.position.set(0, 0.9, -0.5)
    fin.rotation.x = 0.25
    this.group.add(fin)
    // 尾鳍
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.1, 8), finMat)
    tail.position.set(0, 0.1, 2.6)
    tail.rotation.x = -Math.PI / 2
    this.group.add(tail)
    // 胸鳍
    for (const s of [1, -1]) {
      const pf = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.9, 6), finMat)
      pf.position.set(s * 0.75, -0.15, 0.4)
      pf.rotation.z = s * -0.9
      this.group.add(pf)
    }
    // 眼睛
    for (const s of [1, -1]) {
      const eye = new THREE.Mesh(sharedGeo.eye, stdMat('#10131a', { roughness: 0.2 }))
      eye.position.set(s * 0.55, 0.28, -1.55)
      this.group.add(eye)
    }

    // 游动轨道（圆形巡游）
    this.angle = rand(Math.PI * 2)
    this.radius = rand(40, 90)
    this.cx = rand(-120, 120)
    this.cz = rand(-120, 120)
    this.speed = rand(4.5, 6.5)
    this.phase = rand(Math.PI * 2)
    this.group.scale.setScalar(rand(1.10, 1.55))
    this.pos = this.group.position
    this.usedModel = false
    // 先按轨道摆好位置：否则第一帧全部堆在原点，正好叠在船上（开局瞬间连撞 12 次）
    this.update(0, 0)
  }

  /**
   * 换成真实的礁鲨模型（Reef Shark，带骨骼与 Swim 游动动画），
   * 程序化外形作为加载失败时的兜底。
   * 模型长 1.6m 沿 +Z、带 COLOR_0 顶点色（背灰腹白），朝向 +Z，
   * 这里包一层 holder 转 180°，与游戏里「头朝 -Z」的约定对齐。
   */
  useModel(gltf) {
    if (this.usedModel || !gltf?.scene) return
    this.usedModel = true
    this.group.clear()

    const holder = new THREE.Group()
    holder.rotation.y = Math.PI
    const model = skeletonClone(gltf.scene)

    // 归一化到目标体长（真实礁鲨 ~1.6m，游戏里放大到 3.4~4.6m 才有压迫感）
    let box = new THREE.Box3().setFromObject(model)
    const size = box.getSize(new THREE.Vector3())
    const targetLen = rand(4.8, 6.2)
    const s = targetLen / Math.max(size.z, 0.001)
    model.scale.multiplyScalar(s)
    model.updateMatrixWorld(true)
    box = new THREE.Box3().setFromObject(model)
    const c = box.getCenter(new THREE.Vector3())
    model.position.sub(c)
    this.modelHalfH = (box.max.y - box.min.y) / 2

    // 材质：模型自带 COLOR_0 顶点色（背灰 / 腹白），直接沿用；
    // 只补一点自发光防止水下背光时糊成黑块（乘 diffuse 而不是加常数，保留明暗层次）。
    model.traverse((o) => {
      if (!o.isMesh) return
      o.frustumCulled = false
      for (const m of [].concat(o.material)) {
        // 旧鲨鱼仅用顶点色。带贴图或没有顶点色的替换资产沿用作者的材质。
        if (!o.geometry.attributes.color || gltf.parser?.json.textures?.length || m.map || m.normalMap) continue
        if ('roughness' in m) m.roughness = 0.66
        if ('metalness' in m) m.metalness = 0.02
        m.color?.set('#ffffff')
        m.vertexColors = true
        m.emissive = new THREE.Color('#ffffff')
        m.emissiveIntensity = 0.34
        m.onBeforeCompile = (shader) => {
          // 加深背脊：水面对水下的颜色混合很重，原始 0.28 的灰背会被洗成薄荷色，
          // 这里只压暗暗部（腹部高光保留），让鲨鱼的剪影能压住海面。
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <map_fragment>',
            /* glsl */ `
            #include <map_fragment>
            float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
            diffuseColor.rgb *= mix(0.52, 1.0, smoothstep(0.24, 0.66, lum));
            `
          )
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <emissivemap_fragment>',
            /* glsl */ `
            #include <emissivemap_fragment>
            totalEmissiveRadiance *= diffuseColor.rgb * 0.60;
            `
          )
        }
        m.needsUpdate = true
      }
    })
    holder.add(model)
    this.group.add(holder)
    // 模型已按真实体长归一化，外层只留一点个体差异
    this.group.scale.setScalar(rand(0.95, 1.12))

    // 游动动画（walk 即鲨鱼摆尾游动）
    const clip =
      gltf.animations.find((a) => /walk|swim/i.test(a.name)) ||
      gltf.animations.find((a) => /idle/i.test(a.name)) ||
      gltf.animations[0]
    if (clip) {
      this.mixer = new THREE.AnimationMixer(model)
      const act = this.mixer.clipAction(clip)
      act.timeScale = rand(0.75, 1.05)
      act.play()
      act.time = rand(0, clip.duration)
    }
  }

  update(dt, t, avoid = null) {
    if (this.mixer) this.mixer.update(dt)
    this.angle += (this.speed / this.radius) * dt
    let x = this.cx + Math.cos(this.angle) * this.radius
    let z = this.cz + Math.sin(this.angle) * this.radius
    // 海岛是实心陆地：把鲨鱼沿径向推出去，它会自然贴着岛缘绕游
    const zones = Array.isArray(avoid) ? avoid : (avoid ? [avoid] : [])
    for (let zi = 0; zi < zones.length; zi++) {
      const z0 = zones[zi]
      const dx = x - z0.x
      const dz = z - z0.z
      const d = Math.hypot(dx, dz) || 0.01
      if (d < z0.r) {
        x = z0.x + (dx / d) * z0.r
        z = z0.z + (dz / d) * z0.r
      }
    }
    // 潜深：模型版让背鳍刚好划破水面，身体留在水下（从船上俯视能看清轮廓）
    const sc = this.group.scale.x
    // 模型版：只让背鳍尖端划破水面（按半高比例算，体型放大后露出的高度也稳定）
    const y = this.usedModel
      ? OCEAN.seaLevel - (this.modelHalfH || 0.8) * 0.84 + Math.sin(t * 0.6 + this.phase) * 0.04
      : OCEAN.seaLevel - 0.20 - 1.20 * sc + Math.sin(t * 0.5 + this.phase) * 0.12
    this.group.position.set(x, y, z)
    // 朝向切线方向游动（模型头朝 -z，需翻转 π，避免倒着游）
    this.group.rotation.y = Math.atan2(Math.sin(this.angle), -Math.cos(this.angle))
    this.group.rotation.z = Math.sin(t * 2.4 + this.phase) * 0.06
  }
}

// ==================== 电鳗（深绿条纹、浑身放电，撞船扣 100 金币） ====================
export class Eel {
  constructor() {
    this.group = new THREE.Group()
    this.bodyMat = new THREE.MeshStandardMaterial({
      color: '#1d5f44',          // 墨绿色身体
      emissive: '#1f7a45',       // 极轻放电辉光（原来 0.95 强度会让它变成一条发光的荧光绿带子）
      emissiveIntensity: 0.14,
      roughness: 0.45,
      metalness: 0.1,
    })
    this.stripMat = new THREE.MeshStandardMaterial({
      color: '#4aa274',          // 绿色横向条纹
      emissive: '#3f9a63',
      emissiveIntensity: 0.14,
      roughness: 0.6,
    })
    // 连续光滑身体（胶囊体，不分段，像真实电鳗）
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 2.1, 6, 12), this.bodyMat)
    body.rotation.x = Math.PI / 2
    body.scale.set(1, 0.8, 1)
    body.position.set(0, 0, -0.15)
    this.group.add(body)
    // 腹部浅色（真实电鳗腹部偏浅）
    const belly = new THREE.Mesh(
      new THREE.SphereGeometry(0.15, 12, 8),
      new THREE.MeshStandardMaterial({ color: '#4a8f63', roughness: 0.55 })
    )
    belly.scale.set(1, 0.5, 3.1)
    belly.position.set(0, -0.055, -0.15)
    this.group.add(belly)
    // 横向条纹（鲜绿环带，7 条贴身体）
    for (let i = 0; i < 7; i++) {
      const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.016, 6, 12), this.stripMat)
      stripe.rotation.x = Math.PI / 2
      stripe.position.set(0, 0, -1.25 + i * 0.38)
      stripe.scale.set(1, 1.5, 1)
      this.group.add(stripe)
    }
    // 背鳍（沿背脊低矮长鳍，真实电鳗特征）
    const dorsal = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.085, 2.4), this.bodyMat)
    dorsal.position.set(0, 0.16, -0.15)
    this.group.add(dorsal)
    // 尾鳍（尾端扁三角）
    const tailFin = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.5, 6), this.bodyMat)
    tailFin.rotation.x = Math.PI / 2
    tailFin.scale.set(1, 2.3, 1)
    tailFin.position.set(0, 0, 1.3)
    this.group.add(tailFin)
    // 眼睛
    for (const s of [1, -1]) {
      const eye = new THREE.Mesh(sharedGeo.eye, stdMat('#10131a', { roughness: 0.2 }))
      eye.position.set(s * 0.11, 0.07, -1.1)
      this.group.add(eye)
    }
    // 电流弧（3 条细电流线绕身体螺旋缠绕，隐约可见）
    this.arcs = []
    for (let a = 0; a < 3; a++) {
      const mat = new THREE.LineBasicMaterial({
        color: '#c8ffe9',
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      const pts = []
      const n = 18
      for (let i = 0; i <= n; i++) {
        const p = i / n
        const z = -1.25 + p * 2.55
        const rad = 0.055 + Math.sin(p * Math.PI * 4 + a) * 0.02
        const ang = a * (Math.PI * 2 / 3) + p * Math.PI * 2 * 2.6 + Math.sin(p * 13 + a * 2) * 0.5
        pts.push(new THREE.Vector3(Math.cos(ang) * rad, Math.sin(ang) * rad * 0.8, z))
      }
      const curve = new THREE.CatmullRomCurve3(pts)
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(30)), mat)
      this.group.add(line)
      this.arcs.push(line)
    }
    // 巡游轨道（像鲨鱼，但更靠近水面）
    this.angle = rand(Math.PI * 2)
    this.radius = rand(25, 70)
    this.cx = rand(-130, 130)
    this.cz = rand(-130, 130)
    this.speed = rand(4.0, 5.5)
    this.phase = rand(Math.PI * 2)
    this.group.scale.setScalar(rand(1.0, 1.35))
    this.pos = this.group.position
    // 同鲨鱼：初始化时先落到轨道上，避免开局堆在原点挡住船
    this.update(0, 0)
  }

  update(dt, t, avoid = null) {
    this.angle += (this.speed / this.radius) * dt
    let x = this.cx + Math.cos(this.angle) * this.radius
    let z = this.cz + Math.sin(this.angle) * this.radius
    const zones = Array.isArray(avoid) ? avoid : (avoid ? [avoid] : [])
    for (let zi = 0; zi < zones.length; zi++) {
      const z0 = zones[zi]
      const dx = x - z0.x
      const dz = z - z0.z
      const d = Math.hypot(dx, dz) || 0.01
      if (d < z0.r) {
        x = z0.x + (dx / d) * z0.r
        z = z0.z + (dz / d) * z0.r
      }
    }
    const y = OCEAN.seaLevel - 0.32 + Math.sin(t * 0.6 + this.phase) * 0.14
    this.group.position.set(x, y, z)
    // 朝向切线（头朝 -z 需翻转 π）
    this.group.rotation.y = Math.atan2(Math.sin(this.angle), -Math.cos(this.angle))
    this.group.rotation.z = Math.sin(t * 3.2 + this.phase) * 0.14
    // 放电脉冲（深绿身体 + 鲜绿条纹一起发光）
    const pulse = 0.55 + 0.45 * Math.sin(t * 7 + this.phase)
    this.bodyMat.emissiveIntensity = 0.10 + pulse * 0.16
    this.stripMat.emissiveIntensity = 0.10 + pulse * 0.14
    // 电流弧：细线绕身体流动，隐约闪烁
    for (let i = 0; i < this.arcs.length; i++) {
      const arc = this.arcs[i]
      arc.rotation.y = Math.sin(t * 6 + this.phase + i * 2.1) * 0.6 + i * 0.5
      arc.rotation.z = Math.cos(t * 8 + this.phase + i) * 0.35
      arc.material.opacity = 0.2 + 0.18 * Math.max(0.12, Math.sin(t * 13 + this.phase * 2 + i * 2.6))
    }
  }
}

// ==================== 海鸥（更真实的体型 + 高低错落 + 贴水拍翅） ====================
const gullGeoCache = {}
function gullAssets() {
  if (gullGeoCache.ready) return gullGeoCache
  // 翅膀轮廓：x 为展向，y 为弦长；之后绕 X 转 90° 摊平到水平面
  // 后缘带羽尖锯齿，远看才有羽毛感（纯平滑轮廓像纸片）
  const wingShape = (span, chord, feathers = 6) => {
    const s = new THREE.Shape()
    s.moveTo(0, chord * 0.55)
    // 前缘
    s.quadraticCurveTo(span * 0.55, chord * 0.62, span, chord * 0.04)
    // 后缘：从翼尖回到翼根，交替出入形成初级飞羽的分叉
    for (let i = 1; i <= feathers; i++) {
      const t = i / feathers                    // 0 → 1（翼尖 → 翼根）
      const x = span * (0.97 - 0.94 * t)
      const base = -chord * (0.40 - 0.17 * t)
      const notch = chord * (i % 2 === 0 ? 0.055 : 0.005) * (1 - t * 0.5)
      s.lineTo(x, base + notch)
    }
    s.quadraticCurveTo(span * 0.1, -chord * 0.36, 0, -chord * 0.22)
    s.closePath()
    const g = new THREE.ShapeGeometry(s)
    g.rotateX(Math.PI / 2)     // 摊平：展向 +x，弦向 +z（前缘朝前）
    return g
  }
  gullGeoCache.inner = wingShape(0.62, 0.40)
  gullGeoCache.outer = wingShape(0.60, 0.33, 4)
  // 翼尖黑羽（必须比翼梢窄，否则会像挂在翅膀尖上的一面黑旗）
  {
    const s = new THREE.Shape()
    s.moveTo(0, 0.078)
    s.quadraticCurveTo(0.13, 0.05, 0.19, 0.0)
    s.quadraticCurveTo(0.12, -0.05, 0, -0.078)
    s.closePath()
    const g = new THREE.ShapeGeometry(s)
    g.rotateX(Math.PI / 2)
    gullGeoCache.tip = g
  }
  gullGeoCache.ready = true
  return gullGeoCache
}

export class Seagull {
  /**
   * @param {number} band 0=贴水低飞 1=中空 2=高空
   */
  constructor(band = null) {
    this.group = new THREE.Group()
    const A = gullAssets()
    // 海鸥材质：翅膀是单层平面，逆光时靠 emissive 撑住，
    // 否则从下方看会整只鸟缩成一块黑片（远看像天上的黑斑）。
    const white = new THREE.MeshStandardMaterial({
      color: '#fbfdff', roughness: 0.82, emissive: '#e8eef6', emissiveIntensity: 0.30,
    })
    const grey = new THREE.MeshStandardMaterial({
      color: '#b9c6d6', roughness: 0.85, side: THREE.DoubleSide,
      emissive: '#aab8c9', emissiveIntensity: 0.34,
    })
    const wingWhite = new THREE.MeshStandardMaterial({
      color: '#f2f6fb', roughness: 0.85, side: THREE.DoubleSide,
      emissive: '#e2e9f2', emissiveIntensity: 0.40,
    })
    const wingGrey = new THREE.MeshStandardMaterial({
      color: '#9fb0c4', roughness: 0.85, side: THREE.DoubleSide,
      emissive: '#95a7bb', emissiveIntensity: 0.40,
    })
    // 交给 objectShaders.js：海鸥专属着色器（羽毛纹理 + 逆光边缘）
    for (const m of [white, grey, wingWhite, wingGrey]) m.userData.oshKind = 'bird'
    const blackMat = new THREE.MeshStandardMaterial({
      color: '#2f3a48', roughness: 0.8, side: THREE.DoubleSide,
      emissive: '#3b4858', emissiveIntensity: 0.35,
    })

    // 身体
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 9), white)
    body.scale.set(0.92, 0.78, 1.65)
    this.group.add(body)
    // 背部灰羽
    const back = new THREE.Mesh(new THREE.SphereGeometry(0.245, 12, 8), grey)
    back.scale.set(0.95, 0.5, 1.45)
    back.position.set(0, 0.07, -0.03)
    this.group.add(back)
    // 胸部
    const chest = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 8), white)
    chest.scale.set(1.0, 0.9, 1.0)
    chest.position.set(0, -0.03, 0.22)
    this.group.add(chest)
    // 颈 + 头
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.12, 8), white)
    neck.position.set(0, 0.11, 0.3)
    neck.rotation.x = 0.4
    this.group.add(neck)
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 10, 8), white)
    head.position.set(0, 0.17, 0.38)
    this.group.add(head)
    // 后脑灰斑（银鸥特征）
    const nape = new THREE.Mesh(new THREE.SphereGeometry(0.105, 8, 6), grey)
    nape.scale.set(0.9, 0.7, 0.9)
    nape.position.set(0, 0.20, 0.34)
    this.group.add(nape)
    // 喙
    const beak = new THREE.Mesh(
      new THREE.ConeGeometry(0.038, 0.19, 6),
      new THREE.MeshStandardMaterial({ color: '#f5b731', roughness: 0.55 })
    )
    beak.rotation.x = Math.PI / 2
    beak.position.set(0, 0.155, 0.51)
    this.group.add(beak)
    // 眼
    for (const s of [1, -1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 6, 5), stdMat('#14181f', { roughness: 0.2 }))
      eye.position.set(s * 0.072, 0.185, 0.44)
      this.group.add(eye)
    }
    // 尾羽（扇形）
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.36, 5), white)
    tail.rotation.x = -Math.PI / 2
    tail.scale.set(1, 1, 0.22)
    tail.position.set(0, 0.01, -0.52)
    this.group.add(tail)

    // 翅膀：肩 → 腕 → 翼尖，两段式才扇得像鸟
    this.wings = []
    for (const s of [1, -1]) {
      const shoulder = new THREE.Group()
      shoulder.position.set(s * 0.1, 0.1, 0.05)
      const inner = new THREE.Mesh(A.inner, wingWhite)
      inner.scale.x = s
      shoulder.add(inner)

      const wrist = new THREE.Group()
      wrist.position.set(s * 0.6, 0, 0)
      const outer = new THREE.Mesh(A.outer, wingGrey)
      outer.scale.x = s
      wrist.add(outer)
      const tip = new THREE.Mesh(A.tip, blackMat)
      tip.scale.x = s
      tip.position.set(s * 0.545, 0, -0.015)
      wrist.add(tip)

      shoulder.add(wrist)
      this.group.add(shoulder)
      this.wings.push({ shoulder, wrist, side: s })
    }

    // ---------- 飞行参数 ----------
    this.band = band === null ? pick([0, 1, 1, 2]) : band
    this.baseAlt = this.band === 0 ? rand(1.5, 3.2) : this.band === 1 ? rand(5.5, 13) : rand(18, 36)
    this.angle = rand(Math.PI * 2)
    this.cx = rand(-200, 200)
    this.cz = rand(-200, 200)
    this.radius = rand(22, 70)
    this.speed = rand(6, 10)
    this.y = this.baseAlt + rand(4, 12)
    this.targetY = this.baseAlt
    this.mode = 'cruise'
    this.stateT = 0
    this.stateDur = rand(4, 9)
    this.flapPhase = rand(Math.PI * 2)
    this.flapAmp = 0.55
    this.bank = 0
    this.phase = rand(Math.PI * 2)
    this.justSplashed = null
    this.group.scale.setScalar(rand(1.0, 1.35))
    this.group.position.set(this.cx, this.y, this.cz)
  }

  /** 换一个行为（俯冲贴水 / 拉高 / 巡航） */
  pickBehavior(attract) {
    this.stateT = 0
    if (this.mode === 'dive' || this.mode === 'skim') {
      this.mode = 'climb'
      this.stateDur = rand(2.4, 4.2)
      this.targetY = this.baseAlt + rand(2, 9)
      return
    }
    if (this.mode === 'climb') {
      this.mode = 'cruise'
      this.stateDur = rand(5, 11)
      this.targetY = this.baseAlt + rand(-1, 1)
      return
    }
    // 巡航中：低/中空的个体有一定概率俯冲贴水
    if (this.band <= 1 && Math.random() < (this.band === 0 ? 0.55 : 0.32)) {
      this.mode = 'dive'
      this.stateDur = rand(2.2, 3.8)
      this.targetY = 0.5
      // 俯冲位置偏向船附近，玩家才看得到“拍水”
      if (attract) {
        const a = rand(Math.PI * 2)
        const r = rand(14, 46)
        this.cx = attract.x + Math.cos(a) * r
        this.cz = attract.z + Math.sin(a) * r
        this.radius = rand(10, 26)
      }
    } else {
      this.mode = 'cruise'
      this.stateDur = rand(4, 9)
      this.targetY = this.baseAlt + rand(-1.2, 1.2)
    }
  }

  update(dt, t, attract = null) {
    // 离船太远就整体飘回来，保证玩家视野里总有海鸥
    if (attract) {
      const dx = this.cx - attract.x
      const dz = this.cz - attract.z
      const d = Math.hypot(dx, dz)
      if (d > 190) {
        const k = 1 - 190 / d
        this.cx -= dx * k * 0.6
        this.cz -= dz * k * 0.6
      }
    }

    this.stateT += dt
    if (this.stateT > this.stateDur) this.pickBehavior(attract)

    // 贴水阶段结束 → 拉高
    if (this.mode === 'dive' && this.y < 1.1) {
      this.mode = 'skim'
      this.stateT = 0
      this.stateDur = rand(0.9, 1.6)
      this.targetY = 0.45
    } else if (this.mode === 'skim' && this.stateT > this.stateDur) {
      this.mode = 'climb'
      this.stateT = 0
      this.stateDur = rand(2.6, 4.4)
      this.targetY = this.baseAlt + rand(2, 8)
    }

    // 垂直速度：俯冲快、爬升慢、巡航柔和
    const vy = this.mode === 'dive' ? 9 : this.mode === 'climb' ? 3.2 : 2.2
    this.y += clamp((this.targetY - this.y) * Math.min(1, dt * (vy / 5)), -vy * dt, vy * dt)

    // 水平：绕中心盘旋，俯冲时半径收紧
    const spd = this.speed * (this.mode === 'dive' ? 1.45 : this.mode === 'skim' ? 1.2 : 1)
    this.angle += (spd / Math.max(this.radius, 6)) * dt
    const x = this.cx + Math.cos(this.angle) * this.radius
    const z = this.cz + Math.sin(this.angle) * this.radius

    // 拍水的那一下：溅起水花（引擎消费一次）
    if (this.mode === 'skim' && this.stateT < dt * 1.5 && this.y < 1.2) {
      this.justSplashed = { x, z }
    }

    this.group.position.set(x, this.y + Math.sin(t * 1.3 + this.phase) * 0.22, z)

    // 朝向：切线方向（模型头朝 +z）
    const vx = -Math.sin(this.angle)
    const vz = Math.cos(this.angle)
    this.group.rotation.y = Math.atan2(vx, vz)
    // 侧倾：转弯 + 俯冲时压低
    const targetBank = this.mode === 'dive' ? 0.55 : 0.22
    this.bank += (targetBank - this.bank) * Math.min(1, dt * 2)
    this.group.rotation.z = -this.bank
    // 俯冲时低头，爬升时抬头
    const pitchTarget = this.mode === 'dive' ? 0.5 : this.mode === 'climb' ? -0.22 : 0
    this.group.rotation.x += (pitchTarget - this.group.rotation.x) * Math.min(1, dt * 3)

    // 扇翅：俯冲收翅，贴水/爬升急扇
    const flapSpeed = this.mode === 'dive' ? 2.5 : this.mode === 'climb' ? 10.5 : this.mode === 'skim' ? 13 : 6.2
    const amp = this.mode === 'dive' ? 0.12 : this.mode === 'climb' ? 0.78 : this.mode === 'skim' ? 0.9 : 0.5
    this.flapPhase += dt * flapSpeed
    const flap = Math.sin(this.flapPhase) * amp
    for (const w of this.wings) {
      const s = w.side
      w.shoulder.rotation.z = s * (flap + (this.mode === 'dive' ? -0.55 : 0.06))
      w.shoulder.rotation.y = s * 0.08
      // 腕部相位滞后一点，翅膀才有“折”的感觉
      w.wrist.rotation.z = s * Math.sin(this.flapPhase - 0.7) * amp * 0.8
    }
  }
}

// ==================== 粉色章鱼（纯装饰，不可捕捞） ====================
/**
 * 一只粉色章鱼：球状头部 + 8 条会摆动触腕
 * 只是场景点缀，不在鱼群列表里，玩家永远捕不到它
 */
export class PinkOctopus {
  constructor(opt = {}) {
    this.group = new THREE.Group()
    this.cx = opt.cx ?? 0
    this.cz = opt.cz ?? 0
    this.radius = opt.r ?? 30
    this.angle = rand(Math.PI * 2)
    this.speed = rand(0.05, 0.12)
    this.phase = rand(Math.PI * 2)
    this.scale = opt.scale ?? rand(0.95, 1.25)
    this.avoid = opt.avoid || []

    const pink = new THREE.Color('#ff3d92')
    const deep = new THREE.Color('#d81b63')
    this.headMat = new THREE.MeshStandardMaterial({
      color: pink, roughness: 0.55, metalness: 0.05,
      emissive: deep.clone().multiplyScalar(0.35), emissiveIntensity: 0.55,
    })
    this.armMat = new THREE.MeshStandardMaterial({
      color: pink.clone().offsetHSL(0.01, 0, -0.04), roughness: 0.6,
      emissive: deep.clone().multiplyScalar(0.3), emissiveIntensity: 0.5,
    })

    const s = this.scale
    // 头部（水滴形：球体压扁 + 上尖）
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.55 * s, 16, 12), this.headMat)
    head.scale.set(1, 1.15, 1)
    head.position.y = 0.5 * s
    this.group.add(head)
    const mantle = new THREE.Mesh(new THREE.ConeGeometry(0.42 * s, 0.5 * s, 14), this.headMat)
    mantle.position.y = 1.02 * s
    this.group.add(mantle)

    // 眼睛（带一点高光）
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(
        new THREE.SphereGeometry(0.11 * s, 10, 8),
        new THREE.MeshStandardMaterial({ color: '#1a0b16', roughness: 0.25 })
      )
      eye.position.set(sx * 0.26 * s, 0.52 * s, 0.44 * s)
      eye.scale.set(1, 1.25, 0.7)
      this.group.add(eye)
      const glint = new THREE.Mesh(
        new THREE.SphereGeometry(0.035 * s, 6, 6),
        new THREE.MeshBasicMaterial({ color: '#ffffff' })
      )
      glint.position.set(sx * 0.26 * s + 0.03 * s, 0.56 * s, 0.5 * s)
      this.group.add(glint)
    }

    // 8 条触腕：分段圆柱，靠顶点偏移摆动
    this.arms = []
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2
      const arm = new THREE.Group()
      arm.position.set(Math.cos(a) * 0.3 * s, 0.18 * s, Math.sin(a) * 0.3 * s)
      arm.rotation.y = -a + Math.PI / 2
      const segs = 5
      const meshes = []
      let parent = arm
      for (let k = 0; k < segs; k++) {
        const seg = new THREE.Group()
        const r0 = (0.13 - k * 0.019) * s
        const len = 0.28 * s
        const geo = new THREE.CylinderGeometry(r0 * 0.86, r0, len, 7)
        const m = new THREE.Mesh(geo, this.armMat)
        m.position.y = -len / 2
        seg.add(m)
        // 吸盘小点
        const dot = new THREE.Mesh(
          new THREE.SphereGeometry(r0 * 0.34, 5, 4),
          new THREE.MeshStandardMaterial({ color: '#ffd0e4', roughness: 0.6 })
        )
        dot.position.set(0, -len * 0.55, r0 * 0.85)
        seg.add(dot)
        seg.position.y = k === 0 ? 0 : -0.28 * s
        parent.add(seg)
        meshes.push(seg)
        parent = seg
      }
      this.arms.push({ root: arm, segs: meshes, phase: rand(Math.PI * 2) })
      this.group.add(arm)
    }

    this.group.scale.setScalar(1)
    this.group.position.set(this.cx + Math.cos(this.angle) * this.radius, -1.4, this.cz + Math.sin(this.angle) * this.radius)
    this.baseY = opt.y ?? rand(-1.85, -1.35)
  }

  update(dt, t) {
    // 缓慢绕圈漂移
    this.angle += this.speed * dt
    const rr = this.radius + Math.sin(t * 0.3 + this.phase) * 2.4
    let px = this.cx + Math.cos(this.angle) * rr
    let pz = this.cz + Math.sin(this.angle) * rr
    // 不许游到岛上：越界就沿径向推回外海
    for (let i = 0; i < this.avoid.length; i++) {
      const z = this.avoid[i]
      const dx = px - z.x, dz = pz - z.z
      const d = Math.hypot(dx, dz) || 1
      if (d < z.r) {
        px = z.x + (dx / d) * z.r
        pz = z.z + (dz / d) * z.r
      }
    }
    this.group.position.x = px
    this.group.position.z = pz
    // 上下浮沉（呼吸感）
    this.group.position.y = this.baseY + Math.sin(t * 0.6 + this.phase) * 0.22
    // 头朝行进方向
    this.group.rotation.y = -this.angle + Math.PI / 2
    this.group.rotation.z = Math.sin(t * 0.5 + this.phase) * 0.06
    // 触腕摆动
    for (let i = 0; i < this.arms.length; i++) {
      const arm = this.arms[i]
      for (let k = 0; k < arm.segs.length; k++) {
        const seg = arm.segs[k]
        seg.rotation.z = Math.sin(t * 1.6 + arm.phase + k * 0.7) * (0.14 + k * 0.05)
        seg.rotation.x = Math.cos(t * 1.2 + arm.phase * 1.3 + k * 0.5) * 0.10
      }
    }
    // 头部轻微缩放（呼吸）
    const b = 1 + Math.sin(t * 1.1 + this.phase) * 0.03
    this.group.scale.set(b, 1 / b, b)
  }
}
