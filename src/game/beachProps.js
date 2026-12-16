/**
 * ============================================================
 *  海滩小物件（程序化）：小石块 / 珊瑚枝 / 小螃蟹
 *  —— 撒在两座岛的沙滩上，让岸边不只是「干净的沙子」
 *
 *  性能要点：
 *  - 石块 / 珊瑚枝用 InstancedMesh，一种形状 1 个 draw call
 *  - 螃蟹数量少（每岛 6~10 只），用普通 mesh 便于单独摆动腿
 * ============================================================
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { rand, pick } from './utils.js'

const _col = new THREE.Color()
const _dummy = new THREE.Object3D()

/** 给几何体刷上顶点色（合并后仍能保留每个零件的颜色） */
function paint(geo, color) {
  _col.set(color)
  const n = geo.attributes.position.count
  const arr = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    arr[i * 3] = _col.r
    arr[i * 3 + 1] = _col.g
    arr[i * 3 + 2] = _col.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3))
  if (!geo.index) {
    const idx = []
    for (let i = 0; i < n; i++) idx.push(i)
    geo.setIndex(idx)
  }
  return geo
}

/* ------------------------------------------------------------
 *  小石块
 * ---------------------------------------------------------- */

/** 石块色：灰白 / 暖褐 / 青灰 / 米白 / 深灰 —— 都是被海水磨过的哑光色 */
const PEBBLE_TONES = ['#b9b3a6', '#a8977f', '#8f9a95', '#cfc6b4', '#7d7a70', '#a5a89c']

/**
 * 一块被浪磨圆的石头：二十面体做顶点扰动 + 压扁
 * 扰动只依赖顶点坐标，同一个坐标在多个面上算出的位移相同，不会裂开
 */
function pebbleGeo(seed) {
  const g = new THREE.IcosahedronGeometry(1, 0)
  const pos = g.attributes.position
  const v = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i)
    const n = 0.76 + 0.30 * Math.abs(Math.sin(v.x * 3.7 + v.y * 2.9 + v.z * 4.1 + seed))
    v.multiplyScalar(n)
    v.y *= 0.58
    pos.setXYZ(i, v.x, v.y, v.z)
  }
  pos.needsUpdate = true
  g.computeVertexNormals()
  return g
}

/**
 * 在一片沙滩上撒小石块
 * @param {object} o { count, cx, cz, rMin, rMax, groundY(x,z), avoid(x,z), scale:[min,max] }
 */
export function createPebbleField(o) {
  const group = new THREE.Group()
  group.name = 'pebbleField'

  const count = o.count ?? 30
  const [sMin, sMax] = o.scale ?? [0.09, 0.30]
  const geos = [pebbleGeo(1.3), pebbleGeo(4.7), pebbleGeo(9.1), pebbleGeo(13.6)]
  const buckets = geos.map((g) => ({ geo: g, list: [] }))

  /** 把一块石头塞进随机桶里 */
  const push = (x, z, s) => {
    const y = o.groundY ? o.groundY(x, z) : 0.15
    if (y == null) return
    buckets[Math.floor(Math.random() * buckets.length)].list.push({
      x, z,
      y: y + s * 0.22,          // 稍微陷进沙里，不像摆在桌面上
      rx: rand(-0.35, 0.35),
      ry: rand(Math.PI * 2),
      rz: rand(-0.35, 0.35),
      sx: s * rand(0.85, 1.25),
      sy: s * rand(0.8, 1.1),
      sz: s * rand(0.85, 1.25),
      color: pick(PEBBLE_TONES),
    })
  }

  const total = () => buckets.reduce((n, b) => n + b.list.length, 0)
  for (let i = 0; i < count * 6 && total() < count; i++) {
    const a = rand(0, Math.PI * 2)
    /* 半径偏向 rMax：越靠水线，被浪冲上来的东西越多。
     * 均匀半径会让内圈显得密、外圈空，pow 0.7 正好把密度压到外圈。 */
    const r = o.rMin + (o.rMax - o.rMin) * Math.random() ** 0.7
    const x = o.cx + Math.cos(a) * r
    const z = o.cz + Math.sin(a) * r
    if (o.avoid && o.avoid(x, z)) continue
    // 大石头少、小石头多：用平方分布压出这个比例
    const t = Math.random() ** 2
    const s = sMin + (sMax - sMin) * t
    push(x, z, s)
    /* 三成的石头是「一窝」：周围再散两三块更小的，
     * 单独一颗小石子看着像噪点，成簇才像被浪冲上来的。 */
    if (Math.random() < 0.34) {
      const n = 1 + Math.floor(Math.random() * 3)
      for (let k = 0; k < n; k++) {
        const aa = rand(0, Math.PI * 2)
        const rr = rand(0.28, 0.72)
        const nx = x + Math.cos(aa) * rr
        const nz = z + Math.sin(aa) * rr
        if (o.avoid && o.avoid(nx, nz)) continue
        push(nx, nz, s * rand(0.35, 0.7))
      }
    }
  }

  const mat = new THREE.MeshStandardMaterial({
    roughness: 0.86, metalness: 0.02, flatShading: true,
  })
  for (const b of buckets) {
    if (!b.list.length) { b.geo.dispose(); continue }
    const im = new THREE.InstancedMesh(b.geo, mat, b.list.length)
    b.list.forEach((it, i) => {
      _dummy.position.set(it.x, it.y, it.z)
      _dummy.rotation.set(it.rx, it.ry, it.rz)
      _dummy.scale.set(it.sx, it.sy, it.sz)
      _dummy.updateMatrix()
      im.setMatrixAt(i, _dummy.matrix)
      im.setColorAt(i, _col.set(it.color))
    })
    im.instanceMatrix.needsUpdate = true
    if (im.instanceColor) im.instanceColor.needsUpdate = true
    group.add(im)
  }

  return group
}

/* ------------------------------------------------------------
 *  珊瑚枝（被浪打断、冲上沙滩晒白的那种）
 * ---------------------------------------------------------- */

/** 晒白 / 风化的珊瑚色 —— 比沙色浅，但不是刺眼的纯白 */
const CORAL_STICK_TONES = ['#f2e9d9', '#f0dccd', '#ecd2c6', '#f3ead9', '#eed8dd', '#f2ddc9']

/**
 * 一根珊瑚枝：主枝 + 2~3 个分叉，整体躺在沙面上
 * @param {number} seed 决定分叉数量与角度，保证预生成的几款形状不一样
 */
function coralStickGeo(seed, tone) {
  const parts = []
  const H = 0.46 + (seed % 3) * 0.07

  const main = new THREE.CylinderGeometry(0.032, 0.052, H, 6)
  main.translate(0, H / 2, 0)
  parts.push(paint(main, tone))

  // 分叉：绕主枝不同高度、不同角度斜出
  const n = 3 + (seed % 2)
  for (let i = 0; i < n; i++) {
    const len = 0.23 + ((seed + i) % 3) * 0.055
    const br = new THREE.CylinderGeometry(0.017, 0.031, len, 5)
    br.translate(0, len / 2, 0)                        // 根部对齐原点
    br.rotateZ(0.62 + (i % 2) * 0.30)                  // 斜向上长出
    br.rotateY((i / n) * Math.PI * 2 + seed * 0.7)     // 绕主枝分布
    br.translate(0, H * (0.26 + i * 0.15), 0)
    parts.push(paint(br, tone))
  }

  // 顶端一小截更细的梢，避免断口太齐
  const tip = new THREE.CylinderGeometry(0.014, 0.028, 0.11, 5)
  tip.translate(0, H + 0.05, 0)
  parts.push(paint(tip, tone))

  const g = mergeGeometries(parts, false)
  for (const p of parts) p.dispose()
  /* 斜插在沙里（约 55°）：完全躺平从低角度看只剩一根白棍，
   * 分叉全被压平看不见；斜着插既像被浪推倒，又能看出珊瑚的形态。 */
  g.applyMatrix4(new THREE.Matrix4().makeRotationZ(0.96))
  g.computeVertexNormals()
  return g
}

/**
 * 在一片沙滩上撒珊瑚枝
 * @param {object} o { count, cx, cz, rMin, rMax, groundY(x,z), avoid(x,z), scale:[min,max] }
 */
export function createCoralStickField(o) {
  const group = new THREE.Group()
  group.name = 'coralStickField'

  const count = o.count ?? 24
  const [sMin, sMax] = o.scale ?? [0.8, 1.6]
  const geos = []
  for (let i = 0; i < 6; i++) geos.push(coralStickGeo(i + 1, CORAL_STICK_TONES[i]))
  const buckets = geos.map((g) => ({ geo: g, list: [] }))

  const total = () => buckets.reduce((n, b) => n + b.list.length, 0)
  for (let i = 0; i < count * 6 && total() < count; i++) {
    const a = rand(0, Math.PI * 2)
    const r = o.rMin + (o.rMax - o.rMin) * Math.random() ** 0.7
    const x = o.cx + Math.cos(a) * r
    const z = o.cz + Math.sin(a) * r
    if (o.avoid && o.avoid(x, z)) continue
    const y = o.groundY ? o.groundY(x, z) : 0.15
    if (y == null) continue
    const s = sMin + (sMax - sMin) * Math.random() ** 0.8
    buckets[Math.floor(Math.random() * buckets.length)].list.push({
      x, z,
      y: y + 0.022 * s,        // 半埋在沙里
      rx: rand(-0.10, 0.10),
      ry: rand(Math.PI * 2),
      rz: rand(-0.10, 0.10),
      s,
    })
  }

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.74, metalness: 0.0, flatShading: true,
  })
  for (const b of buckets) {
    if (!b.list.length) { b.geo.dispose(); continue }
    const im = new THREE.InstancedMesh(b.geo, mat, b.list.length)
    b.list.forEach((it, i) => {
      _dummy.position.set(it.x, it.y, it.z)
      _dummy.rotation.set(it.rx, it.ry, it.rz)
      _dummy.scale.setScalar(it.s)
      _dummy.updateMatrix()
      im.setMatrixAt(i, _dummy.matrix)
    })
    im.instanceMatrix.needsUpdate = true
    group.add(im)
  }

  return group
}

/* ------------------------------------------------------------
 *  小螃蟹（会在沙滩上横着爬）
 * ---------------------------------------------------------- */

const CRAB_TONES = ['#e8563f', '#d1452f', '#f07a3c', '#c04a52', '#e06a34', '#cf5b33']

/** 一只螃蟹：甲壳 + 8 条腿 + 2 只螯 + 眼睛
 *  站姿参考商店岛原有的螃蟹——身体被腿撑离地面，不是趴在沙上 */
function makeCrab() {
  const tone = pick(CRAB_TONES)
  const group = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial({
    color: tone, roughness: 0.55, metalness: 0.03,
  })
  const legMat = new THREE.MeshStandardMaterial({ color: '#b8462c', roughness: 0.64 })
  const bellyMat = new THREE.MeshStandardMaterial({ color: '#f6ddc6', roughness: 0.74 })
  const darkMat = new THREE.MeshStandardMaterial({ color: '#1c1f26', roughness: 0.30 })

  /* 甲壳：完整球压扁。身体中心抬到 0.30，底部离地约 0.12 —— 
   * 这样腿才有「撑起来」的空间，视觉上才是站着的。 */
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.30, 16, 11), mat)
  shell.scale.set(1.30, 0.60, 1.02)
  shell.position.y = 0.30
  group.add(shell)
  // 浅色腹部：贴在甲壳下方
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.27, 12, 9), bellyMat)
  belly.scale.set(1.22, 0.30, 0.94)
  belly.position.y = 0.19
  group.add(belly)

  // 8 条腿：每侧 4 条，大腿向外斜伸 + 小腿垂直落地，中间有「膝盖」
  const legs = []
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const pivot = new THREE.Group()
      pivot.position.set(side * 0.28, 0.26, 0.10 - i * 0.09)
      // 大腿：向外斜伸
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.037, 0.18, 5), legMat)
      thigh.position.y = -0.09
      pivot.add(thigh)
      pivot.rotation.z = side * 0.55
      pivot.rotation.y = side * (0.34 - i * 0.22)  // 前后错开
      // 小腿：从膝盖回摆向下，末端落在沙面
      const knee = new THREE.Group()
      knee.position.set(0, -0.18, 0)
      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.028, 0.12, 5), legMat)
      shin.position.y = -0.06
      knee.add(shin)
      knee.rotation.z = -side * 0.36
      pivot.add(knee)
      pivot.userData.side = side
      pivot.userData.i = i
      pivot.userData.baseZ = side * 0.55
      group.add(pivot)
      legs.push(pivot)
    }
  }

  // 2 只螯：从身体前侧举起，钳口张开
  const claws = []
  for (const side of [-1, 1]) {
    const arm = new THREE.Group()
    arm.position.set(side * 0.30, 0.26, 0.22)
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.24, 6), legMat)
    upper.position.set(side * 0.075, 0.02, 0.055)
    upper.rotation.z = side * 0.80
    upper.rotation.x = -0.62
    arm.add(upper)
    // 钳子：两片，张一个口
    const pincer = new THREE.Group()
    pincer.position.set(side * 0.165, 0.075, 0.145)
    for (const s of [-1, 1]) {
      const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.038, 0.130), mat)
      jaw.position.set(0, s * 0.024, 0.030)
      jaw.rotation.x = s * 0.34
      pincer.add(jaw)
    }
    arm.add(pincer)
    group.add(arm)
    claws.push(arm)
  }

  // 眼睛：短柄 + 黑点，长在甲壳前上方
  for (const side of [-1, 1]) {
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.026, 0.14, 5), mat)
    stalk.position.set(side * 0.105, 0.485, 0.150)
    group.add(stalk)
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.046, 8, 7), darkMat)
    eye.position.set(side * 0.105, 0.565, 0.155)
    group.add(eye)
  }

  group.userData.legs = legs
  group.userData.claws = claws
  group.userData.shell = shell
  group.userData.shellBaseY = shell.position.y
  return group
}

/**
 * 在一片沙滩上放螃蟹
 * @param {object} o { count, cx, cz, rMin, rMax, groundY(x,z), avoid(x,z), walkRatio }
 */
export function createCrabField(o) {
  const group = new THREE.Group()
  group.name = 'crabField'

  const count = o.count ?? 10
  const crabs = []

  for (let i = 0; i < count * 6 && crabs.length < count; i++) {
    const a = rand(0, Math.PI * 2)
    const r = o.rMin + (o.rMax - o.rMin) * Math.random() ** 0.65
    const x = o.cx + Math.cos(a) * r
    const z = o.cz + Math.sin(a) * r
    if (o.avoid && o.avoid(x, z)) continue
    const y = o.groundY ? o.groundY(x, z) : 0.15
    if (y == null) continue

    const crab = makeCrab()
    crab.position.set(x, y, z)
    crab.rotation.y = rand(Math.PI * 2)
    crab.scale.setScalar(rand(0.8, 1.08))
    group.add(crab)
    crabs.push({
      group: crab,
      x, z,
      dir: rand(Math.PI * 2),
      speed: rand(0.18, 0.42),
      phase: rand(Math.PI * 2),
      // 大部分会走，少数趴着不动（晒太阳）
      walk: Math.random() < (o.walkRatio ?? 0.7),
      turn: rand(-0.5, 0.5),
    })
  }

  /** 每帧：走动 + 摆腿 + 钳子轻微开合 */
  group.userData.update = (dt, t) => {
    for (const c of crabs) {
      const g = c.group
      if (c.walk) {
        c.dir += Math.sin(t * 0.6 + c.phase) * c.turn * dt
        const nx = c.x + Math.cos(c.dir) * c.speed * dt
        const nz = c.z + Math.sin(c.dir) * c.speed * dt
        const rr = Math.hypot(nx - o.cx, nz - o.cz)
        if (rr < o.rMin + 0.6 || rr > o.rMax - 0.6) {
          // 走到沙滩边界就掉头，别爬进草坪或掉进海里
          c.dir += Math.PI * (0.8 + Math.random() * 0.4)
        } else {
          c.x = nx
          c.z = nz
        }
        const y = o.groundY ? o.groundY(c.x, c.z) : 0.15
        g.position.set(c.x, y == null ? 0.15 : y, c.z)
        // 螃蟹是横着走的：身体长轴与行进方向垂直
        g.rotation.y = -c.dir + Math.PI / 2
      }
      // 腿摆动：左右相位相反，看起来像交替迈步
      const moving = g.userData.walkingMesh
      if (moving) moving.morphTargetInfluences[0] = Math.sin(t * (c.walk ? 8.5 : 2) + c.phase) * (c.walk ? 1 : 0.2)
      const legs = g.userData.legs
      for (let i = 0; i < legs.length; i++) {
        const p = legs[i]
        const side = p.userData.side
        const k = Math.sin(t * 8.5 + c.phase + p.userData.i * 1.15 + (side > 0 ? Math.PI : 0))
        p.rotation.x = k * 0.22
        p.rotation.z = p.userData.baseZ + side * k * 0.10
      }
      // 钳子小幅开合
      const claws = g.userData.claws
      for (let i = 0; i < claws.length; i++) {
        claws[i].rotation.y = Math.sin(t * 2.2 + c.phase + i) * 0.10
      }
      // 身体轻微起伏（注意叠加在甲壳的基准高度上，别把它压回沙面）
      const shell = g.userData.shell
      shell.position.y = (g.userData.shellBaseY ?? 0.068) + Math.sin(t * 8.5 + c.phase) * 0.006
    }
  }

  return group
}
