/**
 * ============================================================
 *  程序化热带植被
 *  - 椰子树：弯曲带环纹的树干 + 羽状复叶 + 一串椰子（参考图同款造型）
 *  - 海草 / 海带：贴水浅滩的五彩水生植物
 *  全部手工拼三角形，带顶点色，单株只占 1 次 draw call
 * ============================================================
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { rand, pick, clamp } from './utils.js'

/* ------------------------------------------------------------
 *  顶点色几何拼装器（直接写 position / color / index）
 * ---------------------------------------------------------- */
function builder() {
  const pos = []
  const col = []
  const idx = []
  const pushV = (p, c) => {
    pos.push(p.x, p.y, p.z)
    col.push(c.r, c.g, c.b)
    return pos.length / 3 - 1
  }
  return {
    quad(a, b, c, d, ca, cb, cc, cd) {
      const i0 = pushV(a, ca)
      const i1 = pushV(b, cb)
      const i2 = pushV(c, cc)
      const i3 = pushV(d, cd)
      idx.push(i0, i1, i2, i0, i2, i3)
    },
    tri(a, b, c, ca, cb, cc) {
      const i0 = pushV(a, ca)
      const i1 = pushV(b, cb)
      const i2 = pushV(c, cc)
      idx.push(i0, i1, i2)
    },
    build() {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
      g.setIndex(idx)
      g.computeVertexNormals()
      return g
    },
  }
}

/** 给外部几何体刷单色顶点色（并去掉 uv，方便 merge） */
function vertexPaint(geo, color) {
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

/* ------------------------------------------------------------
 *  椰子树
 * ---------------------------------------------------------- */

let palmMat = null
/** 椰树共享材质（带随风轻摆的顶点动画） */
export function getPalmMaterial() {
  if (palmMat) return palmMat
  palmMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.02,
    side: THREE.DoubleSide,
    // 叶背朝下时只吃到地面反光，会压成一片黑；给一点中性自发光把死黑提起来
    emissive: new THREE.Color('#33372a'),
    emissiveIntensity: 0.5,
  })
  palmMat.userData.uTime = { value: 0 }
  palmMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = palmMat.userData.uTime
    shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      /* glsl */ `
      #include <begin_vertex>
      // 只让树冠摆，树干根部不动（越靠下振幅越小）
      float palmPh = modelMatrix[3].x * 0.23 + modelMatrix[3].z * 0.19;
      float hk = clamp(transformed.y * 0.055, 0.0, 0.9);
      transformed.x += sin(uTime * 1.02 + palmPh) * hk * 0.34;
      transformed.z += cos(uTime * 0.83 + palmPh * 1.4) * hk * 0.26;
      `
    )
  }
  return palmMat
}

/**
 * 生成一棵椰子树（返回 Mesh，几何已按 scale 烘焙，位置由调用方设置）
 * @param {{scale?:number}} opt
 */
export function makePalm(opt = {}) {
  const sc = opt.scale ?? 1
  const height = rand(6.8, 10.2) * sc
  const bend = rand(0.7, 2.3) * sc
  const b = builder()
  const extra = []

  // ---------- 树干：沿弯曲脊线的锥形圆管 ----------
  const RING = 8
  const SEG = 18
  const rings = []
  for (let i = 0; i <= SEG; i++) {
    const t = i / SEG
    const lean = bend * Math.pow(t, 1.9)
    rings.push({
      center: new THREE.Vector3(lean, height * t, lean * 0.26),
      r: (0.20 - 0.095 * t + 0.11 * Math.exp(-t * 9)) * sc,
      t,
    })
  }

  const ringsVerts = rings.map((ring, i) => {
    const prev = rings[Math.max(0, i - 1)].center
    const next = rings[Math.min(SEG, i + 1)].center
    const tan = new THREE.Vector3().subVectors(next, prev).normalize()
    const right = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(0, 0, 1))
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0)
    right.normalize()
    const fwd = new THREE.Vector3().crossVectors(right, tan).normalize()
    const verts = []
    for (let a = 0; a < RING; a++) {
      const ang = (a / RING) * Math.PI * 2
      verts.push(
        new THREE.Vector3()
          .copy(ring.center)
          .addScaledVector(right, Math.cos(ang) * ring.r)
          .addScaledVector(fwd, Math.sin(ang) * ring.r)
      )
    }
    return verts
  })

  // 树干着色：根部偏灰褐、越往上越浅，只保留很淡的节痕。
  // （旧版按节交替深浅，节数少的时候整棵树像竹子，不像椰树）
  const cBase = new THREE.Color('#87704f')
  const cTop = new THREE.Color('#c8b28f')
  for (let i = 0; i < SEG; i++) {
    const t0 = i / SEG
    const t1 = (i + 1) / SEG
    const c0 = cBase.clone().lerp(cTop, Math.pow(t0, 0.7))
    const c1 = cBase.clone().lerp(cTop, Math.pow(t1, 0.7))
    // 每节交界压一道很淡的暗环（椰树的叶痕）
    c0.offsetHSL(0, 0, i % 2 === 0 ? -0.018 : 0.006)
    for (let a = 0; a < RING; a++) {
      const a2 = (a + 1) % RING
      b.quad(
        ringsVerts[i][a], ringsVerts[i][a2],
        ringsVerts[i + 1][a2], ringsVerts[i + 1][a],
        c0, c0, c1, c1
      )
    }
  }

  const crown = rings[SEG].center

  // ---------- 树冠：羽状复叶 ----------
  const leafBase = new THREE.Color(pick(['#2f7a3a', '#357f39', '#2b6f36', '#3d8a42']))
  const leafTip = new THREE.Color(pick(['#8fd268', '#a5dd77', '#7cc75a']))
  const frondCount = Math.round(rand(15, 19))
  const crownR = 0.16 * sc

  // 冠基纤维鞘（把叶片根部收拢，不然叶片像贴在树干上）
  {
    const sheath = new THREE.CylinderGeometry(0.36 * sc, 0.2 * sc, 0.8 * sc, 9, 1, true)
    sheath.translate(crown.x, crown.y - 0.2 * sc, crown.z)
    extra.push(vertexPaint(sheath, new THREE.Color('#8a6f47')))
  }

  for (let f = 0; f < frondCount; f++) {
    const ang = (f / frondCount) * Math.PI * 2 + rand(-0.16, 0.16)
    const dir = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang))
    const side = new THREE.Vector3(-dir.z, 0, dir.x)
    const len = rand(3.2, 5.0) * sc
    // 上扬 / 下垂程度逐叶随机：有的先扬后垂，有的直接披下来，树冠才立体
    const lift = rand(0.2, 0.8)
    const droop = lift + rand(0.3, 0.9)
    const S = 8
    const halfW = 0.03 * sc

    const posAt = (t) => {
      const d = len * t
      const y = crown.y + len * (lift * t - droop * t * t)
      return new THREE.Vector3(crown.x + dir.x * d, y, crown.z + dir.z * d)
    }

    // 叶轴（细窄条，从树冠中心生出）
    const spine = []
    for (let k = 0; k <= S; k++) spine.push(posAt(k / S))
    for (let k = 0; k < S; k++) {
      const p0 = spine[k]
      const p1 = spine[k + 1]
      const c0 = leafBase.clone().lerp(leafTip, (k / S) * 0.7)
      const c1 = leafBase.clone().lerp(leafTip, ((k + 1) / S) * 0.7)
      b.quad(
        p0.clone().addScaledVector(side, -halfW), p0.clone().addScaledVector(side, halfW),
        p1.clone().addScaledVector(side, halfW), p1.clone().addScaledVector(side, -halfW),
        c0, c0, c1, c1
      )
    }

    // 两侧小羽片（窄长、密排，才有羽毛感）
    const leafletCount = 24
    const maxLeaf = len * 0.245
    for (let k = 1; k <= leafletCount; k++) {
      const t = k / (leafletCount + 0.5)
      const L = maxLeaf * Math.sin(Math.PI * Math.pow(t, 0.72))
      if (L < 0.05) continue
      const p = posAt(t)
      for (const s of [1, -1]) {
        const tipP = p.clone()
          .addScaledVector(side, s * L * 0.95)
          .addScaledVector(dir, L * 0.42)
        tipP.y -= L * 0.40
        const w0 = L * 0.085
        const w1 = L * 0.02
        const a0 = p.clone().addScaledVector(dir, -w0)
        const a1 = p.clone().addScaledVector(dir, w0)
        const b0 = tipP.clone().addScaledVector(dir, -w1)
        const b1 = tipP.clone().addScaledVector(dir, w1)
        b.quad(a0, a1, b1, b0, leafBase, leafBase, leafTip, leafTip)
      }
    }
  }

  // ---------- 椰子 ----------
  const nutCount = Math.round(rand(4, 7))
  const nutA = new THREE.Color('#8f6b3e')
  for (let i = 0; i < nutCount; i++) {
    const a = rand(Math.PI * 2)
    const g = new THREE.SphereGeometry(rand(0.15, 0.2) * sc, 7, 5)
    g.translate(
      crown.x + Math.cos(a) * 0.3 * sc,
      crown.y - rand(0.14, 0.34) * sc,
      crown.z + Math.sin(a) * 0.3 * sc
    )
    extra.push(vertexPaint(g, nutA.clone().offsetHSL(0, 0, rand(-0.06, 0.06))))
  }

  const geo = mergeGeometries([b.build(), ...extra], false)
  const mesh = new THREE.Mesh(geo, getPalmMaterial())
  mesh.name = 'palm'
  return mesh
}

/* ------------------------------------------------------------
 *  阔叶乔木（不是椰子树）：分叉树干 + 多层团状树冠
 *  用于「家」所在小岛的房子后面
 * ---------------------------------------------------------- */

let broadMat = null
/** 阔叶树共享材质（叶团同样随风轻摆，但幅度比椰树小） */
export function getBroadleafMaterial() {
  if (broadMat) return broadMat
  broadMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.01,
    flatShading: true,
    side: THREE.DoubleSide,
    emissive: new THREE.Color('#2b3324'),
    emissiveIntensity: 0.45,
  })
  broadMat.userData.uTime = { value: 0 }
  broadMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = broadMat.userData.uTime
    shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      /* glsl */ `
      #include <begin_vertex>
      float ph = modelMatrix[3].x * 0.31 + modelMatrix[3].z * 0.27;
      float hk = clamp((transformed.y - 2.0) * 0.06, 0.0, 0.55);
      transformed.x += sin(uTime * 0.86 + ph) * hk * 0.26;
      transformed.z += cos(uTime * 0.72 + ph * 1.3) * hk * 0.2;
      `
    )
  }
  return broadMat
}

/**
 * 生成一棵阔叶乔木
 * @param {{scale?:number, hue?:number}} opt
 *   scale 整体缩放；hue 0~1 用于把树冠在黄绿↔深绿之间偏移
 */
export function makeBroadleafTree(opt = {}) {
  const sc = opt.scale ?? 1
  const hueShift = opt.hue ?? Math.random()
  const b = builder()
  const trunkA = new THREE.Color('#6b5334')
  const trunkB = new THREE.Color('#8a6c45')

  // 树干：略微弯曲的锥形柱
  const H = rand(4.6, 6.4) * sc
  const lean = rand(-0.5, 0.5) * sc
  const segs = 5
  const r0 = 0.3 * sc
  let prevRing = null
  for (let i = 0; i <= segs; i++) {
    const t = i / segs
    const y = H * t
    const cx = lean * t * t
    const rr = r0 * (1 - t * 0.62)
    const ring = []
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2
      ring.push(new THREE.Vector3(cx + Math.cos(a) * rr, y, Math.sin(a) * rr))
    }
    if (prevRing) {
      for (let k = 0; k < 7; k++) {
        const k2 = (k + 1) % 7
        const c0 = trunkA.clone().lerp(trunkB, 0.25 + 0.5 * (k % 2))
        b.quad(prevRing[k], prevRing[k2], ring[k2], ring[k], c0, c0, c0, c0)
      }
    }
    prevRing = ring
  }

  // 分叉枝干
  const crownY = H * 0.86
  const branchEnds = []
  const branchN = 3
  for (let i = 0; i < branchN; i++) {
    const a = (i / branchN) * Math.PI * 2 + rand(-0.4, 0.4)
    const len = rand(1.5, 2.4) * sc
    const tip = new THREE.Vector3(
      lean * 0.75 + Math.cos(a) * len,
      crownY + rand(0.2, 1.0) * sc,
      Math.sin(a) * len
    )
    const mid = new THREE.Vector3(lean * 0.7 + Math.cos(a) * len * 0.45, crownY * 1.02, Math.sin(a) * len * 0.45)
    const rad = 0.11 * sc
    const up = new THREE.Vector3(0, 1, 0)
    const dir = tip.clone().sub(mid).normalize()
    const side = new THREE.Vector3().crossVectors(dir, up).normalize().multiplyScalar(rad)
    const side2 = new THREE.Vector3().crossVectors(dir, side).normalize().multiplyScalar(rad)
    const c0 = trunkA
    const ring0 = [
      mid.clone().add(side), mid.clone().add(side2), mid.clone().sub(side), mid.clone().sub(side2),
    ]
    const ring1 = [
      tip.clone().add(side.clone().multiplyScalar(0.5)), tip.clone().add(side2.clone().multiplyScalar(0.5)),
      tip.clone().sub(side.clone().multiplyScalar(0.5)), tip.clone().sub(side2.clone().multiplyScalar(0.5)),
    ]
    for (let k = 0; k < 4; k++) {
      const k2 = (k + 1) % 4
      b.quad(ring0[k], ring0[k2], ring1[k2], ring1[k], c0, c0, c0, c0)
    }
    branchEnds.push(tip)
  }

  // 树冠：多个扁球团（用 icosahedron 拼，flat shading 出来是成簇的叶团）
  const leafDark = new THREE.Color('#2f6b33').offsetHSL(hueShift * 0.08 - 0.03, 0, 0)
  const leafMid = new THREE.Color('#48913f')
  const leafLight = new THREE.Color('#6fb14b')
  const blobs = []
  const crownCenter = new THREE.Vector3(lean * 0.75, crownY + 1.5 * sc, 0)
  blobs.push({ p: crownCenter.clone(), r: rand(2.1, 2.6) * sc })
  for (const e of branchEnds) blobs.push({ p: e, r: rand(1.3, 1.9) * sc })
  blobs.push({ p: crownCenter.clone().add(new THREE.Vector3(0, 1.5 * sc, 0)), r: rand(1.5, 2.0) * sc })
  for (let i = 0; i < 4; i++) {
    const a = rand(Math.PI * 2)
    const rr = rand(1.4, 2.4) * sc
    blobs.push({
      p: crownCenter.clone().add(new THREE.Vector3(Math.cos(a) * rr, rand(-0.5, 0.6) * sc, Math.sin(a) * rr)),
      r: rand(1.0, 1.6) * sc,
    })
  }

  const extras = []
  for (const bl of blobs) {
    const sph = new THREE.IcosahedronGeometry(bl.r, 1)
    // 顶点扰动：把光滑球打散成叶簇
    const pa = sph.attributes.position
    for (let i = 0; i < pa.count; i++) {
      const k = 0.82 + Math.random() * 0.34
      pa.setXYZ(i, pa.getX(i) * k, pa.getY(i) * k * 0.86, pa.getZ(i) * k)
    }
    const tint = leafDark.clone().lerp(leafMid, Math.random() * 0.75)
    if (Math.random() < 0.35) tint.lerp(leafLight, 0.45)
    vertexPaint(sph, tint)
    sph.translate(bl.p.x, bl.p.y, bl.p.z)
    // 越靠上越亮，模拟顶光
    const ca = sph.attributes.color
    const cy = bl.p.y
    for (let i = 0; i < ca.count; i++) {
      const y = sph.attributes.position.getY(i)
      const k = clamp((y - (cy - bl.r)) / (bl.r * 2), 0, 1)
      ca.setXYZ(i,
        ca.getX(i) * (0.78 + k * 0.45),
        ca.getY(i) * (0.8 + k * 0.4),
        ca.getZ(i) * (0.78 + k * 0.42))
    }
    extras.push(sph)
  }

  const merged = mergeGeometries([b.build().toNonIndexed(), ...extras], false)
  const mesh = new THREE.Mesh(merged, getBroadleafMaterial())
  mesh.name = 'tree'
  return mesh
}

/* ------------------------------------------------------------
 *  浅水海草：一丛细长叶片，灰阶顶点色（由实例色决定颜色）
 * ---------------------------------------------------------- */
export function makeSeagrassGeo(clump = 7, height = 1.8) {
  const b = builder()
  const grey = (v) => new THREE.Color(v, v, v)
  for (let i = 0; i < clump; i++) {
    const a = (i / clump) * Math.PI * 2 + rand(-0.4, 0.4)
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a))
    const side = new THREE.Vector3(-dir.z, 0, dir.x)
    const hh = height * rand(0.55, 1.2)
    const lean = rand(0.2, 0.55)
    const w0 = rand(0.05, 0.085)
    const seg = 4
    const pts = []
    for (let k = 0; k <= seg; k++) {
      const t = k / seg
      pts.push(
        new THREE.Vector3(
          dir.x * lean * hh * t * t,
          hh * t,
          dir.z * lean * hh * t * t
        )
      )
    }
    for (let k = 0; k < seg; k++) {
      const p0 = pts[k]
      const p1 = pts[k + 1]
      const wA = w0 * (1 - (k / seg) * 0.8)
      const wB = w0 * (1 - ((k + 1) / seg) * 0.8)
      const c0 = grey(0.42 + 0.58 * (k / seg))
      const c1 = grey(0.42 + 0.58 * ((k + 1) / seg))
      b.quad(
        p0.clone().addScaledVector(side, -wA), p0.clone().addScaledVector(side, wA),
        p1.clone().addScaledVector(side, wB), p1.clone().addScaledVector(side, -wB),
        c0, c0, c1, c1
      )
    }
  }
  return b.build()
}

/* ------------------------------------------------------------
 *  海带：宽而卷曲的带状叶，随水飘
 * ---------------------------------------------------------- */
export function makeKelpGeo(blades = 3) {
  const b = builder()
  const grey = (v) => new THREE.Color(v, v, v)
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2 + rand(-0.5, 0.5)
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a))
    const side = new THREE.Vector3(-dir.z, 0, dir.x)
    const hh = rand(1.6, 3.0)
    const w = rand(0.26, 0.44)
    const seg = 7
    const twist = rand(0.6, 1.4)
    for (let k = 0; k < seg; k++) {
      const t0 = k / seg
      const t1 = (k + 1) / seg
      const sway0 = Math.sin(t0 * 3.4 + twist) * 0.34
      const sway1 = Math.sin(t1 * 3.4 + twist) * 0.34
      const p0 = new THREE.Vector3(dir.x * sway0, hh * t0, dir.z * sway0)
      const p1 = new THREE.Vector3(dir.x * sway1, hh * t1, dir.z * sway1)
      const wA = w * Math.sin(Math.PI * (0.15 + t0 * 0.82))
      const wB = w * Math.sin(Math.PI * (0.15 + t1 * 0.82))
      // 叶面在侧向上带一点卷曲
      const curl0 = Math.cos(t0 * 4.2 + twist) * wA * 0.25
      const curl1 = Math.cos(t1 * 4.2 + twist) * wB * 0.25
      const c0 = grey(0.44 + 0.56 * t0)
      const c1 = grey(0.44 + 0.56 * t1)
      b.quad(
        p0.clone().addScaledVector(side, -wA).addScaledVector(dir, curl0),
        p0.clone().addScaledVector(side, wA).addScaledVector(dir, curl0),
        p1.clone().addScaledVector(side, wB).addScaledVector(dir, curl1),
        p1.clone().addScaledVector(side, -wB).addScaledVector(dir, curl1),
        c0, c0, c1, c1
      )
    }
  }
  return b.build()
}
