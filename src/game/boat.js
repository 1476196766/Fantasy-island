/**
 * ============================================================
 *  小鱼船 + 玩家角色
 *  - 木质手划小艇（按参考图重做）：瓜形细长船身、尖船头、方船尾，
 *    船壳薄、船底收窄（浅吃水），舱内纵向底板条 + 横向肋骨 + 两块
 *    横座板，两根木桨斜搭在舷上
 *  - 玩家：Q 版渔民，站在船内甲板上
 *  船头朝向 +z，组原点位于吃水线（engine 用它做浮沉基准）
 * ============================================================
 */
import * as THREE from 'three'
import { createAnimeGirl } from './character.js'
import { loadHero } from './heroModel.js'
import { lerp } from './utils.js'

/* ------------------------------------------------------------
 *  程序化木纹贴图（板缝 + 木纹 + 节疤）
 * ---------------------------------------------------------- */
function makeWoodTexture(size = 512, base = '#b9844f') {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d')

  ctx.fillStyle = base
  ctx.fillRect(0, 0, size, size)

  // 底色大块色差（木板自然深浅）
  for (let i = 0; i < 14; i++) {
    const g = ctx.createLinearGradient(0, Math.random() * size, size, Math.random() * size)
    g.addColorStop(0, `rgba(255,230,185,${0.05 + Math.random() * 0.08})`)
    g.addColorStop(1, `rgba(96,60,30,${0.05 + Math.random() * 0.08})`)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, size, size)
  }

  // 纵向木纹
  for (let i = 0; i < 210; i++) {
    const x = Math.random() * size
    const dark = Math.random() < 0.5
    ctx.strokeStyle = dark
      ? `rgba(88,55,26,${0.05 + Math.random() * 0.14})`
      : `rgba(242,214,168,${0.04 + Math.random() * 0.12})`
    ctx.lineWidth = 0.8 + Math.random() * 2.6
    ctx.beginPath()
    let cx = x
    for (let y = 0; y <= size; y += 8) {
      cx += Math.sin(y * 0.013 + i * 1.7) * 0.9 + Math.sin(y * 0.041 + i) * 0.35
      if (y === 0) ctx.moveTo(cx, y)
      else ctx.lineTo(cx, y)
    }
    ctx.stroke()
  }

  // 节疤
  for (let i = 0; i < 6; i++) {
    const x = Math.random() * size
    const y = Math.random() * size
    const r = 4 + Math.random() * 9
    for (let k = 3; k >= 1; k--) {
      ctx.strokeStyle = `rgba(82,50,24,${0.1 + k * 0.05})`
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.ellipse(x, y, r * k * 0.75, r * k, 0.3, 0, Math.PI * 2)
      ctx.stroke()
    }
  }

  // 横向板缝（船壳一层层木板）
  for (let i = 0; i < 6; i++) {
    const y = (i / 6) * size + Math.random() * 6
    ctx.strokeStyle = 'rgba(70,42,20,0.30)'
    ctx.lineWidth = 2.2
    ctx.beginPath()
    for (let x = 0; x <= size; x += 12) {
      const yy = y + Math.sin(x * 0.02 + i) * 1.6
      if (x === 0) ctx.moveTo(x, yy)
      else ctx.lineTo(x, yy)
    }
    ctx.stroke()
    ctx.strokeStyle = 'rgba(255,236,196,0.16)'
    ctx.lineWidth = 1.2
    ctx.beginPath()
    for (let x = 0; x <= size; x += 12) {
      const yy = y + 2.4 + Math.sin(x * 0.02 + i) * 1.6
      if (x === 0) ctx.moveTo(x, yy)
      else ctx.lineTo(x, yy)
    }
    ctx.stroke()
  }

  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.repeat.set(1.5, 1.0)
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}

/** 柔边椭圆阴影贴图（用于船底水影，压住“悬浮感”） */
function makeSoftShadowTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62)
  g.addColorStop(0, 'rgba(255,255,255,0.95)')
  g.addColorStop(0.5, 'rgba(255,255,255,0.35)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(64, 64, 62, 0, Math.PI * 2)
  ctx.fill()
  const t = new THREE.CanvasTexture(c)
  t.needsUpdate = true
  return t
}

/* ------------------------------------------------------------
 *  船体轮廓：饱满瓜形——船头圆钝（不是尖针）、中部最宽、方船尾
 *  注意：halfWidthAt 的入参是「造型坐标」（船头 = -L/2），
 *        而部件摆放用的是世界坐标（船头 = +L/2），两者差一个符号，
 *        统一用 hullHalf(worldZ) 换算，避免部件装到另一头去。
 * ---------------------------------------------------------- */
const BOAT_LEN = 5.2
const BOAT_HALF_W = 0.70
const BOW_Z = BOAT_LEN / 2         // 世界坐标：船头 +z
const STERN_Z = -BOAT_LEN / 2      // 世界坐标：船尾 -z

// 水面剪裁（ocean 传给水体着色器）要用同一套尺寸，否则浪会漏进船舱
export { BOAT_LEN, BOAT_HALF_W }

// 吃水线 y=0：船底 -0.17（船壳薄、吃水浅），舷沿 +0.46
// 舱底 0.12 → 舱内净深 0.34m，正好到人物膝盖（膝盖离脚底约 0.31m）
const HULL_BOTTOM = -0.17
const HULL_TOP = 0.46
const WALL_H = HULL_TOP - HULL_BOTTOM
const FLOOR_TOP = 0.12
// 船底比舷口窄多少：0.18 = 侧面轻微内倾，舱内空间更方、更宽敞
const HULL_TAPER = 0.14

function halfWidthAt(zs, inset = 0) {
  const t = (zs + BOAT_LEN / 2) / BOAT_LEN
  // 船头收成细长尖梢（参考图前 1/4 几乎是一条线）
  const bow = Math.pow(Math.sin(Math.min(1, t * 2.15) * Math.PI * 0.5), 1.18)
  // 船尾收到约 68% 就不再收，留一块平直的尾板（方尾）
  const stern = 1 - 0.32 * Math.pow(Math.max(0, (t - 0.60) / 0.40), 1.55)
  const w = BOAT_HALF_W * bow * stern
  return Math.max(0.008 + inset, w - inset)
}

/** 世界坐标 z 处的船体半宽（z 为 + 是船头） */
function hullHalf(wz, inset = 0) {
  return halfWidthAt(-wz, inset)
}

/** 船壳在某个高度（0=船底, WALL_H=舷沿）处的横向缩放 */
function wallScaleAt(y) {
  const k = Math.min(1, Math.max(0, y / WALL_H))
  return 1 - HULL_TAPER * Math.pow(1 - k, 0.85)
}

/** 舷沿上翘量（月牙舷弧）：中间最低，两端一路翘起，船头最高 */
function sheerAt(wz) {
  const k = Math.min(1, Math.abs(wz) / (BOAT_LEN / 2))
  const base = Math.pow(k, 1.85)
  return wz > 0 ? 0.148 * base : 0.105 * base
}

/** 船底上翘量（rocker）：中段最深、两端抬到水面附近，侧面是月牙形 */
function rockAt(wz) {
  const k = Math.min(1, Math.abs(wz) / (BOAT_LEN / 2))
  return 0.14 * Math.pow(k, 1.8)
}

function buildOutline(inset, zMin, zMax, seg = 34) {
  const pts = []
  for (let i = 0; i <= seg; i++) {
    const z = zMin + ((zMax - zMin) * i) / seg
    pts.push(new THREE.Vector2(halfWidthAt(z, inset), z))
  }
  for (let i = seg; i >= 0; i--) {
    const z = zMin + ((zMax - zMin) * i) / seg
    pts.push(new THREE.Vector2(-halfWidthAt(z, inset), z))
  }
  return pts
}

function shapeFrom(points) {
  const s = new THREE.Shape()
  s.moveTo(points[0].x, points[0].y)
  for (let i = 1; i < points.length; i++) s.lineTo(points[i].x, points[i].y)
  s.closePath()
  return s
}

function pathFrom(points) {
  const p = new THREE.Path()
  p.moveTo(points[0].x, points[0].y)
  for (let i = 1; i < points.length; i++) p.lineTo(points[i].x, points[i].y)
  p.closePath()
  return p
}

/**
 * 创建小鱼船 + 船上玩家
 */
export function createBoat() {
  const group = new THREE.Group()

  const woodTex = makeWoodTexture(512, '#785232')
  const woodDarkTex = makeWoodTexture(512, '#523826')

  const hullMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    bumpMap: woodTex, bumpScale: 0.012,
    color: '#f4d3ac',
    roughness: 0.51,
    metalness: 0.02,
    side: THREE.DoubleSide,
  })
  const hullInnerMat = new THREE.MeshStandardMaterial({
    map: woodDarkTex,
    color: '#a48e74',
    roughness: 0.85,
    metalness: 0,
    side: THREE.DoubleSide,
  })
  const trimMat = new THREE.MeshStandardMaterial({ color: '#3d2413', roughness: 0.62 })
  const plankMat = new THREE.MeshStandardMaterial({
    map: woodTex, color: '#b39577', roughness: 0.78,
  })
  const ribMat = new THREE.MeshStandardMaterial({
    map: woodTex, color: '#96806a', roughness: 0.8,
  })

  const Z_BOW = -BOAT_LEN / 2      // 造型坐标里的船头（= 世界 -z 端）
  const Z_STERN = BOAT_LEN / 2

  // ---------- 船壳（开口：外轮廓挖去内轮廓 → 薄薄的侧壁） ----------
  const outerShape = shapeFrom(buildOutline(0, Z_BOW, Z_STERN, 40))
  outerShape.holes.push(pathFrom(buildOutline(0.034, Z_BOW + 0.26, Z_STERN - 0.02, 38)))

  const wallGeo = new THREE.ExtrudeGeometry(outerShape, {
    depth: WALL_H,
    bevelEnabled: false,
    curveSegments: 3,
  })
  wallGeo.rotateX(-Math.PI / 2)
  // 舷口外张 + 船底上翘 + 舷沿抬高：侧面是一条两头翘的弧线，不是直板木箱
  {
    const pos = wallGeo.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i)
      const wz = pos.getZ(i)
      const t = Math.min(1, Math.max(0, y / WALL_H))
      pos.setX(i, pos.getX(i) * wallScaleAt(y))
      pos.setY(i, y + rockAt(wz) * Math.pow(1 - t, 1.5) + sheerAt(wz) * Math.pow(t, 1.6))
    }
    pos.needsUpdate = true
    wallGeo.computeVertexNormals()
  }
  const walls = new THREE.Mesh(wallGeo, hullMat)
  walls.position.y = HULL_BOTTOM
  walls.castShadow = true
  walls.receiveShadow = true
  group.add(walls)

  // ---------- 舱底以下的实体（船底上翘后从下方看不会透空） ----------
  {
    const bilgeH = FLOOR_TOP - HULL_BOTTOM + 0.01
    const bilgeGeo = new THREE.ExtrudeGeometry(
      shapeFrom(buildOutline(0.09, Z_BOW + 0.32, Z_STERN - 0.08, 34)),
      { depth: bilgeH, bevelEnabled: false, curveSegments: 3 }
    )
    bilgeGeo.rotateX(-Math.PI / 2)
    const bp = bilgeGeo.attributes.position
    for (let i = 0; i < bp.count; i++) {
      const y = bp.getY(i)
      const t = Math.min(1, Math.max(0, y / bilgeH))
      bp.setX(i, bp.getX(i) * wallScaleAt(y + 0.002))
      bp.setY(i, y + rockAt(bp.getZ(i)) * Math.pow(1 - t, 1.5) * 0.94)
    }
    bp.needsUpdate = true
    bilgeGeo.computeVertexNormals()
    const bilge = new THREE.Mesh(bilgeGeo, hullInnerMat)
    bilge.position.y = HULL_BOTTOM
    bilge.receiveShadow = true
    group.add(bilge)
  }

  // ---------- 船底板 ----------
  const floorGeo = new THREE.ExtrudeGeometry(
    shapeFrom(buildOutline(0.06, Z_BOW + 0.28, Z_STERN - 0.04, 34)),
    { depth: 0.045, bevelEnabled: false, curveSegments: 3 }
  )
  floorGeo.rotateX(-Math.PI / 2)
  const floor = new THREE.Mesh(floorGeo, hullInnerMat)
  floor.position.y = FLOOR_TOP - 0.045
  floor.scale.x = wallScaleAt(FLOOR_TOP) * 0.99
  floor.receiveShadow = true
  group.add(floor)

  // ---------- 舱底纵向板条（参考图里的地板拼板） ----------
  for (let [x, z0, z1, h] of [
    [0, STERN_Z + 0.5, BOW_Z - 0.55, 0.022],
    [-0.15, STERN_Z + 0.6, BOW_Z - 0.62, 0.016],
    [0.15, STERN_Z + 0.6, BOW_Z - 0.62, 0.016],
    [-0.29, STERN_Z + 0.85, BOW_Z - 0.8, 0.014],
    [0.29, STERN_Z + 0.85, BOW_Z - 0.8, 0.014],
  ]) {
    // 两端是尖梢：把板条截到船体半宽还够的地方，避免穿出船壳
    const need = Math.abs(x) + 0.075
    while (z1 - z0 > 0.3 && hullHalf(z1, 0.05) < need) z1 -= 0.04
    while (z1 - z0 > 0.3 && hullHalf(z0, 0.05) < need) z0 += 0.04
    const len = z1 - z0
    if (len < 0.3) continue
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.105, h, len), plankMat)
    strip.position.set(x * wallScaleAt(FLOOR_TOP), FLOOR_TOP + h * 0.4, (z0 + z1) / 2)
    strip.receiveShadow = true
    group.add(strip)
  }

  // ---------- 横向肋骨（舱底每隔一段一根） ----------
  for (const z of [-1.62, -0.66, 0.32, 1.26, 2.02]) {
    const w = hullHalf(z, 0.05) * 2 * wallScaleAt(FLOOR_TOP + 0.02) * 0.97
    if (w < 0.11) continue
    const rib = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, 0.055), ribMat)
    rib.position.set(0, FLOOR_TOP + 0.02, z)
    rib.receiveShadow = true
    group.add(rib)
  }

  // ---------- 船舷木沿（严格贴住船壳上沿，船头是圆头） ----------
  const rimPts = []
  const N = 46
  for (let i = 0; i <= N; i++) {
    const z = STERN_Z + ((BOW_Z - STERN_Z) * i) / N
    rimPts.push(new THREE.Vector3(hullHalf(z, -0.016), HULL_TOP + sheerAt(z), z))
  }
  for (let i = N; i >= 0; i--) {
    const z = STERN_Z + ((BOW_Z - STERN_Z) * i) / N
    rimPts.push(new THREE.Vector3(-hullHalf(z, -0.016), HULL_TOP + sheerAt(z), z))
  }
  const rimCurve = new THREE.CatmullRomCurve3(rimPts, true, 'catmullrom', 0.5)
  const rim = new THREE.Mesh(new THREE.TubeGeometry(rimCurve, 130, 0.038, 7, true), trimMat)
  group.add(rim)

  // 漆面腰线、黄铜压边和两排铆钉共用舷缘轮廓。
  const brass = new THREE.MeshStandardMaterial({ color: 0xffbf62, roughness: 0.34, metalness: 0.46 })
  const enamel = new THREE.MeshStandardMaterial({ color: 0x12636b, roughness: 0.30 })
  const railWidth = (z, offset) => hullHalf(z) * wallScaleAt(WALL_H - offset) + 0.009
  for (const [offset, radius, material] of [[0.079, 0.048, enamel], [0.133, 0.012, brass]]) {
    const path = rimPts.map(p => new THREE.Vector3(Math.sign(p.x) * railWidth(p.z, offset), p.y - offset, p.z))
    group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path, true), 144, radius, 8, true), material))
  }
  const studs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.023, 8, 6), brass, 20)
  for (let i = 0; i < 20; i++) {
    const z = (i % 10 - 4.5) * 0.46
    studs.setMatrixAt(i, new THREE.Matrix4().makeTranslation((i < 10 ? -1 : 1) * (railWidth(z, 0.079) + 0.044), HULL_TOP + sheerAt(z) - 0.079, z))
  }
  group.add(studs)

  // ---------- 横座板（贴着舷沿的两块整宽薄板，参考图无腿） ----------
  for (const z of [-0.52, 0.86]) {
    const w = hullHalf(z, 0.045) * 2 * wallScaleAt(HULL_TOP - 0.09) * 1.0
    const seat = new THREE.Mesh(new THREE.BoxGeometry(w, 0.045, 0.3), plankMat)
    seat.position.set(0, HULL_TOP - 0.09, z)
    seat.castShadow = true
    group.add(seat)
  }

  // ---------- 方尾板（参考图：船尾一块平直、略后倾的尾板） ----------
  {
    const y0 = HULL_BOTTOM + rockAt(STERN_Z)
    const y1 = HULL_TOP + sheerAt(STERN_Z)
    const topW = hullHalf(STERN_Z, 0)
    const botW = topW * wallScaleAt(0.001)
    const h = y1 - y0
    const shape = new THREE.Shape()
    shape.moveTo(-botW, 0)
    shape.lineTo(botW, 0)
    shape.lineTo(topW, h)
    shape.lineTo(-topW, h)
    shape.closePath()
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.035, bevelEnabled: false })
    const transom = new THREE.Mesh(geo, hullMat)
    transom.position.set(0, y0, STERN_Z)
    transom.castShadow = true
    group.add(transom)
  }

  // ---------- 船头 / 船尾小甲板（参考图两端的三角甲板） ----------
  function addDeck(wz0, wz1, y) {
    const shape = new THREE.Shape()
    // shape 的 y 轴与世界的 z 轴反号（挤出后 rotateX 会翻转）
    shape.moveTo(hullHalf(wz0), -wz0)
    for (let i = 0; i <= 12; i++) {
      const wz = wz0 + ((wz1 - wz0) * i) / 12
      shape.lineTo(hullHalf(wz), -wz)
    }
    for (let i = 12; i >= 0; i--) {
      const wz = wz0 + ((wz1 - wz0) * i) / 12
      shape.lineTo(-hullHalf(wz), -wz)
    }
    shape.closePath()
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.04, bevelEnabled: false, curveSegments: 2,
    })
    geo.rotateX(-Math.PI / 2)
    const deck = new THREE.Mesh(geo, plankMat)
    deck.position.y = y
    deck.scale.x = wallScaleAt(y) * 0.985
    deck.receiveShadow = true
    group.add(deck)
  }
  addDeck(BOW_Z - 0.02, BOW_Z - 0.88, HULL_TOP - 0.12 + sheerAt(BOW_Z - 0.45) * 0.8)
  addDeck(STERN_Z + 0.02, STERN_Z + 0.62, HULL_TOP - 0.12 + sheerAt(STERN_Z + 0.3) * 0.8)

  // ---------- 船桨（参考图姿势：桨杆斜搭在舷上，桨叶探到船外、桨柄在舱内） ----------
  const oarMat = new THREE.MeshStandardMaterial({ map: woodTex, color: '#ac9070', roughness: 0.72 })
  for (const side of [-1, 1]) {
    const oar = new THREE.Group()
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 2.0, 7), oarMat)
    pole.rotation.x = Math.PI / 2            // 桨杆顺着 group 的 z 轴
    oar.add(pole)
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.016, 0.5), oarMat)
    blade.position.z = -0.86
    oar.add(blade)
    // 桨支在舷边，整根桨朝「斜后外」伸出去，桨叶悬在水面上
    oar.position.set(side * 0.56, HULL_TOP - 0.05, side > 0 ? 0.52 : -0.42)
    oar.rotation.set(0.1, -side * 0.95, 0)
    group.add(oar)
  }

  // ---------- 船头缆绳圈（世界坐标船头端） ----------
  const rope = new THREE.Mesh(
    new THREE.TorusGeometry(0.11, 0.024, 6, 18),
    new THREE.MeshStandardMaterial({ color: '#8f8068', roughness: 0.95 })
  )
  rope.rotation.x = Math.PI / 2
  rope.position.set(0.2, HULL_TOP - 0.06, BOW_Z - 0.62)
  group.add(rope)

  // ---------- 船底水影 ----------
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map: makeSoftShadowTexture(),
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
      color: 0x05303c,
    })
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = -0.04
  shadow.scale.set(BOAT_LEN * 1.34, BOAT_HALF_W * 3.4, 1)
  shadow.renderOrder = 6
  group.add(shadow)

  // ============================================================
  //  玩家角色：外部 FBX 模型（载入前先用程序化少女占位）
  //  player 是容器，保持原有接口：位置 / 朝向 / 缩放都在它身上
  // ============================================================
  const { group: bodyGroup, armPivots } = createAnimeGirl()
  const player = new THREE.Group()
  player.add(bodyGroup)
  // 站在舱底板上：脚底 = 0.80 - 0.509×1.28 ≈ 0.148，略高于舱底（板条厚度）
  // 舷沿 0.46 - 脚底 0.148 ≈ 0.31，正好到膝盖高度
  player.scale.setScalar(1.28)
  player.position.set(0, 0.80, -0.05)
  group.add(player)

  // ---------- 载入外部人物模型（Mixamo 跑步） ----------
  const HERO_H = 1.30        // 与程序化角色同高（脚底 -0.509 → 头顶 0.79）
  const HERO_FOOT = -0.509   // 程序化角色的脚底（局部坐标）
  let hero = null
  let heroReady = false
  let heroSettled = false   // 角色模型已成功或已进入最终回退（用于让次要模型延后加载）
  let heroMoving = false
  let poseName = 'idle'     // 'idle' 站立/跑动 | 'sit' 坐 | 'lie' 平躺

  loadHero()
    .then((h) => {
      heroSettled = true
      if (!h?.root) return
      const k = HERO_H / Math.max(0.001, h.size.y)
      h.root.scale.setScalar(k)
      h.baseY = HERO_FOOT - h.box.min.y * k   // 脚底对齐程序化角色的脚底
      h.root.position.set(0, h.baseY, 0)
      h.root.rotation.set(0, 0, 0)
      player.add(h.root)
      bodyGroup.visible = false
      hero = h
      heroReady = true
      h.setBaseY?.(h.baseY)
      h.setIdle()
      // 载入前已经坐了/躺下的话，模型到位后补上对应姿势
      if (poseName !== 'idle') h.setPose?.(poseName)
      window.__heroInfo = {
        size: h.size.toArray().map((v) => +v.toFixed(3)),
        box: [h.box.min.toArray().map((v) => +v.toFixed(3)), h.box.max.toArray().map((v) => +v.toFixed(3))],
        k: +k.toFixed(4),
        runLift: +(h.runLift || 0).toFixed(2),
        loadMs: h.loadMs,
        baseY: +(h.baseY || 0).toFixed(3),
        clip: h.clip ? { name: h.clip.name, dur: +h.clip.duration.toFixed(3), tracks: h.clip.tracks.length } : null,
      }
      window.__hero = h
    })
    .catch((e) => { heroSettled = true; console.warn('[hero] 载入失败，继续使用程序化角色', e) })

  /** 岛上/室内移动时播放跑步动画；回到船上 / 站住时回到站立姿势（不播放动画） */
  function setRun(on, rate = 1) {
    if (!heroReady || !hero) return
    if (poseName !== 'idle') {
      if (!on) return          // 坐/躺时保持姿势
      setPose('idle')
    }
    if (on === heroMoving) {
      if (on && hero.action) hero.action.timeScale = rate
      return
    }
    heroMoving = !!on
    hero.setRun(!!on, rate, hero.baseY || 0)
  }

  /** 切换家具互动姿势：'idle' 站立 | 'sit' 坐 | 'lie' 平躺 */
  function setPose(name = 'idle') {
    const next = name === 'sit' || name === 'lie' ? name : 'idle'
    if (poseName === next) return
    poseName = next
    if (!heroReady || !hero) return
    heroMoving = false
    if (next === 'idle') hero.setIdle?.()
    else hero.setPose?.(next)
  }

  /** 把角色从室内/别处放回船上默认位置（联机好友头像离开室内时调用） */
  function resetPlayer() {
    if (player.parent && player.parent !== group) player.parent.remove(player)
    if (player.parent !== group) group.add(player)
    player.position.set(0, 0.80, -0.05)
    player.rotation.set(0, 0, 0)
    player.quaternion.set(0, 0, 0, 1)
    player.scale.setScalar(1.28)
    player.visible = true
    setPose('idle')
    if (heroReady && hero) hero.setIdle?.()
  }


  // Grab3D Rowboat, CC0. Preserve the player and the gameplay transform.
  const fallbackHull = group.children.filter(child => child !== player && child !== shadow)
  let oars = []
  function setShipModel(model) {
    const hull = model.getObjectByName('rowboat_body')
    if (!hull?.material?.map || !hull.material.normalMap || oars.length) throw new Error('木船模型或贴图不完整')
    const pair = ['port', 'starboard'].map(side => model.getObjectByName(`rowboat_oar_${side}`))
    if (!pair.every(Boolean)) throw new Error('缺少船桨')
    const cinematic = cinematicOn
    if (cinematic) setCinematic(false)
    // 3.683 m hull, +Z bow. Centre thwart at y=.428, player feet at y=.1485.
    model.scale.set(1.16, 1.06, BOAT_LEN / 3.6826054)
    model.position.y = -0.305
    model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true } })
    for (const child of fallbackHull) group.remove(child)
    group.add(model)
    oars = pair
    if (cinematic) setCinematic(true)
  }

  // ---------- 动画 ----------
  let armSwing = 0
  let armSwingVel = 0
  let catchPhase = 0
  let catchTimer = 0
  let bodyLean = 0

  function setArmSwing(k) {
    armSwing = k
  }

  function startCatchAction() {
    catchPhase = 1
    catchTimer = 0
  }

  function update(t, dt) {
    if (hero) hero.mixer.update(dt)
    if (catchPhase === 1) {
      catchTimer += dt
      const k = Math.min(1, catchTimer / 0.28)
      const e = k * k * (3 - 2 * k)
      bodyLean = 0.5 * e
      if (k >= 1) { catchPhase = 2; catchTimer = 0 }
    } else if (catchPhase === 2) {
      catchTimer += dt
      bodyLean = 0.5
      armPivots[0].rotation.x = lerp(armPivots[0].rotation.x, -1.6, 0.3)
      armPivots[1].rotation.x = lerp(armPivots[1].rotation.x, -0.2, 0.15)
      if (catchTimer >= 0.75) { catchPhase = 3; catchTimer = 0 }
    } else if (catchPhase === 3) {
      catchTimer += dt
      const k = Math.min(1, catchTimer / 0.6)
      bodyLean = 0.5 * (1 - k)
      armPivots[0].rotation.x = lerp(armPivots[0].rotation.x, -0.2, 0.14)
      if (k >= 1) { catchPhase = 0; bodyLean = 0 }
    }
    if (poseName === 'idle') player.rotation.x = bodyLean

    armSwing = lerp(armSwing, 0, 0.07)

    armSwingVel += (armSwing - armSwingVel) * 0.12
    for (let i = 0; i < armPivots.length; i++) {
      const s = i === 0 ? 1 : -1
      if (catchPhase !== 2) {
        armPivots[i].rotation.x = lerp(-0.2, 1.35, armSwingVel)
        armPivots[i].rotation.z = s * 0.12 + armSwingVel * 0.25
      }
    }
  }

  // ---------- 过场模式：船要在隧道里保持木色、不被白雾糊成剪影 ----------
  // 隧道里雾罩（renderOrder 20）盖在整屏，船是不透明物体，会先画再被雾罩刷白。
  // 这里把船切到透明队列并把 renderOrder 抬到 23（高于雾罩 20 / 隧道 21 / 雾团 22），
  // 再补一点暖色自发光，隧道里也能看出木船的颜色。
  const shadowMesh = shadow
  let cinematicOn = false
  const cinMats = new Map()
  const cinOrders = []
  const playerMeshes = new Set()
  player.traverse((o) => { if (o.isMesh) playerMeshes.add(o) })
  /** 人物（包括后载入的 FBX 子节点）在过场里不参与船的材质替换 */
  function isPlayerMesh(o) {
    if (playerMeshes.has(o)) return true
    let p = o
    while (p) {
      if (p === player) return true
      p = p.parent
    }
    return false
  }

  function setCinematic(on) {
    if (on === cinematicOn) return
    cinematicOn = on
    if (on) {
      cinMats.clear()
      cinOrders.length = 0
      group.traverse((o) => {
        if (!o.isMesh || o === shadowMesh || isPlayerMesh(o)) return
        cinOrders.push([o, o.renderOrder])
        o.renderOrder = 23
        const mats = Array.isArray(o.material) ? o.material : [o.material]
        for (const m of mats) {
          if (!m || cinMats.has(m)) continue
          cinMats.set(m, {
            transparent: m.transparent,
            emissive: m.emissive ? m.emissive.clone() : null,
            emissiveIntensity: m.emissiveIntensity,
          })
          m.transparent = true
          if (m.emissive) {
            m.emissive.setHex(0x3d2612)
            m.emissiveIntensity = 1.0
          }
          m.needsUpdate = true
        }
      })
      shadowMesh.visible = false
    } else {
      for (const [o, ro] of cinOrders) if (o) o.renderOrder = ro
      cinOrders.length = 0
      for (const [m, s] of cinMats) {
        m.transparent = s.transparent
        if (s.emissive) m.emissive.copy(s.emissive)
        if (s.emissiveIntensity != null) m.emissiveIntensity = s.emissiveIntensity
        m.needsUpdate = true
      }
      cinMats.clear()
      shadowMesh.visible = true
    }
  }

  return {
    group, player,
    setShipModel, update, setArmSwing, startCatchAction, setCinematic,
    setRun, setPose, resetPlayer, isHeroReady: () => heroReady, isHeroSettled: () => heroSettled,
    // 人鱼王国要克隆主角本体（同一张脸 / 同一身衣服），这里把载入结果交出去
    getHero: () => hero,
  }
}
