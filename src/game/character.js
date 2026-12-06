/**
 * ============================================================
 *  玩家角色 · 冰蓝精灵少女（程序化建模，按设定图重做）
 *  设计要点（对照参考图）：
 *   - 冰蓝渐变发：银白发顶 → 冰蓝中段 → 亮蓝发尾
 *   - 高扎双马尾，蓬松大卷，发根深蓝蝴蝶结 + 白色小发夹
 *   - 精灵尖耳、蓝色大眼、细眉、腮红
 *   - 深蓝海浪纹连衣裙：露肩背心 + 白纱荷叶袖 + 白色蕾丝裙边
 *     + 侧后一条冰蓝长拖尾
 *   - 白色露指手套、白色堆堆袜、深蓝厚底短靴（靴侧冰蓝浪纹）
 *  骨架、接口与旧模型完全一致：
 *   - 脚底 -0.509、帽顶约 0.79（外部缩放仍为 1.28）
 *   - 返回 { group, armPivots, legPivots, headGroup }
 * ============================================================
 */
import * as THREE from 'three'

/* 材质工厂 ------------------------------------------------- */
function cloth(color, opt = {}) {
  // sheen 让布料在斜光下有一层柔和的绒面反光，比纯 StandardMaterial 更像织物
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: opt.roughness ?? 0.72,
    metalness: 0,
    sheen: opt.sheen ?? 0.9,
    sheenColor: new THREE.Color(opt.sheenColor ?? '#ffffff'),
    sheenRoughness: opt.sheenRoughness ?? 0.5,
    side: opt.side ?? THREE.FrontSide,
    transparent: opt.transparent ?? false,
    opacity: opt.opacity ?? 1,
    flatShading: false,
  })
}

function skin(color = '#ffe0cd') {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.6,
    metalness: 0,
    sheen: 0.35,
    sheenColor: new THREE.Color('#ffb9a4'),
    sheenRoughness: 0.7,
  })
}

function hairMat(color, sheenColor = '#ffffff', rough = 0.5) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: rough,
    metalness: 0.02,
    sheen: 0.55,
    sheenColor: new THREE.Color(sheenColor),
    sheenRoughness: 0.45,
    clearcoat: 0.08,
    clearcoatRoughness: 0.5,
  })
}

const M = {
  skin: skin('#ffe0cd'),
  skinShade: skin('#f7c9b4'),
  // 冰蓝渐变发：三层色阶
  hair: hairMat('#b3d6f8', '#e8f5ff'),        // 发顶：银白偏蓝
  hairHi: hairMat('#e8f5ff', '#ffffff', 0.42), // 高光缕：近白
  hairBlue: hairMat('#8ecbf7', '#e2f4ff'),    // 中段：冰蓝
  hairDeep: hairMat('#6fb6ea', '#d2eeff'),    // 发尾：亮蓝

  clothWhite: cloth('#f9fcff', { sheenColor: '#d5e8ff', roughness: 0.58 }),
  clothNavy: cloth('#1f3f78', { sheenColor: '#84b8ff', roughness: 0.5 }),
  clothNavyDark: cloth('#142a52', { sheenColor: '#6d95d8', roughness: 0.55 }),
  ice: cloth('#7fd9fb', { sheenColor: '#ffffff', roughness: 0.3 }),
  iceDeep: cloth('#3fa9e0', { sheenColor: '#bfe9ff', roughness: 0.34 }),
  lace: new THREE.MeshPhysicalMaterial({
    color: '#ffffff', roughness: 0.52, metalness: 0,
    transparent: true, opacity: 0.9, side: THREE.DoubleSide,
    sheen: 1, sheenColor: new THREE.Color('#eaf5ff'), sheenRoughness: 0.5,
  }),
  veil: new THREE.MeshPhysicalMaterial({
    color: '#ffffff', roughness: 0.42, metalness: 0,
    transparent: true, opacity: 0.5, side: THREE.DoubleSide,
    sheen: 1, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.4,
    depthWrite: false,
  }),
  ribbon: cloth('#22376b', { sheenColor: '#7fa8f0', roughness: 0.44 }),
  ribbonDeep: cloth('#16264d', { sheenColor: '#5f86cf', roughness: 0.48 }),
  sock: cloth('#fbfdff', { sheenColor: '#e0ecff', roughness: 0.7 }),
  shoe: new THREE.MeshPhysicalMaterial({
    color: '#1a2b52', roughness: 0.34, metalness: 0.06,
    clearcoat: 0.6, clearcoatRoughness: 0.36,
  }),
  shoeSole: new THREE.MeshPhysicalMaterial({
    color: '#0f1c3a', roughness: 0.55, metalness: 0.04,
  }),
  metal: new THREE.MeshStandardMaterial({ color: '#e6dcc0', roughness: 0.26, metalness: 0.85 }),
  eyeWhite: new THREE.MeshStandardMaterial({ color: '#fdfdff', roughness: 0.16 }),
  iris: new THREE.MeshPhysicalMaterial({
    color: '#3fb2e6', roughness: 0.1, metalness: 0,
    emissive: new THREE.Color('#1f7fb4'), emissiveIntensity: 0.4,
    clearcoat: 1, clearcoatRoughness: 0.05,
  }),
  irisDark: new THREE.MeshStandardMaterial({ color: '#0f3350', roughness: 0.14 }),
  highlight: new THREE.MeshBasicMaterial({ color: '#ffffff' }),
  lash: new THREE.MeshStandardMaterial({ color: '#22364f', roughness: 0.62 }),
  brow: new THREE.MeshStandardMaterial({ color: '#a8c8e4', roughness: 0.7 }),
  lip: new THREE.MeshStandardMaterial({ color: '#e88a9b', roughness: 0.4 }),
  blush: new THREE.MeshBasicMaterial({
    color: '#ff9aa2', transparent: true, opacity: 0.32, depthWrite: false,
  }),
  spark: new THREE.MeshBasicMaterial({
    color: '#d9f4ff', transparent: true, opacity: 0.85, depthWrite: false,
  }),
}

/** 生成一个网格并挂到父级 */
function put(parent, geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat)
  m.position.set(x, y, z)
  parent.add(m)
  return m
}

/* ------------------------------------------------------------
 *  主构建
 * ---------------------------------------------------------- */
export function createAnimeGirl() {
  const g = new THREE.Group()

  /* ---------------- 腿 + 堆堆袜 + 厚底靴 ---------------- */
  const legPivots = []
  for (const s of [1, -1]) {
    const pivot = new THREE.Group()          // 以髋关节为轴，便于摆腿
    pivot.position.set(s * 0.086, -0.06, 0)
    g.add(pivot)
    legPivots.push(pivot)

    // 大腿（略微外八）
    const thigh = put(pivot, new THREE.CylinderGeometry(0.052, 0.042, 0.20, 10), M.skin, 0, -0.10, 0)
    thigh.rotation.z = s * 0.02

    // 白色堆堆袜：小腿中段，带两圈松垮的褶皱
    const sock = put(pivot, new THREE.CylinderGeometry(0.048, 0.039, 0.135, 10), M.sock, 0, -0.305, 0)
    sock.rotation.z = s * 0.02
    put(pivot, new THREE.CylinderGeometry(0.051, 0.047, 0.026, 10), M.sock, 0, -0.245, 0)
    put(pivot, new THREE.CylinderGeometry(0.049, 0.050, 0.018, 10), M.sock, 0, -0.272, 0)

    // 靴筒（深蓝，靴口一圈浅蓝滚边）
    put(pivot, new THREE.CylinderGeometry(0.049, 0.045, 0.105, 10), M.shoe, 0, -0.392, 0.002)
    put(pivot, new THREE.CylinderGeometry(0.0505, 0.0505, 0.012, 10), M.ice, 0, -0.447, 0.002)
    // 靴筒外侧的冰蓝浪纹（一小片斜贴的亮蓝）
    const wave = put(pivot, new THREE.SphereGeometry(0.030, 8, 6), M.ice, s * 0.036, -0.408, 0.022)
    wave.scale.set(0.5, 1.15, 0.9)
    wave.rotation.z = s * 0.45
    // 靴侧金属扣
    put(pivot, new THREE.SphereGeometry(0.011, 8, 6), M.metal, s * 0.045, -0.372, 0.012)

    // 鞋身 + 圆鞋头
    put(pivot, new THREE.BoxGeometry(0.086, 0.058, 0.115), M.shoe, 0, -0.462, 0.014)
    const toe = put(pivot, new THREE.SphereGeometry(0.044, 10, 8), M.shoe, 0, -0.466, 0.060)
    toe.scale.set(0.95, 0.74, 1.0)
    // 厚底（两段：浅色中底 + 深色大底）
    put(pivot, new THREE.BoxGeometry(0.092, 0.020, 0.132), M.sock, 0, -0.489, 0.016)
    put(pivot, new THREE.BoxGeometry(0.096, 0.020, 0.138), M.shoeSole, 0, -0.499, 0.016)
  }

  /* ---------------- 海浪纹连衣裙 ---------------- */
  // 裙摆三层：深蓝内层 → 冰蓝中层 → 白色蕾丝边；每片长度随角度起伏
  const PLEATS = 20
  const petals = [
    { r: 0.146, y: -0.026, h: 0.118, mat: M.clothNavy, tilt: 0.18, w: 0.082 },
    { r: 0.174, y: -0.078, h: 0.186, mat: M.ice, tilt: 0.34, w: 0.076 },
    { r: 0.190, y: -0.186, h: 0.062, mat: M.lace, tilt: 0.50, w: 0.072 },
  ]
  for (const L of petals) {
    for (let i = 0; i < PLEATS; i++) {
      const a = (i / PLEATS) * Math.PI * 2
      // 海浪起伏：前后略长、两侧起浪
      const k = 1 + 0.26 * Math.sin(a * 2 + 0.5) + 0.10 * Math.sin(a * 5 + 1.2)
      const p = put(g, new THREE.BoxGeometry(L.w, L.h * k, 0.012), L.mat,
        Math.cos(a) * L.r, L.y - (L.h * k - L.h) * 0.35, Math.sin(a) * L.r)
      p.rotation.y = -a + Math.PI / 2
      p.rotation.x = -L.tilt
      p.rotation.z = Math.cos(a) * 0.05
    }
  }
  // 裙摆主体（有体积的蓬裙：侧看也是钟形，不会只剩薄片）
  put(g, new THREE.CylinderGeometry(0.130, 0.186, 0.185, 24, 1, true), M.iceDeep, 0, -0.086, 0)
  // 下摆白色蕾丝圈
  put(g, new THREE.CylinderGeometry(0.186, 0.196, 0.034, 24, 1, true), M.lace, 0, -0.184, 0)
  // 中段一层白色荷叶边（参考图裙子中部的白纱）
  put(g, new THREE.CylinderGeometry(0.152, 0.176, 0.024, 24, 1, true), M.lace, 0, -0.106, 0)

  // 侧后长拖尾（参考图左侧那片冰蓝飘带）
  {
    const v1 = put(g, new THREE.BoxGeometry(0.115, 0.30, 0.010), M.ice, 0.135, -0.155, -0.115)
    v1.rotation.set(-0.30, 0.55, 0.42)
    const v2 = put(g, new THREE.BoxGeometry(0.075, 0.24, 0.008), M.lace, 0.185, -0.235, -0.185)
    v2.rotation.set(-0.34, 0.62, 0.50)
  }
  // 裙子内衬（防止从下往上看穿）
  put(g, new THREE.CylinderGeometry(0.128, 0.156, 0.195, 18, 1, true), M.clothNavyDark, 0, -0.072, 0)
  // 裙腰 + 腰线（冰蓝细带 + 金扣）
  put(g, new THREE.CylinderGeometry(0.124, 0.132, 0.05, 18), M.clothNavy, 0, 0.022, 0)
  put(g, new THREE.CylinderGeometry(0.129, 0.129, 0.012, 18), M.ice, 0, 0.044, 0)
  put(g, new THREE.SphereGeometry(0.011, 8, 6), M.metal, 0, 0.044, 0.128)
  // 背后白色系带（参考图背面的白蝴蝶结）
  for (const s of [1, -1]) {
    const tail = put(g, new THREE.BoxGeometry(0.028, 0.11, 0.008), M.clothWhite, s * 0.030, -0.012, -0.128)
    tail.rotation.z = s * 0.22
    tail.rotation.x = 0.12
  }
  const knot = put(g, new THREE.SphereGeometry(0.022, 10, 8), M.clothWhite, 0, 0.022, -0.132)
  knot.scale.set(1.3, 0.85, 0.7)

  /* ---------------- 上衣（深蓝露肩背心） ---------------- */
  const torsoProfile = [
    new THREE.Vector2(0.126, 0.0),
    new THREE.Vector2(0.116, 0.05),
    new THREE.Vector2(0.124, 0.12),
    new THREE.Vector2(0.136, 0.20),
    new THREE.Vector2(0.140, 0.27),
    new THREE.Vector2(0.126, 0.33),
    new THREE.Vector2(0.094, 0.372),
  ]
  put(g, new THREE.LatheGeometry(torsoProfile, 18), M.clothNavy, 0, 0.045, 0)
  // 胸前冰蓝浪纹（两片弧形贴片，做出设定的海浪印花）
  for (const s of [1, -1]) {
    const w = put(g, new THREE.SphereGeometry(0.052, 10, 8), M.ice,
      s * 0.052, 0.175, 0.108)
    w.scale.set(1.0, 0.5, 0.28)
    w.rotation.z = s * 0.5
    const w2 = put(g, new THREE.SphereGeometry(0.034, 10, 8), M.iceDeep,
      s * 0.088, 0.128, 0.098)
    w2.scale.set(0.9, 0.45, 0.24)
    w2.rotation.z = s * 0.9
  }
  // 露肩上缘的白色蕾丝边（前后各一圈）
  for (const s of [1, -1]) {
    const trim = put(g, new THREE.TorusGeometry(0.062, 0.011, 6, 14, Math.PI * 0.9), M.lace,
      s * 0.082, 0.348, 0.012)
    trim.rotation.x = -0.42
    trim.rotation.z = s * 0.55
    trim.scale.set(1.0, 0.6, 1.0)
  }
  // 白色立领
  put(g, new THREE.CylinderGeometry(0.050, 0.052, 0.045, 14), M.clothWhite, 0, 0.378, 0)
  put(g, new THREE.CylinderGeometry(0.052, 0.052, 0.008, 14), M.ice, 0, 0.400, 0)
  // 胸前白色小蝴蝶结 + 冰蓝坠饰
  put(g, new THREE.SphereGeometry(0.020, 10, 8), M.clothWhite, 0, 0.322, 0.120).scale.set(1.25, 0.8, 0.7)
  for (const s of [1, -1]) {
    const wing = put(g, new THREE.ConeGeometry(0.026, 0.052, 6), M.clothWhite, s * 0.032, 0.328, 0.118)
    wing.rotation.z = s * -Math.PI / 2
    wing.rotation.y = s * 0.34
    wing.scale.set(1, 1, 0.5)
  }
  const gem = put(g, new THREE.SphereGeometry(0.014, 10, 8), M.ice, 0, 0.292, 0.126)
  gem.scale.set(1, 1.3, 0.6)
  put(g, new THREE.SphereGeometry(0.006, 8, 6), M.spark, 0, 0.298, 0.134)

  /* ---------------- 脖子 + 头 ---------------- */
  put(g, new THREE.CylinderGeometry(0.040, 0.045, 0.06, 10), M.skinShade, 0, 0.395, 0)

  const headGroup = new THREE.Group()
  headGroup.position.set(0, 0.545, 0)
  g.add(headGroup)

  // 头（略呈蛋形：下半张脸收窄）
  const head = put(headGroup, new THREE.SphereGeometry(0.168, 20, 18), M.skin, 0, 0, 0)
  head.scale.set(0.98, 1.06, 0.95)
  // 下巴收一点
  const chin = put(headGroup, new THREE.SphereGeometry(0.100, 16, 12), M.skin, 0, -0.098, 0.030)
  chin.scale.set(0.92, 0.78, 0.92)

  /* ---------------- 精灵尖耳 ---------------- */
  for (const s of [1, -1]) {
    const ear = put(headGroup, new THREE.ConeGeometry(0.031, 0.100, 6), M.skin,
      s * 0.172, 0.002, 0.012)
    ear.rotation.z = s * -1.24          // 尖头朝外、略上挑
    ear.rotation.x = 0.26
    ear.scale.set(1, 1, 0.55)
    // 耳内一点阴影
    const inner = put(headGroup, new THREE.ConeGeometry(0.016, 0.072, 6), M.skinShade,
      s * 0.186, 0.006, 0.020)
    inner.rotation.z = s * -1.24
    inner.rotation.x = 0.26
    inner.scale.set(1, 1, 0.45)
  }

  /* ---------------- 眼睛（大眼 + 高光 + 睫毛） ---------------- */
  for (const s of [1, -1]) {
    const ex = s * 0.072
    const ey = 0.008
    const ez = 0.128

    // 眼窝阴影（一圈淡褐，让眼睛嵌进去）
    const socket = put(headGroup, new THREE.SphereGeometry(0.058, 12, 10), M.skinShade, ex, ey + 0.004, ez - 0.030)
    socket.scale.set(1.05, 0.95, 0.42)

    // 眼白
    const white = put(headGroup, new THREE.SphereGeometry(0.050, 14, 12), M.eyeWhite, ex, ey, ez)
    white.scale.set(1.02, 1.16, 0.52)

    // 虹膜（上缘被上眼睑压住 → 视觉上更像二次元大眼）
    const iris = put(headGroup, new THREE.SphereGeometry(0.034, 14, 12), M.iris, ex, ey - 0.002, ez + 0.020)
    iris.scale.set(1.0, 1.12, 0.5)

    // 瞳孔
    const pupil = put(headGroup, new THREE.SphereGeometry(0.017, 10, 8), M.irisDark, ex, ey - 0.002, ez + 0.033)
    pupil.scale.set(0.92, 1.05, 0.45)

    // 下缘反光（虹膜下方一圈亮蓝，二次元的通透感）
    const glow = put(headGroup, new THREE.SphereGeometry(0.020, 10, 8),
      new THREE.MeshBasicMaterial({ color: '#b8f2ff', transparent: true, opacity: 0.75, depthWrite: false }),
      ex, ey - 0.024, ez + 0.034)
    glow.scale.set(1.15, 0.55, 0.4)

    // 高光两枚：大左上 + 小右下
    put(headGroup, new THREE.SphereGeometry(0.0125, 8, 6), M.highlight, ex - 0.011 * s, ey + 0.020, ez + 0.040).scale.set(1, 1, 0.4)
    put(headGroup, new THREE.SphereGeometry(0.0062, 8, 6), M.highlight, ex + 0.014 * s, ey - 0.020, ez + 0.040).scale.set(1, 1, 0.4)

    // 上睫毛：沿眼球上缘的弧形，外侧加长上挑
    const lash = put(headGroup, new THREE.TorusGeometry(0.048, 0.0075, 6, 16, Math.PI * 0.92), M.lash,
      ex, ey + 0.006, ez + 0.012)
    lash.rotation.z = Math.PI * 0.04 * s
    lash.rotation.x = -0.16
    lash.scale.set(1.02, 1.10, 1)
    // 外侧眼尾
    const corner = put(headGroup, new THREE.ConeGeometry(0.009, 0.030, 5), M.lash, ex + 0.048 * s, ey + 0.020, ez + 0.008)
    corner.rotation.z = s * -1.05
    corner.rotation.x = -0.2
    // 下睫毛（很细的一条）
    const lower = put(headGroup, new THREE.TorusGeometry(0.046, 0.0032, 5, 14, Math.PI * 0.6), M.lash,
      ex, ey - 0.028, ez + 0.012)
    lower.rotation.z = Math.PI * 1.18
    lower.rotation.x = -0.12

    // 眉毛：细而弯，冰蓝灰
    const brow = put(headGroup, new THREE.TorusGeometry(0.040, 0.0055, 5, 12, Math.PI * 0.55), M.brow,
      ex, ey + 0.058, ez - 0.004)
    brow.rotation.z = s > 0 ? Math.PI * 0.78 : Math.PI * 0.66
    brow.rotation.x = -0.30
    brow.scale.set(1.0, 0.85, 1)

    // 腮红
    const blush = put(headGroup, new THREE.CircleGeometry(0.030, 12), M.blush, ex + 0.030 * s, ey - 0.055, ez - 0.012)
    blush.rotation.y = s * 0.55
    blush.scale.set(1.25, 0.75, 1)
  }

  // 鼻：只有一个很小的斜切面
  put(headGroup, new THREE.SphereGeometry(0.010, 8, 6), M.skin, 0, -0.030, 0.152).scale.set(1, 1.1, 0.7)
  // 嘴：小小的微笑弧
  const mouth = put(headGroup, new THREE.TorusGeometry(0.017, 0.0045, 5, 10, Math.PI * 0.85), M.lip, 0, -0.078, 0.146)
  mouth.rotation.set(-0.22, 0, Math.PI * 1.075)
  // 下唇一点点高光
  put(headGroup, new THREE.SphereGeometry(0.008, 6, 5),
    new THREE.MeshBasicMaterial({ color: '#ffb0b8', transparent: true, opacity: 0.5, depthWrite: false }),
    0, -0.088, 0.150).scale.set(1.5, 0.5, 0.3)

  /* ---------------- 头发（冰蓝渐变 + 高双马尾大卷） ---------------- */
  const hairGroup = new THREE.Group()
  headGroup.add(hairGroup)

  // 头顶发罩（银白偏蓝）
  const cap = put(hairGroup, new THREE.SphereGeometry(0.176, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.58), M.hair, 0, 0.002, 0)
  cap.scale.set(1.02, 1.12, 1.00)
  // 后脑一坨（让侧后更饱满）
  const backHair = put(hairGroup, new THREE.SphereGeometry(0.172, 18, 14), M.hairBlue, 0, -0.030, -0.042)
  backHair.scale.set(1.0, 1.02, 0.88)
  // 后颈的碎发（冰蓝）
  for (let i = 0; i < 5; i++) {
    const a = -0.55 + (i / 4) * 1.1
    const strand = put(hairGroup, new THREE.ConeGeometry(0.030, 0.10 + (i % 2) * 0.03, 5), M.hairDeep,
      Math.sin(a) * 0.115, -0.145, -0.135 + Math.cos(a) * 0.02)
    strand.rotation.x = Math.PI * 0.92
    strand.rotation.z = -a * 0.4
    strand.scale.set(1, 1, 0.6)
  }
  // 两侧鬓发（长且向内扣）
  for (const s of [1, -1]) {
    const sideLock = put(hairGroup, new THREE.ConeGeometry(0.044, 0.28, 7), M.hairBlue, s * 0.152, -0.115, 0.020)
    sideLock.rotation.z = s * 0.12
    sideLock.rotation.x = 0.06
    sideLock.scale.set(1, 1, 0.85)
    // 侧发的高光条（近白）
    const hi = put(hairGroup, new THREE.ConeGeometry(0.015, 0.20, 5), M.hairHi, s * 0.166, -0.09, 0.050)
    hi.rotation.z = s * 0.12
    hi.rotation.x = 0.06
    hi.scale.set(1, 1, 0.6)
    // 鬓发末端的小卷
    const curl = put(hairGroup, new THREE.SphereGeometry(0.032, 10, 8), M.hairDeep, s * 0.196, -0.238, 0.024)
    curl.scale.set(0.85, 0.95, 0.8)
  }

  // 刘海：9 缕尖头短发，从发际线垂到眉上，长短交错
  const BANGS = 9
  for (let i = 0; i < BANGS; i++) {
    const a = (-0.62 + (i / (BANGS - 1)) * 1.24)
    const x = Math.sin(a) * 0.150
    const z = Math.cos(a) * 0.126 + 0.036
    const len = (i % 3 === 0 ? 0.135 : i % 3 === 1 ? 0.112 : 0.095)
    const strand = put(hairGroup, new THREE.ConeGeometry(0.036, len, 6),
      i % 2 ? M.hair : M.hairHi, x, 0.104 - len * 0.40, z)
    strand.rotation.x = Math.PI
    strand.rotation.z = -a * 0.55
    strand.rotation.y = -a * 0.4
    strand.scale.set(1, 1, 0.62)
  }
  // 中分的一缕压在上面
  const midStrand = put(hairGroup, new THREE.ConeGeometry(0.030, 0.125, 6), M.hairHi, 0.012, 0.075, 0.163)
  midStrand.rotation.x = Math.PI
  midStrand.rotation.z = 0.16
  midStrand.scale.set(1, 1, 0.6)

  // 双马尾：发根在头顶两侧，先向上蓬起，再垂到肩下，末端大卷
  for (const s of [1, -1]) {
    const rootX = s * 0.132
    const rootY = 0.198
    const rootZ = -0.108

    // 发根（把发束"扎"起来的一小坨）
    const root = put(hairGroup, new THREE.SphereGeometry(0.066, 12, 10), M.hair, rootX, rootY, rootZ)
    root.scale.set(1.0, 0.92, 0.95)

    // 发束：三股并排的锥形发管（有体积也有层次，不会是一根"香肠"）
    const N = 11
    for (let j = 0; j < 3; j++) {
      const ox = s * (j - 1) * 0.030
      const oz = (j - 1) * 0.022
      const pts = []
      for (let i = 0; i < N; i++) {
        const t = i / (N - 1)
        pts.push({
          p: new THREE.Vector3(
            rootX + s * (0.062 * Math.sin(t * 2.1) + 0.034 * t) + ox * (1 - 0.35 * t),
            rootY + 0.026 * Math.sin(t * 2.3) - 0.52 * t * t + (j - 1) * 0.010,
            rootZ - 0.054 * t - 0.040 * Math.sin(t * 3.0) + oz),
          r: (0.046 - 0.012 * Math.abs(j - 1)) * (1 - 0.52 * t) + 0.010,
        })
      }
      for (let i = 0; i < N - 1; i++) {
        const a0 = pts[i].p
        const a1 = pts[i + 1].p
        const dir = a1.clone().sub(a0)
        const len = dir.length()
        const mat = i < 3 ? M.hair : i < 7 ? M.hairBlue : M.hairDeep
        const seg = new THREE.Mesh(new THREE.CylinderGeometry(pts[i + 1].r, pts[i].r, len * 1.18, 9), mat)
        seg.position.copy(a0).addScaledVector(dir, 0.5)
        seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize())
        hairGroup.add(seg)
      }
      // 每股的末端圆头
      const last = pts[N - 1].p
      put(hairGroup, new THREE.SphereGeometry(pts[N - 1].r * 1.05, 10, 8), M.hairDeep, last.x, last.y, last.z)
    }
    // 扎发处圆润一点
    put(hairGroup, new THREE.SphereGeometry(0.072, 12, 10), M.hair, rootX, rootY, rootZ)
    // 发尾：一个大卷（三个球 + 锥尖）
    const tipX = rootX + s * 0.108
    const tipY = rootY - 0.455
    const tipZ = rootZ - 0.120
    const c1 = put(hairGroup, new THREE.SphereGeometry(0.060, 10, 8), M.hairDeep, tipX, tipY, tipZ)
    c1.scale.set(1.05, 0.95, 1.0)
    const c2 = put(hairGroup, new THREE.SphereGeometry(0.046, 10, 8), M.hairDeep, tipX - s * 0.022, tipY - 0.068, tipZ + 0.034)
    c2.scale.set(1.0, 0.95, 1.0)
    const tip = put(hairGroup, new THREE.ConeGeometry(0.038, 0.120, 6), M.hairDeep, tipX - s * 0.012, tipY - 0.140, tipZ + 0.058)
    tip.rotation.x = Math.PI * 0.86
    tip.rotation.z = s * 0.22
    tip.scale.set(1, 1, 0.8)

    // 深蓝蝴蝶结发饰（打在发根下方）
    const knot = put(hairGroup, new THREE.SphereGeometry(0.026, 10, 8), M.ribbon, rootX + s * 0.012, rootY - 0.034, rootZ + 0.032)
    knot.scale.set(1.2, 0.85, 0.75)
    for (const d of [1, -1]) {
      const wing = put(hairGroup, new THREE.ConeGeometry(0.034, 0.070, 6), M.ribbon,
        rootX + s * 0.012 + d * 0.042, rootY - 0.028, rootZ + 0.030)
      wing.rotation.z = d * -Math.PI / 2
      wing.rotation.y = d * -0.42
      wing.scale.set(1, 1, 0.55)
      // 蝴蝶结上的白点
      put(hairGroup, new THREE.SphereGeometry(0.008, 6, 5), M.clothWhite,
        rootX + s * 0.012 + d * 0.058, rootY - 0.028, rootZ + 0.052)
    }
    // 小发夹（白色）
    const clip = put(hairGroup, new THREE.BoxGeometry(0.026, 0.011, 0.008), M.clothWhite,
      rootX + s * 0.030, rootY + 0.052, rootZ + 0.052)
    clip.rotation.z = s * 0.5
  }
  // 呆毛
  const ahoge = put(hairGroup, new THREE.ConeGeometry(0.012, 0.095, 5), M.hairHi, 0.014, 0.208, 0.030)
  ahoge.rotation.z = -0.55
  ahoge.rotation.x = -0.35

  /* ---------------- 手臂（白纱荷叶袖 + 白手套） ---------------- */
  const armPivots = []
  for (const s of [1, -1]) {
    const pivot = new THREE.Group()
    pivot.position.set(s * 0.152, 0.335, 0)
    g.add(pivot)
    armPivots.push(pivot)

    // 荷叶袖：半透明白纱 + 白色蕾丝圈
    const sleeve = put(pivot, new THREE.SphereGeometry(0.064, 12, 10), M.veil, 0, -0.026, 0)
    sleeve.scale.set(1.05, 0.95, 1.05)
    put(pivot, new THREE.CylinderGeometry(0.066, 0.060, 0.024, 12, 1, true), M.lace, 0, -0.058, 0)
    put(pivot, new THREE.CylinderGeometry(0.058, 0.055, 0.014, 12, 1, true), M.clothWhite, 0, -0.076, 0)

    // 上臂 + 前臂（肘部略细）
    put(pivot, new THREE.CylinderGeometry(0.040, 0.034, 0.14, 10), M.skin, s * 0.004, -0.165, 0)
    put(pivot, new THREE.CylinderGeometry(0.033, 0.028, 0.13, 10), M.skin, s * 0.006, -0.295, 0)

    // 白色露指手套：腕口一圈荷叶边 + 手背
    put(pivot, new THREE.CylinderGeometry(0.032, 0.030, 0.045, 10), M.clothWhite, s * 0.006, -0.352, 0.002)
    put(pivot, new THREE.CylinderGeometry(0.035, 0.033, 0.010, 10), M.lace, s * 0.006, -0.330, 0.002)
    const hand = put(pivot, new THREE.SphereGeometry(0.036, 10, 8), M.clothWhite, s * 0.006, -0.382, 0.004)
    hand.scale.set(0.85, 1.05, 0.62)
    // 露出的指尖（肤色）
    put(pivot, new THREE.SphereGeometry(0.018, 8, 6), M.skin, s * 0.006, -0.404, 0.012).scale.set(0.9, 1.0, 0.6)
  }

  /* ---------------- 数据接口 ---------------- */
  g.userData.headGroup = headGroup
  g.userData.hairGroup = hairGroup
  g.userData.legPivots = legPivots
  g.userData.materials = M

  return { group: g, armPivots, legPivots, headGroup }
}
