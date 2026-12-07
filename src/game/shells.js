/**
 * ============================================================
 *  沙滩贝壳（程序化）：扇贝 / 海螺 / 宝螺
 *  —— 两座岛的沙滩上都撒一些，让岸边更有生活气
 *
 *  性能要点：每个贝壳的所有零件都用顶点色合并成一个几何体，
 *  一个贝壳 = 1 个 mesh（而不是十几个），上百个贝壳也不掉帧。
 * ============================================================
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { rand, pick } from './utils.js'

const TONES = ['#fff7ec', '#ffe8d8', '#ffe1ea', '#ffdcc2', '#f7f2e4', '#fff0f6']
const MOUTH = '#b9788a'
const SLIT = '#c98fa0'

const _col = new THREE.Color()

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
  // 合并前必须剔除多余属性、统一为 indexed
  if (!geo.index) {
    const idx = []
    for (let i = 0; i < n; i++) idx.push(i)
    geo.setIndex(idx)
  }
  return geo
}

function scallop(tone) {
  const parts = []
  const dome = new THREE.SphereGeometry(0.085, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5)
  dome.scale(1, 0.40, 0.92)
  parts.push(paint(dome, tone))
  for (let i = 0; i < 9; i++) {
    const a = -1.02 + (i / 8) * 2.04
    const rib = new THREE.BoxGeometry(0.007, 0.026, 0.082)
    rib.rotateX(-0.30)
    rib.rotateY(a)
    rib.translate(Math.sin(a) * 0.040, 0.012, Math.cos(a) * 0.040)
    parts.push(paint(rib, tone))
  }
  const hinge = new THREE.BoxGeometry(0.032, 0.020, 0.022)
  hinge.translate(0, 0.006, -0.072)
  parts.push(paint(hinge, tone))
  return parts
}

function conch(tone) {
  const parts = []
  const profile = [
    new THREE.Vector2(0.004, 0.0),
    new THREE.Vector2(0.052, 0.018),
    new THREE.Vector2(0.058, 0.055),
    new THREE.Vector2(0.050, 0.092),
    new THREE.Vector2(0.034, 0.126),
    new THREE.Vector2(0.016, 0.150),
    new THREE.Vector2(0.004, 0.160),
  ]
  const body = new THREE.LatheGeometry(profile, 12)
  parts.push(paint(body, tone))
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2
    const knob = new THREE.SphereGeometry(0.012, 6, 5)
    knob.translate(Math.cos(a) * 0.050, 0.058, Math.sin(a) * 0.050)
    parts.push(paint(knob, tone))
  }
  const mouth = new THREE.CircleGeometry(0.030, 10)
  mouth.rotateX(-Math.PI / 2)
  mouth.translate(0, 0.012, 0.050)
  parts.push(paint(mouth, MOUTH))
  // 整只海螺躺倒在沙面上
  const m = new THREE.Matrix4()
    .makeTranslation(0, 0.02, 0)
    .multiply(new THREE.Matrix4().makeRotationZ(1.15))
  for (const p of parts) p.applyMatrix4(m)
  return parts
}

function cowrie(tone) {
  const parts = []
  const body = new THREE.SphereGeometry(0.070, 12, 10)
  body.scale(0.85, 0.62, 1.35)
  parts.push(paint(body, tone))
  const slit = new THREE.BoxGeometry(0.014, 0.008, 0.145)
  slit.translate(0, -0.040, 0.006)
  parts.push(paint(slit, SLIT))
  for (let i = -3; i <= 3; i++) {
    const tooth = new THREE.BoxGeometry(0.030, 0.006, 0.008)
    tooth.translate(0, -0.039, i * 0.019)
    parts.push(paint(tooth, tone))
  }
  return parts
}

/** 单个贝壳（已合并为单一几何体的 mesh，随机种类 / 颜色） */
export function makeShell() {
  const kind = pick(['scallop', 'scallop', 'conch', 'cowrie', 'cowrie'])
  const tone = pick(TONES)
  const parts = kind === 'scallop' ? scallop(tone) : kind === 'conch' ? conch(tone) : cowrie(tone)
  const geo = mergeGeometries(parts, false)
  for (const p of parts) p.dispose()
  geo.computeVertexNormals()
  return new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0.02, flatShading: true })
  )
}

/**
 * 在一片沙滩上撒贝壳
 * @param {object} o { count, cx, cz, rMin, rMax, groundY(x,z), avoid(x,z) }
 */
export function createShellField(o) {
  const g = new THREE.Group()
  g.name = 'shellField'
  const count = o.count ?? 40
  for (let i = 0; i < count * 3 && g.children.length < count; i++) {
    const a = rand(0, Math.PI * 2)
    // 偏向 rMax：贝壳多半是浪推上来的，越靠水线越密
    const r = o.rMin + (o.rMax - o.rMin) * Math.random() ** (o.bias ?? 0.7)
    const x = o.cx + Math.cos(a) * r
    const z = o.cz + Math.sin(a) * r
    if (o.avoid && o.avoid(x, z)) continue
    const y = o.groundY ? o.groundY(x, z) : 0.15
    if (y == null) continue
    const s = makeShell()
    s.position.set(x, y + 0.005, z)
    s.rotation.y = rand(Math.PI * 2)
    s.rotation.x = rand(-0.14, 0.14)
    s.rotation.z = rand(-0.14, 0.14)
    s.scale.setScalar(rand(1.0, 1.9))
    g.add(s)
  }
  return g
}
