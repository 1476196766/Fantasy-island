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

/** 晒白 / 褪色的珊瑚色 —— 比水下的珊瑚淡得多，但要比沙色更白，否则看不见 */
const CORAL_STICK_TONES = ['#fdf9f2', '#fbe9df', '#f8dcd4', '#fdf3e7', '#f7dfe6', '#fce4d3']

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
