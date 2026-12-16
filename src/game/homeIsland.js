/**
 * ============================================================
 *  「家」所在的小岛
 *  - 沙滩 + 草坪院子 + 豪华双层别墅（正面朝向商店小岛）
 *  - 院子四周白色栅栏，正前方一扇会感应开启的栅栏门
 *  - 石板路从沙滩水线穿过院门直达别墅台阶
 *  - 房子后面是阔叶乔木，房子周围是椰子树
 *  - 二楼屋檐照明灯：夜间点亮暖黄氛围光
 *  - 岛周一圈彩色珊瑚 / 海草
 * ============================================================
 */
import * as THREE from 'three'
import { rand, pick } from './utils.js'
import { makePalm, makeBroadleafTree, makeSeagrassGeo } from './flora.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { createHomeVilla } from './villa.js'

export const HOME = {
  x: -118,
  z: -34,
  beachRadius: 36,
  // 世界坐标下「安全区」（院子 + 房子）半宽/半深，进院子即安全
  yardHalfW: 9.5,
  yardHalfD: 12.5,
}

/** 圆盘地形顶点扰动（海岸线不那么规整） */
function warpCoast(geo, seedPhase = 0) {
  const pos = geo.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const r = Math.sqrt(x * x + y * y)
    if (r < 1e-4) continue
    const a = Math.atan2(y, x)
    const k =
      1 +
      0.075 * Math.sin(a * 3 + 2.1 + seedPhase) +
      0.05 * Math.sin(a * 5 + 0.7) +
      0.03 * Math.sin(a * 8 + 3.3) +
      0.016 * Math.sin(a * 12 + 1.9)
    pos.setX(i, x * k)
    pos.setY(i, y * k)
  }
  pos.needsUpdate = true
}

/**
 * 建家岛
 * @param {{ sandTexture?: THREE.Texture, toward?: {x:number,z:number} }} opts
 *   toward: 房子正面对着的世界坐标点（商店岛中心）
 */
export function createHomeIsland(opts = {}) {
  const group = new THREE.Group()
  group.position.set(HOME.x, 0, HOME.z)

  // 朝向：让别墅的「-z 正面」指向商店岛
  const target = opts.toward || { x: 0, z: 120 }
  const dx = target.x - HOME.x
  const dz = target.z - HOME.z
  const ry = Math.atan2(-dx, -dz)
  group.rotation.y = ry

  const R = HOME.beachRadius

  // ---------------- 沙滩 ----------------
  const sandMat = new THREE.MeshStandardMaterial({
    map: opts.sandTexture || null,
    color: opts.sandTexture ? '#efdfbe' : '#ecd9b4',
    roughness: 0.95,
  })
  const beachGeo = new THREE.CircleGeometry(R, 96)
  warpCoast(beachGeo, 1.7)
  {
    const pos = beachGeo.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const y = pos.getY(i)
      const d = Math.sqrt(x * x + y * y) / R
      const bump = Math.sin(x * 0.2) * Math.cos(y * 0.17) * 0.16 + Math.sin(x * 0.5 + 0.4) * 0.05
      pos.setZ(i, bump * Math.max(0, 1 - d * 0.9))
    }
    beachGeo.computeVertexNormals()
  }
  const beach = new THREE.Mesh(beachGeo, sandMat)
  beach.rotation.x = -Math.PI / 2
  beach.position.y = 0.14
  beach.receiveShadow = true
  group.add(beach)

  // 湿沙带
  const wetGeo = new THREE.RingGeometry(R - 2.6, R + 0.4, 96)
  warpCoast(wetGeo, 1.7)
  const wet = new THREE.Mesh(wetGeo, new THREE.MeshStandardMaterial({ color: '#d6c39c', roughness: 0.6 }))
  wet.rotation.x = -Math.PI / 2
  wet.position.y = 0.145
  group.add(wet)

  // ---------------- 草坪（院子 + 房后林地） ----------------
  const GRASS_R = 20.5
  const grassGeo = (() => {
    const g = new THREE.CircleGeometry(GRASS_R, 96)
    const pos = g.attributes.position
    const colors = new Float32Array(pos.count * 3)
    const cDark = new THREE.Color('#4f9a3e')
    const cMid = new THREE.Color('#74bd53')
    const cLight = new THREE.Color('#a9d071')
    const tmp = new THREE.Color()
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const y = pos.getY(i)
      const r = Math.hypot(x, y)
      if (r > 1e-4) {
        const a = Math.atan2(y, x)
        const k = 1 + 0.12 * Math.sin(a * 3 + 0.9) + 0.07 * Math.sin(a * 6 + 2.6) + 0.04 * Math.sin(a * 10 + 5.1)
        pos.setX(i, x * k)
        pos.setY(i, y * k)
      }
      const patch = Math.sin(x * 0.31) * Math.cos(y * 0.26) * 0.5 + 0.5
      tmp.copy(cDark).lerp(cMid, 0.3 + patch * 0.7)
      tmp.lerp(cLight, Math.max(0, Math.min(1, (r - GRASS_R * 0.62) / (GRASS_R * 0.4))) * 0.7)
      colors[i * 3] = tmp.r
      colors[i * 3 + 1] = tmp.g
      colors[i * 3 + 2] = tmp.b
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    return g
  })()
  const grassMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 })
  const grass = new THREE.Mesh(grassGeo, grassMat)
  grass.rotation.x = -Math.PI / 2
  grass.position.set(0, 0.3, 2)
  grass.receiveShadow = true
  group.add(grass)

  const GRASS_Y = 0.3

  // ---------------- 别墅 ----------------
  const villa = createHomeVilla()
  // 房子往后放一点，给前院留空间
  const HOUSE_Z = 8.35
  villa.group.position.set(0, GRASS_Y - 0.14, HOUSE_Z)
  group.add(villa.group)

  // 房子实心碰撞盒（世界坐标由 engine 用 center 换算）
  const houseBoxLocal = { x: 0, z: HOUSE_Z, hw: 9.64, hd: 6.7 }

  // ---------------- 院子栅栏 + 栅栏门 ----------------
  const YARD = { x0: -8.2, x1: 8.2, zFront: 0.4, zBack: -10.6 }   // zBack 靠海一侧
  /** 栅栏碰撞墙（岛内局部坐标）：供 engine 做步行碰撞 */
  const YARD_WALLS = [
    // 靠海一侧：中间是栅栏门（宵禁时封闭）
    { axis: 'z', at: YARD.zBack, from: YARD.x0, to: YARD.x1, gate: true },
    // 房前一侧：中间 9.2m 是通往前院的开口
    { axis: 'z', at: YARD.zFront, from: YARD.x0, to: YARD.x1, gapFrom: -4.6, gapTo: 4.6 },
    // 左右两侧实心
    { axis: 'x', at: YARD.x0, from: YARD.zBack, to: YARD.zFront },
    { axis: 'x', at: YARD.x1, from: YARD.zBack, to: YARD.zFront },
  ]
  const fenceGroup = new THREE.Group()
  group.add(fenceGroup)

  const postMat = new THREE.MeshStandardMaterial({ color: '#f7f4ea', roughness: 0.72 })
  const railMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.68 })
  const capMat = new THREE.MeshStandardMaterial({ color: '#e8e2d2', roughness: 0.6 })

  const addPost = (x, z, h = 1.5) => {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.24, h, 0.24), postMat)
    p.position.set(x, GRASS_Y + h / 2 - 0.02, z)
    p.castShadow = true
    fenceGroup.add(p)
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.26, 4), capMat)
    cap.position.set(x, GRASS_Y + h + 0.11, z)
    cap.rotation.y = Math.PI / 4
    fenceGroup.add(cap)
  }
  /** 一段栅栏：竖向板条 + 上下横杆 */
  const addFenceRun = (x0, z0, x1, z1) => {
    const dx = x1 - x0
    const dz = z1 - z0
    const len = Math.hypot(dx, dz)
    const n = Math.max(2, Math.round(len / 0.42))
    const yaw = Math.atan2(dx, dz)
    for (let i = 0; i <= n; i++) {
      const t = i / n
      const px = x0 + dx * t
      const pz = z0 + dz * t
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.13, 1.02, 0.07), railMat)
      slat.position.set(px, GRASS_Y + 0.62, pz)
      slat.rotation.y = yaw
      slat.castShadow = true
      fenceGroup.add(slat)
    }
    // 上下两根横杆
    for (const y of [0.42, 1.06]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.1, len), railMat)
      rail.position.set((x0 + x1) / 2, GRASS_Y + y, (z0 + z1) / 2)
      rail.rotation.y = yaw
      fenceGroup.add(rail)
    }
    // 收头的立柱
    addPost(x0, z0)
    addPost(x1, z1)
  }

  const GATE_W = 3.4
  // 左右两段前栅栏（留出门洞）
  addFenceRun(YARD.x0, YARD.zBack, YARD.x0, YARD.zFront)
  addFenceRun(YARD.x1, YARD.zBack, YARD.x1, YARD.zFront)
  addFenceRun(YARD.x0, YARD.zBack, -GATE_W / 2, YARD.zBack)
  addFenceRun(GATE_W / 2, YARD.zBack, YARD.x1, YARD.zBack)
  // 后侧两段（接到房子两侧）
  addFenceRun(YARD.x0, YARD.zFront, -4.6, YARD.zFront)
  addFenceRun(4.6, YARD.zFront, YARD.x1, YARD.zFront)

  // 栅栏门（两扇，绕立柱旋转开启）
  const gatePivotL = new THREE.Group()
  const gatePivotR = new THREE.Group()
  gatePivotL.position.set(-GATE_W / 2, GRASS_Y, YARD.zBack)
  gatePivotR.position.set(GATE_W / 2, GRASS_Y, YARD.zBack)
  fenceGroup.add(gatePivotL, gatePivotR)
  for (const [pivot, sign] of [[gatePivotL, 1], [gatePivotR, -1]]) {
    const halfW = GATE_W / 2
    const frame = new THREE.Mesh(new THREE.BoxGeometry(halfW, 0.12, 0.1), railMat)
    frame.position.set((sign * halfW) / 2, 1.16, 0)
    pivot.add(frame)
    const frame2 = new THREE.Mesh(new THREE.BoxGeometry(halfW, 0.1, 0.09), railMat)
    frame2.position.set((sign * halfW) / 2, 0.34, 0)
    pivot.add(frame2)
    const bars = 5
    for (let i = 1; i <= bars; i++) {
      const t = i / (bars + 1)
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.0, 0.06), railMat)
      bar.position.set(sign * halfW * t, 0.75, 0)
      pivot.add(bar)
    }
    // 门轴立柱
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.7, 0.22), postMat)
    post.position.set(0, 0.85, 0)
    pivot.add(post)
  }

  // 门口两盏小灯柱（夜里和屋檐灯一起亮）
  const gateLamps = []
  for (const s of [-1, 1]) {
    const px = s * (GATE_W / 2 + 0.55)
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 1.9, 8), postMat)
    pole.position.set(px, GRASS_Y + 0.95, YARD.zBack + 0.1)
    fenceGroup.add(pole)
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.36, 0.34), new THREE.MeshStandardMaterial({
      color: '#fff3cf', emissive: '#ffb44a', emissiveIntensity: 0.25, roughness: 0.4,
    }))
    head.position.set(px, GRASS_Y + 2.0, YARD.zBack + 0.1)
    fenceGroup.add(head)
    gateLamps.push(head)
  }

  // ---------------- 石板路（从水线 → 院门 → 台阶） ----------------
  const stoneMats = ['#c9c2b2', '#b8b2a2', '#d5cec0', '#a8a496', '#cfc6b4', '#b9b8a6'].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.92, flatShading: true })
  )
  const mossMat = new THREE.MeshStandardMaterial({ color: '#8f9b76', roughness: 0.95, flatShading: true })
  const stoneGeo = new THREE.CylinderGeometry(1, 1.05, 1, 7)
  {
    // 路径点：沙滩 → 院门 → 房子台阶
    const pts = [
      new THREE.Vector3(-0.6, 0, -29),
      new THREE.Vector3(0.9, 0, -22),
      new THREE.Vector3(-0.8, 0, -16),
      new THREE.Vector3(0.2, 0, -11.2),
      new THREE.Vector3(0, 0, -6.5),
      new THREE.Vector3(0, 0, 0.2),
      new THREE.Vector3(0, 0, 2.2),
    ]
    const curve = new THREE.CatmullRomCurve3(pts)
    const N = 46
    for (let i = 0; i <= N; i++) {
      const t = i / N
      const p = curve.getPoint(t)
      const tan = curve.getTangent(t)
      const side = new THREE.Vector3(-tan.z, 0, tan.x).normalize()
      const r = Math.hypot(p.x, p.z)
      const onGrass = r < GRASS_R * 0.95 && p.z > -22
      const baseY = onGrass ? GRASS_Y + 0.03 : 0.14
      // 主石板：每排 2 块
      for (const s of [-1, 1]) {
        if (Math.random() < 0.12) continue
        const off = s * rand(0.3, 0.46)
        const px = p.x + side.x * off + rand(-0.07, 0.07)
        const pz = p.z + side.z * off + rand(-0.07, 0.07)
        const rr = rand(0.22, 0.38)
        const slab = new THREE.Mesh(stoneGeo, Math.random() < 0.18 ? mossMat : pick(stoneMats))
        slab.position.set(px, baseY + 0.04, pz)
        slab.scale.set(rr, 0.1, rr * rand(0.78, 1.18))
        slab.rotation.y = rand(Math.PI * 2)
        slab.receiveShadow = true
        group.add(slab)
      }
      // 中缝小碎石
      if (i % 2 === 0) {
        for (let k = 0; k < 3; k++) {
          const off = rand(-0.2, 0.2)
          const px = p.x + side.x * off
          const pz = p.z + side.z * off
          const ps = rand(0.05, 0.11)
          const peb = new THREE.Mesh(stoneGeo, pick(stoneMats))
          peb.position.set(px, baseY + 0.02, pz)
          peb.scale.set(ps, 0.04, ps * rand(0.8, 1.2))
          group.add(peb)
        }
      }
      // 路缘石（每隔一段放一对略大的石头，看得出是「修过的路」）
      if (i % 3 === 0) {
        for (const s of [-1, 1]) {
          const off = s * rand(0.62, 0.78)
          const px = p.x + side.x * off
          const pz = p.z + side.z * off
          const kerb = new THREE.Mesh(stoneGeo, pick(stoneMats))
          kerb.position.set(px, baseY + 0.05, pz)
          const kr = rand(0.14, 0.22)
          kerb.scale.set(kr, 0.12, kr * rand(0.9, 1.3))
          kerb.rotation.y = rand(Math.PI * 2)
          group.add(kerb)
        }
      }
    }
  }

  // ---------------- 房子后面的阔叶树 ----------------
  {
    const spots = []
    let guard = 0
    while (spots.length < 9 && guard < 300) {
      guard++
      const x = rand(-15, 15)
      const z = rand(13, 26)
      if (Math.abs(x) < 10.9 && Math.abs(z - HOUSE_Z) < 7.8) continue
      if (Math.hypot(x, z) > GRASS_R - 1.5) continue
      if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 4.2)) continue
      spots.push({ x, z })
      const tree = makeBroadleafTree({ scale: rand(0.95, 1.35) })
      tree.position.set(x, GRASS_Y, z)
      tree.rotation.y = rand(Math.PI * 2)
      group.add(tree)
    }
    // 房子两侧再补 2 棵，让后面不空
    for (const [x, z] of [[-10.5, 12.5], [10.5, 12.8]]) {
      const tree = makeBroadleafTree({ scale: rand(1.0, 1.25) })
      tree.position.set(x, GRASS_Y, z)
      tree.rotation.y = rand(Math.PI * 2)
      group.add(tree)
    }
  }

  // ---------------- 房子周围的椰子树 ----------------
  {
    const spots = []
    let guard = 0
    while (spots.length < 11 && guard < 400) {
      guard++
      const a = rand(Math.PI * 2)
      const r = rand(14, R - 6)
      const x = Math.cos(a) * r
      const z = Math.sin(a) * r
      // 避开房子、院子、石板路
      if (Math.abs(x) < 13.5 && z > -12 && z < 19) continue
      if (Math.abs(x) < 3.2 && z < 6) continue
      if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 4.0)) continue
      spots.push({ x, z })
      const palm = makePalm({ scale: rand(0.85, 1.25) })
      palm.position.set(x, 0.16, z)
      palm.rotation.y = rand(Math.PI * 2)
      group.add(palm)
      // 沙滩边的椰子树下面撒两个椰子（细节）
      if (Math.random() < 0.5) {
        for (let k = 0; k < 2; k++) {
          const nut = new THREE.Mesh(
            new THREE.SphereGeometry(rand(0.16, 0.22), 8, 6),
            new THREE.MeshStandardMaterial({ color: '#7a5a34', roughness: 0.9 })
          )
          const na = rand(Math.PI * 2)
          nut.position.set(x + Math.cos(na) * rand(0.4, 1.1), 0.24, z + Math.sin(na) * rand(0.4, 1.1))
          group.add(nut)
        }
      }
    }
  }

  // ---------------- 院子里 / 房子周围的花草 ----------------
  {
    const flowerColors = ['#ff6f91', '#ffd166', '#ff5d5d', '#ffb3d1', '#fff2a8', '#c77dff', '#ff8f4d']
    const stemMat = new THREE.MeshStandardMaterial({ color: '#3f8f4a', roughness: 0.9 })
    // 花圃：院子两侧各一条
    const beds = [
      { x0: -7.6, x1: -5.6, z0: -9.6, z1: -2.0 },
      { x0: 5.6, x1: 7.6, z0: -9.6, z1: -2.0 },
    ]
    for (const bed of beds) {
      for (let i = 0; i < 26; i++) {
        const x = rand(bed.x0, bed.x1)
        const z = rand(bed.z0, bed.z1)
        const h = rand(0.35, 0.62)
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.035, h, 5), stemMat)
        stem.position.set(x, GRASS_Y + h / 2, z)
        group.add(stem)
        const col = pick(flowerColors)
        const petal = new THREE.Mesh(
          new THREE.SphereGeometry(rand(0.1, 0.16), 7, 6),
          new THREE.MeshStandardMaterial({ color: col, roughness: 0.72, emissive: col, emissiveIntensity: 0.16 })
        )
        petal.position.set(x, GRASS_Y + h, z)
        petal.scale.y = 0.75
        group.add(petal)
        // 叶子
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(rand(0.1, 0.16), 6, 5), stemMat)
        leaf.position.set(x + rand(-0.14, 0.14), GRASS_Y + h * 0.45, z + rand(-0.14, 0.14))
        leaf.scale.set(1.4, 0.35, 0.9)
        group.add(leaf)
      }
    }
    // 房子两侧灌木球 + 院子里的盆栽
    const bushMat = new THREE.MeshStandardMaterial({ color: '#3d8a48', roughness: 0.88, flatShading: true })
    for (const [bx, bz, bs] of [
      [-7.0, 4.6, 1.0], [7.0, 4.6, 1.05], [-9.4, 0.5, 0.85], [9.4, 0.5, 0.9],
      [-6.4, -11.6, 0.8], [6.4, -11.6, 0.85],
    ]) {
      const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(bs, 1), bushMat)
      bush.position.set(bx, GRASS_Y + bs * 0.62, bz)
      bush.scale.set(1, 0.78, 1)
      bush.castShadow = true
      group.add(bush)
    }
    // 碎石点缀
    for (let i = 0; i < 26; i++) {
      const a = rand(Math.PI * 2)
      const r = rand(6, GRASS_R - 2)
      const x = Math.cos(a) * r
      const z = Math.sin(a) * r + 2
      if (Math.abs(x) < 2.2 && z > -12 && z < 8) continue
      const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(rand(0.2, 0.5), 0), new THREE.MeshStandardMaterial({
        color: pick(['#b9b3a4', '#a8a496', '#c8c2b2']), roughness: 0.94, flatShading: true,
      }))
      rock.position.set(x, GRASS_Y + 0.08, z)
      rock.scale.y = 0.6
      rock.rotation.set(rand(3), rand(3), rand(3))
      group.add(rock)
    }
  }

  // ---------------- 岛周的彩色珊瑚 / 海草（浅水装饰） ----------------
  {
    const coralMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.6, emissive: '#ffffff', emissiveIntensity: 0.16, flatShading: true,
    })
    const palette = ['#ff7ab6', '#ff9f68', '#ffd166', '#7ce0c3', '#8ea6ff', '#c98bff', '#ff6b6b']

    /** 随机拼一株珊瑚，返回带顶点色的合并几何 */
    const makeCoralGeo = () => {
      const base = new THREE.Color(pick(palette))
      const parts = []
      const n = Math.round(rand(3, 6))
      for (let i = 0; i < n; i++) {
        const h = rand(0.5, 1.25)
        const cone = new THREE.CylinderGeometry(0.05, 0.13, h, 5).toNonIndexed()
        cone.translate(rand(-0.26, 0.26), h / 2, rand(-0.26, 0.26))
        parts.push(cone)
      }
      const bulb = new THREE.IcosahedronGeometry(rand(0.32, 0.55), 0).toNonIndexed()
      bulb.translate(0, 0.26, 0)
      parts.push(bulb)
      // 统一刷顶点色（每根枝条略带色差）
      for (const g2 of parts) {
        const cnt = g2.attributes.position.count
        const arr = new Float32Array(cnt * 3)
        const c = base.clone().offsetHSL(rand(-0.04, 0.04), 0, rand(-0.05, 0.09))
        for (let i = 0; i < cnt; i++) {
          arr[i * 3] = c.r
          arr[i * 3 + 1] = c.g
          arr[i * 3 + 2] = c.b
        }
        g2.setAttribute('color', new THREE.BufferAttribute(arr, 3))
        if (g2.attributes.uv) g2.deleteAttribute('uv')
        if (g2.attributes.normal) g2.deleteAttribute('normal')
      }
      return mergeGeometries(parts, false)
    }

    for (let i = 0; i < 52; i++) {
      const a = rand(Math.PI * 2)
      const r = rand(R + 2, R + 22)
      const m = new THREE.Mesh(makeCoralGeo(), coralMat)
      m.position.set(Math.cos(a) * r, -rand(0.3, 1.7), Math.sin(a) * r)
      m.rotation.y = rand(Math.PI * 2)
      m.scale.setScalar(rand(0.9, 1.9))
      group.add(m)
    }

    // 浅水海草簇（颜色靠实例顶点色 × 材质色，简单起见逐株给颜色）
    const weedGeo = makeSeagrassGeo(6, 0.9)
    const weedColors = ['#57c98a', '#7ad6a4', '#4fb37c', '#a8e06a', '#6fd0c0']
    for (let i = 0; i < 76; i++) {
      const a = rand(Math.PI * 2)
      const r = rand(R + 1.5, R + 16)
      const c = new THREE.Color(pick(weedColors))
      const w = new THREE.Mesh(weedGeo, new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: 0.8, side: THREE.DoubleSide,
        color: '#ffffff', emissive: c.clone().multiplyScalar(0.5), emissiveIntensity: 0.5,
      }))
      w.position.set(Math.cos(a) * r, -rand(0.4, 1.5), Math.sin(a) * r)
      w.rotation.y = rand(Math.PI * 2)
      w.scale.setScalar(rand(0.9, 1.7))
      group.add(w)
    }
  }

  // ---------------- 对外接口 ----------------
  const gateOpenRef = { v: 0 }   // 0 关 / 1 开
  let gateLocked = false         // 宵禁锁：天黑前进院后锁门，天亮才解锁

  /** 宵禁：锁门 / 天亮解锁 */
  function setGateLocked(v) {
    if (gateLocked === !!v) return
    gateLocked = !!v
  }

  /** 世界坐标 → 岛内局部坐标 */
  function toLocal(x, z) {
    const dx = x - HOME.x
    const dz = z - HOME.z
    const c = Math.cos(ry)
    const s = Math.sin(ry)
    // 逆旋转（ry 为绕 Y 的旋转角）
    return { x: dx * c - dz * s, z: dx * s + dz * c }
  }
  function toWorld(lx, lz) {
    const c = Math.cos(ry)
    const s = Math.sin(ry)
    return { x: HOME.x + lx * c + lz * s, z: HOME.z - lx * s + lz * c }
  }

  /** 是否在「安全区」：宽松判定，院子范围再外扩一圈（含门前的过渡地带） */
  function isInsideYard(x, z) {
    const l = toLocal(x, z)
    return (
      l.x > -HOME.yardHalfW && l.x < HOME.yardHalfW &&
      l.z > HOME.yardHalfD * -1.15 && l.z < HOME.yardHalfD * 0.62
    )
  }

  /**
   * 是否真正「进了院子」：严格按栅栏围墙判定
   * —— 玩家还在门外（墙上/墙外）时不算，锁门要用这个，
   *    否则人还没进门就把门关死，玩家会被关在外面被海啸卷走。
   */
  function isInsideWalls(x, z) {
    const l = toLocal(x, z)
    return l.x > YARD.x0 && l.x < YARD.x1 && l.z > YARD.zBack && l.z < YARD.zFront
  }

  /** 每帧：栅栏门感应 + 夜间灯光 */
  function update(dt, playerPos, nightK) {
    // 门：靠近门口 6m 内自动打开；宵禁锁上时永远不开（也关死）
    let near = false
    if (playerPos && !gateLocked) {
      const l = toLocal(playerPos.x, playerPos.z)
      const gateL = { x: 0, z: YARD.zBack }
      near = Math.hypot(l.x - gateL.x, l.z - gateL.z) < 6.5
    }
    const target = gateLocked ? 0 : (near ? 1 : 0)
    // 锁门时立刻关死（不再慢慢合拢），避免玩家趁开门动画溜出去
    if (gateLocked) gateOpenRef.v += (target - gateOpenRef.v) * Math.min(1, dt * 8)
    else gateOpenRef.v += (target - gateOpenRef.v) * Math.min(1, dt * 3.2)
    const k = gateOpenRef.v
    // 两扇门向外（朝海）旋开
    gatePivotL.rotation.y = -k * 1.35
    gatePivotR.rotation.y = k * 1.35

    // 夜灯
    const lk = Math.max(0, Math.min(1, nightK))
    villa.lampLight.intensity = 5.2 * lk
    villa.doorLight.intensity = 3.6 * lk
    villa.lampGlassMat.emissiveIntensity = 0.22 + 1.05 * lk
    for (const h of gateLamps) h.material.emissiveIntensity = 0.16 + 1.05 * lk
    // 夜里草坪压一点饱和度，避免夜景里绿得发光
    grassMat.color.setRGB(
      1 - lk * 0.42,
      1 - lk * 0.30,
      1 - lk * 0.16,
    )
  }

  return {
    group,
    center: { x: HOME.x, z: HOME.z },
    radius: R,
    houseBoxLocal,
    houseWorld: toWorld(houseBoxLocal.x, houseBoxLocal.z),
    doorLocal: { x: 0, z: YARD.zFront - 1.0 },
    gateLocal: { x: 0, z: YARD.zBack },
    toLocal,
    toWorld,
    isInsideYard,
    isInsideWalls,
    update,
    setGateLocked,
    get gateLocked() { return gateLocked },
    yardWalls: YARD_WALLS,
    get gateOpen() { return gateOpenRef.v },
    villa,
  }
}
