/**
 * ============================================================
 *  岛上商店：两层小别墅
 *  石基 + 门廊台阶 + 木框门 + 玻璃窗 + 二层阳台栏杆 +
 *  双坡瓦屋顶 + 山墙圆窗 + 烟囱 + 正面「商店」招牌
 *  正面朝 -z（面向沙滩/栈桥方向）
 * ============================================================
 */
import * as THREE from 'three'
import { rand } from './utils.js'

/** 屋顶瓦片贴图（陶土色横瓦 + 竖缝） */
function makeRoofTexture() {
  const S = 256
  const c = document.createElement('canvas')
  c.width = c.height = S
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#b8543a'
  ctx.fillRect(0, 0, S, S)
  const rows = 10
  const rh = S / rows
  for (let r = 0; r < rows; r++) {
    const y = r * rh
    // 每排瓦片的明暗
    const g = ctx.createLinearGradient(0, y, 0, y + rh)
    g.addColorStop(0, 'rgba(255,190,150,0.35)')
    g.addColorStop(0.55, 'rgba(180,80,50,0.15)')
    g.addColorStop(1, 'rgba(90,40,26,0.45)')
    ctx.fillStyle = g
    ctx.fillRect(0, y, S, rh)
    // 竖缝（错缝铺贴）
    const offset = (r % 2) * (S / 16)
    for (let i = 0; i < 8; i++) {
      const x = offset + (i * S) / 8
      ctx.strokeStyle = 'rgba(96,44,28,0.45)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x, y + rh)
      ctx.stroke()
    }
    // 瓦片下沿高光
    ctx.strokeStyle = 'rgba(255,205,170,0.35)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(0, y + 1)
    ctx.lineTo(S, y + 1)
    ctx.stroke()
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(2.5, 2)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** 招牌贴图：白底 + 海蓝描边 + 蓝字 */
function makeSignTexture() {
  const W = 1024
  const H = 256
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')
  // 白底
  ctx.fillStyle = '#fbfdff'
  ctx.fillRect(0, 0, W, H)
  // 极淡的蓝斜纹，别让白底太空
  ctx.save()
  for (let i = -H; i < W; i += 28) {
    ctx.strokeStyle = 'rgba(31,102,168,0.055)'
    ctx.lineWidth = 11
    ctx.beginPath()
    ctx.moveTo(i, 0)
    ctx.lineTo(i + H, H)
    ctx.stroke()
  }
  ctx.restore()
  // 双层蓝框
  ctx.strokeStyle = '#1d6aa8'
  ctx.lineWidth = 18
  ctx.strokeRect(15, 15, W - 30, H - 30)
  ctx.strokeStyle = '#8ec8ea'
  ctx.lineWidth = 5
  ctx.strokeRect(38, 38, W - 76, H - 76)
  // 四角小方块
  ctx.fillStyle = '#2b7cb8'
  for (const [cx, cy] of [[46, 46], [W - 46, 46], [46, H - 46], [W - 46, H - 46]]) {
    ctx.fillRect(cx - 7, cy - 7, 14, 14)
  }
  // 主字
  ctx.fillStyle = '#14547f'
  ctx.font = 'bold 140px "STKaiti", "KaiTi", "Microsoft YaHei", serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('商  店', W / 2, 112)
  // 副字
  ctx.fillStyle = '#3f8ec2'
  ctx.font = 'bold 30px "Trebuchet MS", "Microsoft YaHei", sans-serif'
  ctx.fillText('F I S H I N G   S H O P', W / 2, 204)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** 蓝白条纹雨篷贴图 */
function makeAwningTexture() {
  const S = 128
  const c = document.createElement('canvas')
  c.width = c.height = S
  const ctx = c.getContext('2d')
  const n = 8
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = i % 2 ? '#2f78b4' : '#fdfeff'
    ctx.fillRect((i * S) / n, 0, S / n + 1, S)
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(3, 1)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/**
 * 创建商店：一层大平房（白墙 + 海蓝屋顶 / 蓝色门窗套 / 蓝白条纹雨篷 + 大招牌）
 * 正面朝 -z（面向沙滩与栈桥）
 */
export function createShopVilla() {
  const g = new THREE.Group()

  // ---------- 材质：白 + 海蓝 ----------
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#d8d2c4', roughness: 0.92 })
  const wallMat = new THREE.MeshStandardMaterial({
    color: '#fdfcf7', roughness: 0.82, emissive: '#4a4a52', emissiveIntensity: 0.16,
  })
  const whiteMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 })
  const blueMat = new THREE.MeshStandardMaterial({ color: '#2b6ea8', roughness: 0.66 })
  const blueDeepMat = new THREE.MeshStandardMaterial({ color: '#1c5484', roughness: 0.62 })
  const blueLightMat = new THREE.MeshStandardMaterial({ color: '#5fa6d4', roughness: 0.6 })
  const roofMat = new THREE.MeshStandardMaterial({ color: '#2a6fa9', roughness: 0.46, metalness: 0.14 })
  const woodMat = new THREE.MeshStandardMaterial({ color: '#9a6a3c', roughness: 0.78 })
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#bfe6f8', emissive: '#ffe0a8', emissiveIntensity: 0.5,
    roughness: 0.12, metalness: 0.3,
  })
  const awningMat = new THREE.MeshStandardMaterial({
    map: makeAwningTexture(), roughness: 0.8, side: THREE.DoubleSide,
  })
  const leafMat = new THREE.MeshStandardMaterial({ color: '#3f8f4a', roughness: 0.85 })
  const potMat = new THREE.MeshStandardMaterial({ color: '#c1663f', roughness: 0.85 })
  const lampMat = new THREE.MeshStandardMaterial({
    color: '#fff3cf', emissive: '#ffcf7a', emissiveIntensity: 1.5, roughness: 0.4,
  })
  const goldMat = new THREE.MeshStandardMaterial({ color: '#e8c86a', roughness: 0.25, metalness: 0.85 })

  const box = (w, h, d, mat, x, y, z, ry = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
    m.position.set(x, y, z)
    m.rotation.y = ry
    g.add(m)
    return m
  }

  // ---------- 尺寸：比原来大一圈的一层平房 ----------
  const GF = { y0: 0.5, y1: 6.4, w: 13.0, d: 8.6 }
  const frontZ = -GF.d / 2                 // 正面墙面 z

  // ---------- 石基 / 墙体 / 蓝色勒脚 ----------
  box(GF.w + 0.9, 0.5, GF.d + 0.9, stoneMat, 0, 0.25, 0)
  box(GF.w, GF.y1 - GF.y0, GF.d, wallMat, 0, (GF.y0 + GF.y1) / 2, 0)
  box(GF.w + 0.16, 0.74, GF.d + 0.16, blueDeepMat, 0, GF.y0 + 0.37, 0)   // 蓝色勒脚
  box(GF.w + 0.3, 0.15, GF.d + 0.3, whiteMat, 0, GF.y0 + 0.8, 0)         // 白色腰线

  // 四角蓝色壁柱 + 白色柱头
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      box(0.44, GF.y1 - GF.y0, 0.44, blueMat, sx * (GF.w / 2 - 0.02), (GF.y0 + GF.y1) / 2, sz * (GF.d / 2 - 0.02))
      box(0.58, 0.16, 0.58, whiteMat, sx * (GF.w / 2 - 0.02), GF.y1 - 0.09, sz * (GF.d / 2 - 0.02))
    }
  }
  // 檐下白饰带
  box(GF.w + 0.34, 0.2, GF.d + 0.34, whiteMat, 0, GF.y1 - 0.3, 0)

  // ---------- 门 ----------
  const doorW = 2.8
  const doorH = 3.0
  box(doorW + 0.5, doorH + 0.46, 0.2, whiteMat, 0, GF.y0 + doorH / 2 + 0.1, frontZ - 0.05)  // 白门套
  box(doorW, doorH, 0.12, blueMat, 0, GF.y0 + doorH / 2, frontZ - 0.15)                       // 蓝门板
  box(0.07, doorH - 0.1, 0.03, blueDeepMat, 0, GF.y0 + doorH / 2, frontZ - 0.22)              // 双开门缝
  for (const s of [-1, 1]) {
    box(doorW * 0.32, doorH * 0.4, 0.03, glassMat, s * doorW * 0.24, GF.y0 + doorH * 0.7, frontZ - 0.22)
  }
  // 金色门把手
  for (const s of [-1, 1]) {
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), goldMat)
    knob.position.set(s * 0.22, GF.y0 + doorH * 0.45, frontZ - 0.25)
    g.add(knob)
  }
  // 门口三级台阶
  for (let i = 0; i < 3; i++) {
    box(4.0 + i * 0.62, 0.16, 0.62, stoneMat, 0, 0.42 - i * 0.15, frontZ - 0.5 - i * 0.53)
  }

  // ---------- 蓝白条纹雨篷 + 白柱 ----------
  {
    const aw = 4.3
    const ad = 1.7
    const topY = GF.y0 + doorH + 0.22      // 雨篷挂在门楣上方，别压到招牌
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(aw, 0.1, ad), awningMat)
    canopy.position.set(0, topY, frontZ - ad / 2 + 0.1)
    canopy.rotation.x = -0.26
    g.add(canopy)
    // 篷前白边 + 蓝白波浪下摆
    const frontEdge = new THREE.Mesh(new THREE.BoxGeometry(aw, 0.3, 0.08), whiteMat)
    frontEdge.position.set(0, topY - 0.36, frontZ - ad + 0.1)
    g.add(frontEdge)
    for (let i = 0; i < 10; i++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), i % 2 ? blueMat : whiteMat)
      s.position.set(-aw / 2 + 0.2 + i * ((aw - 0.4) / 9), topY - 0.52, frontZ - ad + 0.1)
      s.scale.set(1, 0.6, 0.6)
      g.add(s)
    }
    // 两根白色支撑柱
    for (const s of [-1, 1]) {
      const ph = topY - 0.42
      box(0.15, ph, 0.15, whiteMat, s * (aw / 2 - 0.22), ph / 2 + 0.08, frontZ - ad + 0.2)
    }
  }

  // ---------- 窗 ----------
  const makeWindow = (x, y, z, w, h, ry = 0, withShutter = true) => {
    const grp = new THREE.Group()
    grp.position.set(x, y, z)
    grp.rotation.y = ry
    // 白框
    const f1 = new THREE.Mesh(new THREE.BoxGeometry(w + 0.26, h + 0.26, 0.13), whiteMat)
    grp.add(f1)
    // 玻璃
    const glass = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.07), glassMat)
    glass.position.z = -0.07
    grp.add(glass)
    // 十字窗棂（蓝）
    const barV = new THREE.Mesh(new THREE.BoxGeometry(0.08, h, 0.09), blueMat)
    barV.position.z = -0.11
    grp.add(barV)
    const barH = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, 0.09), blueMat)
    barH.position.z = -0.11
    grp.add(barH)
    // 窗台（白）
    const sill = new THREE.Mesh(new THREE.BoxGeometry(w + 0.46, 0.11, 0.28), whiteMat)
    sill.position.set(0, -h / 2 - 0.16, -0.07)
    grp.add(sill)
    // 蓝色百叶窗（左右）
    if (withShutter) {
      for (const s of [-1, 1]) {
        const sh = new THREE.Mesh(new THREE.BoxGeometry(w * 0.32, h * 0.98, 0.07), blueMat)
        sh.position.set(s * (w / 2 + w * 0.2), 0, -0.04)
        sh.rotation.y = s * 0.2
        grp.add(sh)
        // 百叶条纹
        for (let i = 0; i < 6; i++) {
          const slat = new THREE.Mesh(new THREE.BoxGeometry(w * 0.3, 0.035, 0.03), blueDeepMat)
          slat.position.set(s * (w / 2 + w * 0.2), -h * 0.4 + i * (h * 0.16), -0.08)
          slat.rotation.y = s * 0.2
          grp.add(slat)
        }
      }
    }
    g.add(grp)
    return grp
  }
  // 正面两扇大窗
  makeWindow(-4.6, 2.6, frontZ - 0.02, 2.1, 2.3)
  makeWindow(4.6, 2.6, frontZ - 0.02, 2.1, 2.3)
  // 侧窗
  makeWindow(-GF.w / 2 - 0.01, 2.9, -0.9, 1.8, 1.9, -Math.PI / 2, false)
  makeWindow(-GF.w / 2 - 0.01, 2.9, 2.1, 1.8, 1.9, -Math.PI / 2, false)
  makeWindow(GF.w / 2 + 0.01, 2.9, -0.9, 1.8, 1.9, Math.PI / 2, false)
  makeWindow(GF.w / 2 + 0.01, 2.9, 2.1, 1.8, 1.9, Math.PI / 2, false)

  // ---------- 大招牌 ----------
  {
    const signW = 6.9
    const signH = 1.8
    const signY = 5.0
    // 白色外框 → 蓝色背板 → 白色描边 → 牌面
    box(signW + 0.62, signH + 0.62, 0.1, whiteMat, 0, signY, frontZ - 0.07)
    box(signW + 0.34, signH + 0.34, 0.14, blueMat, 0, signY, frontZ - 0.14)
    box(signW + 0.16, signH + 0.16, 0.06, whiteMat, 0, signY, frontZ - 0.21)
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(signW, signH),
      new THREE.MeshStandardMaterial({
        map: makeSignTexture(), roughness: 0.66, emissive: '#0f3b60', emissiveIntensity: 0.1,
      })
    )
    face.name = 'shop-sign'
    face.position.set(0, signY, frontZ - 0.25)
    face.rotation.y = Math.PI     // 面向 -z
    g.add(face)
    // 招牌两侧的小壁灯（照亮牌面）
    for (const s of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.26, 6), blueDeepMat)
      arm.rotation.x = Math.PI / 2
      arm.position.set(s * (signW / 2 + 0.42), signY, frontZ - 0.16)
      g.add(arm)
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), lampMat)
      bulb.position.set(s * (signW / 2 + 0.42), signY, frontZ - 0.32)
      g.add(bulb)
    }
  }

  // ---------- 屋顶：双坡蓝瓦（屋脊沿 x 方向） ----------
  {
    const eaveOver = 0.95
    const rw = GF.w + eaveOver * 2
    const halfD = GF.d / 2 + eaveOver
    const eaveY = GF.y1
    const ridgeY = GF.y1 + 2.45
    const slope = Math.atan2(ridgeY - eaveY, halfD)
    const slopeLen = Math.hypot(halfD, ridgeY - eaveY) + 0.14
    for (const s of [1, -1]) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(rw, 0.3, slopeLen), roofMat)
      slab.position.set(0, (eaveY + ridgeY) / 2, (s * halfD) / 2)
      slab.rotation.x = s * slope
      g.add(slab)
      // 檐口白色封檐板
      box(rw, 0.2, 0.22, whiteMat, 0, eaveY - 0.04, s * (halfD - 0.06))
    }
    // 屋脊（白）
    box(rw + 0.12, 0.24, 0.46, whiteMat, 0, ridgeY + 0.06, 0)
    box(rw + 0.12, 0.08, 0.56, blueLightMat, 0, ridgeY + 0.2, 0)
    // 两端山墙三角
    const tri = new THREE.Shape()
    tri.moveTo(-GF.d / 2, 0)
    tri.lineTo(GF.d / 2, 0)
    tri.lineTo(0, ridgeY - eaveY)
    tri.closePath()
    for (const s of [-1, 1]) {
      const geo = new THREE.ExtrudeGeometry(tri, { depth: 0.22, bevelEnabled: false })
      const wall = new THREE.Mesh(geo, wallMat)
      wall.rotation.y = s * Math.PI / 2
      wall.position.set(s * (GF.w / 2) - s * 0.11, eaveY, 0)
      g.add(wall)
    }
    // 山墙上的蓝色通气百叶
    for (const s of [-1, 1]) {
      const vent = new THREE.Mesh(new THREE.CircleGeometry(0.36, 16), blueMat)
      vent.position.set(s * (GF.w / 2 + 0.12), eaveY + 0.95, 0)
      vent.rotation.y = s * Math.PI / 2
      g.add(vent)
    }
  }

  // ---------- 门口装饰 ----------
  // 壁灯
  for (const s of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.24, 6), blueDeepMat)
    arm.rotation.x = Math.PI / 2
    arm.position.set(s * 2.3, 3.35, frontZ - 0.12)
    g.add(arm)
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.26, 8, 1, true), lampMat)
    shade.position.set(s * 2.3, 3.24, frontZ - 0.26)
    g.add(shade)
  }
  // 窗下花箱
  for (const s of [-1, 1]) {
    const bx = s * 4.6
    box(2.2, 0.3, 0.34, whiteMat, bx, 1.32, frontZ - 0.24)
    for (let i = 0; i < 3; i++) {
      const fl = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.15, 0),
        new THREE.MeshStandardMaterial({
          color: ['#ff8fb1', '#ffd166', '#e07bff'][i % 3], roughness: 0.8,
        })
      )
      fl.position.set(bx - 0.7 + i * 0.7, 1.5, frontZ - 0.26)
      g.add(fl)
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), leafMat)
      leaf.position.set(bx - 0.7 + i * 0.7 + 0.1, 1.43, frontZ - 0.2)
      leaf.scale.set(1, 0.7, 0.8)
      g.add(leaf)
    }
  }
  // 门口两侧盆栽
  for (const s of [-1, 1]) {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.52, 10), potMat)
    pot.position.set(s * 3.0, 0.92, frontZ - 0.62)
    g.add(pot)
    const bush = new THREE.Mesh(new THREE.SphereGeometry(0.44, 10, 8), leafMat)
    bush.position.set(s * 3.0, 1.42, frontZ - 0.62)
    bush.scale.set(1, 0.85, 1)
    g.add(bush)
  }

  return g
}

/**
 * ============================================================
 *  玩家的家：豪华双层别墅
 *  - 比商店大一圈：前廊柱廊 + 二层大阳台 + 双坡瓦顶 + 侧翼
 *  - 正面朝 -z；二楼屋檐挂一盏暖黄照明灯（夜间点亮）
 *  - 返回 { group, lamp, lampLight, glass }
 * ============================================================
 */
export function createHomeVilla() {
  const g = new THREE.Group()

  // ---------- 材质（比商店更精致：白墙 + 石材勒脚 + 深木门窗） ----------
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#dcd3c2', roughness: 0.9 })
  const wallMat = new THREE.MeshStandardMaterial({
    color: '#fbf5e8', roughness: 0.78, emissive: '#3a2f22', emissiveIntensity: 0.16,
  })
  const wall2Mat = new THREE.MeshStandardMaterial({
    color: '#f2e7d3', roughness: 0.8, emissive: '#3a2f22', emissiveIntensity: 0.14,
  })
  const trimMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 })
  const woodMat = new THREE.MeshStandardMaterial({ color: '#7d5533', roughness: 0.72 })
  const woodDarkMat = new THREE.MeshStandardMaterial({ color: '#5c3d24', roughness: 0.75 })
  const roofMat = new THREE.MeshStandardMaterial({ map: makeRoofTexture(), roughness: 0.82 })
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#a9dff5', emissive: '#ffc16b', emissiveIntensity: 0.42,
    roughness: 0.12, metalness: 0.35, transparent: true, opacity: 0.92,
  })
  const goldMat = new THREE.MeshStandardMaterial({ color: '#e5bd66', roughness: 0.28, metalness: 0.85 })
  const lampGlassMat = new THREE.MeshStandardMaterial({
    color: '#fff0c4', emissive: '#ffb44a', emissiveIntensity: 0.35, roughness: 0.3,
  })

  const box = (w, h, d, mat, x, y, z, ry = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
    m.position.set(x, y, z)
    m.rotation.y = ry
    m.castShadow = true
    g.add(m)
    return m
  }

  // ---------- 尺寸 ----------
  const GF = { y0: 0.62, y1: 4.6, w: 11.4, d: 8.4 }
  const F2 = { y0: 4.6, y1: 7.5, w: 10.2, d: 7.3 }
  const frontZ = -GF.d / 2
  const f2FrontZ = -(F2.d / 2) - 0.05

  // ---------- 台基 / 一层 ----------
  box(GF.w + 1.4, 0.62, GF.d + 1.4, stoneMat, 0, 0.31, 0)          // 石基
  box(GF.w, GF.y1 - GF.y0, GF.d, wallMat, 0, (GF.y0 + GF.y1) / 2, 0)
  box(GF.w + 0.2, 0.34, GF.d + 0.2, stoneMat, 0, GF.y0 + 0.17, 0)  // 勒脚

  // ---------- 门廊（4 根立柱 + 顶棚） ----------
  const porchD = 2.6
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px = sx * (GF.w / 2 - 0.45)
      const pz = frontZ - (sz > 0 ? 0.25 : porchD)
      if (sz > 0) continue
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, GF.y1 - GF.y0 - 0.2, 12), trimMat)
      col.position.set(px, (GF.y0 + GF.y1) / 2, pz)
      g.add(col)
      // 柱础与柱头
      box(0.7, 0.22, 0.7, stoneMat, px, GF.y0 + 0.11, pz)
      box(0.66, 0.2, 0.66, trimMat, px, GF.y1 - 0.3, pz)
    }
  }
  // 门廊顶板
  box(GF.w - 0.4, 0.3, porchD + 0.5, stoneMat, 0, GF.y1 - 0.1, frontZ - porchD / 2 + 0.1)

  // ---------- 大门（双开门 + 门廊台阶） ----------
  const doorW = 2.4
  const doorH = 2.6
  box(doorW + 0.5, doorH + 0.34, 0.2, woodDarkMat, 0, GF.y0 + doorH / 2 + 0.1, frontZ - 0.06)
  for (const s of [-1, 1]) {
    box(doorW / 2 - 0.04, doorH, 0.12, woodMat, s * (doorW / 4), GF.y0 + doorH / 2, frontZ - 0.14)
    // 门板上的方形雕花
    box(doorW / 2 - 0.36, doorH * 0.42, 0.05, woodDarkMat, s * (doorW / 4), GF.y0 + doorH * 0.62, frontZ - 0.2)
    box(doorW / 2 - 0.36, doorH * 0.22, 0.05, woodDarkMat, s * (doorW / 4), GF.y0 + doorH * 0.24, frontZ - 0.2)
  }
  {
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), goldMat)
    knob.position.set(0.16, GF.y0 + doorH * 0.46, frontZ - 0.24)
    g.add(knob)
  }
  // 台阶（4 级，宽一些，气派）
  for (let i = 0; i < 4; i++) {
    box(3.6 + i * 0.6, 0.16, 0.56, stoneMat, 0, 0.54 - i * 0.13, frontZ - porchD + 0.1 - i * 0.52)
  }

  // ---------- 一层窗（带窗套 + 花箱） ----------
  const makeWindow = (x, y, z, w, h, ry = 0, flowerBox = false) => {
    const grp = new THREE.Group()
    grp.position.set(x, y, z)
    grp.rotation.y = ry
    const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.26, h + 0.26, 0.14), trimMat)
    grp.add(frame)
    const glass = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.08), glassMat)
    glass.position.z = -0.05
    grp.add(glass)
    // 拱顶装饰
    const arch = new THREE.Mesh(new THREE.TorusGeometry(w / 2 + 0.11, 0.08, 8, 18, Math.PI), trimMat)
    arch.position.set(0, h / 2 + 0.06, 0.02)
    grp.add(arch)
    // 竖棂
    for (const s of [-1, 1]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.07, h, 0.1), trimMat)
      bar.position.set(s * w * 0.17, 0, -0.1)
      grp.add(bar)
    }
    const sill = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, 0.12, 0.3), stoneMat)
    sill.position.set(0, -h / 2 - 0.16, -0.05)
    grp.add(sill)
    if (flowerBox) {
      const fb = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, 0.3, 0.32), woodDarkMat)
      fb.position.set(0, -h / 2 - 0.44, -0.18)
      grp.add(fb)
      for (let i = 0; i < 5; i++) {
        const fcol = ['#ff7a9c', '#ffd166', '#ff5d5d', '#ffb3d1', '#fff2a8'][i % 5]
        const blossom = new THREE.Mesh(
          new THREE.SphereGeometry(0.14, 7, 6),
          new THREE.MeshStandardMaterial({ color: fcol, roughness: 0.75, emissive: fcol, emissiveIntensity: 0.12 })
        )
        blossom.position.set(-w * 0.35 + (i / 4) * w * 0.7, -h / 2 - 0.26, -0.24)
        blossom.scale.y = 0.8
        grp.add(blossom)
      }
    }
    g.add(grp)
    return grp
  }
  makeWindow(-3.9, 2.6, frontZ - 0.02, 1.5, 1.7, 0, true)
  makeWindow(3.9, 2.6, frontZ - 0.02, 1.5, 1.7, 0, true)
  makeWindow(-GF.w / 2 - 0.01, 2.6, 2.0, 1.4, 1.6, -Math.PI / 2, false)
  makeWindow(-GF.w / 2 - 0.01, 2.6, -1.4, 1.4, 1.6, -Math.PI / 2, false)
  makeWindow(GF.w / 2 + 0.01, 2.6, 2.0, 1.4, 1.6, Math.PI / 2, false)
  makeWindow(GF.w / 2 + 0.01, 2.6, -1.4, 1.4, 1.6, Math.PI / 2, false)

  // ---------- 腰线 + 二层 ----------
  box(GF.w + 0.7, 0.34, GF.d + 0.7, stoneMat, 0, GF.y1 + 0.14, 0)
  box(F2.w, F2.y1 - F2.y0, F2.d, wall2Mat, 0, (F2.y0 + F2.y1) / 2, 0.15)
  // 二层四角壁柱
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      box(0.34, F2.y1 - F2.y0, 0.34, trimMat, sx * (F2.w / 2 - 0.1), (F2.y0 + F2.y1) / 2, sz * (F2.d / 2 - 0.1) + 0.15)
    }
  }
  makeWindow(-3.0, 6.0, f2FrontZ, 1.4, 1.7, 0, true)
  makeWindow(0, 6.0, f2FrontZ, 1.4, 1.7, 0, true)
  makeWindow(3.0, 6.0, f2FrontZ, 1.4, 1.7, 0, true)
  makeWindow(-F2.w / 2 - 0.01, 5.95, 2.2, 1.3, 1.6, -Math.PI / 2, false)
  makeWindow(F2.w / 2 + 0.01, 5.95, 2.2, 1.3, 1.6, Math.PI / 2, false)

  // ---------- 二层大阳台 ----------
  {
    const balY = F2.y0 + 0.2
    const balFront = f2FrontZ - 1.5
    box(F2.w + 1.6, 0.24, 1.7, stoneMat, 0, balY, balFront + 0.85)
    // 栏杆
    box(F2.w + 1.6, 0.1, 0.14, trimMat, 0, balY + 1.06, balFront + 0.1)
    box(F2.w + 1.6, 0.08, 0.12, trimMat, 0, balY + 0.18, balFront + 0.1)
    for (let i = 0; i <= 26; i++) {
      const x = -(F2.w + 1.4) / 2 + (i / 26) * (F2.w + 1.4)
      const bal = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.85, 8), trimMat)
      bal.position.set(x, balY + 0.62, balFront + 0.1)
      g.add(bal)
    }
    for (const s of [-1, 1]) {
      box(0.14, 0.1, 1.6, trimMat, s * (F2.w + 1.6) / 2, balY + 1.06, balFront + 0.85)
      for (let i = 0; i <= 6; i++) {
        const bal = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.85, 8), trimMat)
        bal.position.set(s * (F2.w + 1.6) / 2, balY + 0.62, balFront + 0.15 + i * 0.24)
        g.add(bal)
      }
    }
    // 阳台上的躺椅 + 盆栽
    for (const [px, pz] of [[-4.2, balFront + 0.9], [4.2, balFront + 0.9]]) {
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.36, 0.5, 12), new THREE.MeshStandardMaterial({ color: '#b8654a', roughness: 0.85 }))
      pot.position.set(px, balY + 0.37, pz)
      g.add(pot)
      const bush = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), new THREE.MeshStandardMaterial({ color: '#3f8f4a', roughness: 0.85 }))
      bush.position.set(px, balY + 0.86, pz)
      bush.scale.set(1, 0.9, 1)
      g.add(bush)
    }
  }

  // ---------- 双坡屋顶 + 老虎窗 ----------
  {
    const eaveX = F2.w / 2 + 0.75
    const eaveY = F2.y1
    const ridgeY = F2.y1 + 2.15
    const slope = Math.atan2(ridgeY - eaveY, eaveX)
    const slopeLen = Math.hypot(eaveX, ridgeY - eaveY) + 0.2
    const roofD = F2.d + 1.3
    for (const s of [1, -1]) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(slopeLen, 0.3, roofD), roofMat)
      slab.position.set(s * eaveX * 0.5, (ridgeY + eaveY) / 2, 0.15)
      slab.rotation.z = -s * slope
      slab.castShadow = true
      g.add(slab)
    }
    box(0.4, 0.3, roofD + 0.12, new THREE.MeshStandardMaterial({ color: '#8f3f2c', roughness: 0.85 }), 0, ridgeY + 0.08, 0.15)
    // 山墙
    const tri = new THREE.Shape()
    tri.moveTo(-F2.w / 2, 0)
    tri.lineTo(F2.w / 2, 0)
    tri.lineTo(0, ridgeY - eaveY)
    tri.closePath()
    for (const s of [-1, 1]) {
      const geo = new THREE.ExtrudeGeometry(tri, { depth: 0.26, bevelEnabled: false })
      const wall = new THREE.Mesh(geo, wallMat)
      wall.position.set(0, eaveY, s > 0 ? F2.d / 2 - 0.06 : f2FrontZ - 0.1)
      g.add(wall)
    }
    // 前山墙的拱窗
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.1, 8, 22), trimMat)
    ring.position.set(0, eaveY + 0.85, f2FrontZ - 0.16)
    g.add(ring)
    const porthole = new THREE.Mesh(new THREE.CircleGeometry(0.52, 22), glassMat)
    porthole.position.set(0, eaveY + 0.85, f2FrontZ - 0.18)
    porthole.rotation.y = Math.PI
    g.add(porthole)
    // 屋顶老虎窗（朝海一侧）
    const dormer = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.15, 1.1), wallMat)
    dormer.position.set(-2.4, eaveY + 0.95, f2FrontZ + 0.35)
    g.add(dormer)
    const dormerRoof = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.16, 1.35), roofMat)
    dormerRoof.position.set(-2.4, eaveY + 1.58, f2FrontZ + 0.35)
    dormerRoof.rotation.x = -0.18
    g.add(dormerRoof)
    const dg = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.7), glassMat)
    dg.position.set(-2.4, eaveY + 0.95, f2FrontZ - 0.21)
    dg.rotation.y = Math.PI
    g.add(dg)
  }

  // ---------- 烟囱 ----------
  {
    const ch = box(0.95, 3.0, 0.95, stoneMat, 3.3, 9.0, 1.9)
    ch.rotation.y = 0.12
    box(1.18, 0.22, 1.18, stoneMat, 3.3, 10.55, 1.9)
  }

  // ---------- 二楼屋檐照明灯（夜间点亮，暖黄氛围光） ----------
  // 挂在二楼屋檐下的一盏铁艺六角灯笼（全部构件都在墙体外面 z < f2FrontZ）
  const lampGroup = new THREE.Group()
  {
    const ironMat = new THREE.MeshStandardMaterial({ color: '#3b3128', roughness: 0.55, metalness: 0.55 })
    const LX = 0
    const LZ = f2FrontZ - 0.62          // 悬在屋檐外侧
    const topY = F2.y1 - 0.12
    const bodyY = F2.y1 - 0.66
    // 从墙里伸出来的横臂（贴住宅檐下沿，不越过屋顶线）
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.86), ironMat)
    arm.position.set(LX, topY + 0.02, LZ + 0.44)
    lampGroup.add(arm)
    // 吊杆
    const drop = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.26, 8), ironMat)
    drop.position.set(LX, topY - 0.12, LZ)
    lampGroup.add(drop)
    // 灯笼：顶盖 / 六角玻璃 / 四角立柱 / 底座 / 顶尖
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.30, 0.22, 6), ironMat)
    cap.position.set(LX, bodyY + 0.32, LZ)
    lampGroup.add(cap)
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.05, 6), ironMat)
    ring.position.set(LX, bodyY + 0.22, LZ)
    lampGroup.add(ring)
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.235, 0.42, 6), lampGlassMat)
    body.position.set(LX, bodyY, LZ)
    lampGroup.add(body)
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.44, 0.035), ironMat)
      post.position.set(LX + Math.cos(a) * 0.235, bodyY, LZ + Math.sin(a) * 0.235)
      post.rotation.y = -a
      lampGroup.add(post)
    }
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.24, 0.06, 6), ironMat)
    base.position.set(LX, bodyY - 0.24, LZ)
    lampGroup.add(base)
    const finial = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.16, 6), ironMat)
    finial.position.set(LX, bodyY - 0.34, LZ)
    finial.rotation.x = Math.PI
    lampGroup.add(finial)
    g.add(lampGroup)
  }
  // 光源：暖黄氛围光，往下打亮阳台与院子
  const lampLight = new THREE.PointLight(0xffb257, 0, 30, 1.55)
  lampLight.position.set(0, F2.y1 - 0.95, f2FrontZ - 1.05)
  g.add(lampLight)
  // 门口两支壁灯（夜间一起亮）
  for (const s of [-1, 1]) {
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.3, 8, 1, true), new THREE.MeshStandardMaterial({
      color: '#6b4a2c', roughness: 0.7, side: THREE.DoubleSide,
    }))
    shade.position.set(s * 1.75, 3.05, frontZ - 0.3)
    lampGroup.add(shade)
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), lampGlassMat)
    bulb.position.set(s * 1.75, 2.94, frontZ - 0.3)
    lampGroup.add(bulb)
  }
  const doorLight = new THREE.PointLight(0xffc06a, 0, 16, 1.8)
  doorLight.position.set(0, 2.6, frontZ - 1.2)
  g.add(doorLight)

  return { group: g, lampLight, doorLight, lampGlassMat, glassMat }
}
