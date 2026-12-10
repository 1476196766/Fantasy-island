/**
 * ============================================================
 *  潜水员形态（diver.js）
 * ------------------------------------------------------------
 *  拿到潜水技能之后，玩家不再是「人鱼尾巴」，而是穿戴上真正的
 *  潜水装备：呼吸面罩 + 双瓶氧气 + 脚蹼。
 *
 *  做法与 mermaid.js 同源：主角的模型仍旧复用（脸、头发、衣服都是
 *  原模型的），只是不再改造下半身，而是在身体外面「加装备」。
 *  装备全部程序化生成，尺寸按世界身高换算，所以换任何模型都不会
 *  出现「氧气瓶比人还大」的问题。
 *
 *  动作不靠关键帧，靠几条正弦曲线以不同相位驱动骨骼：
 *    · 躯干前倾到接近水平（游泳姿态）
 *    · 双腿交替打水，脚蹼随踝部甩动
 *    · 手臂小幅划水，脊柱轻微扭动
 *    · 全身有呼吸般的上下浮沉，转弯时带一点侧倾
 *  所有幅度都压在 0.16 rad 以内 —— 即使某个骨骼的局部轴和预期不同，
 *  也只会变成"轻微摆动"，不会把人拧成麻花。
 * ============================================================
 */
import * as THREE from 'three'
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js'

const TAU = Math.PI * 2
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)

/* ------------------------------------------------------------
 *  材质：一套潜水装备的常见质感
 *  · glass  面罩镜片：低粗糙度 + 半透明，能透出脸
 *  · frame  金属件：镜框、阀门
 *  · rubber 橡胶件：头带、背带、裙边
 *  · tank   氧气瓶：亮黄，带一点自发光，水下不会发黑
 *  · fin    脚蹼：半透明青绿，边缘有一点发光
 * ---------------------------------------------------------- */
function makeMats() {
  return {
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x9fe4ff, roughness: 0.05, metalness: 0.0,
      transparent: true, opacity: 0.46, side: THREE.DoubleSide,
      envMapIntensity: 1.6, clearcoat: 1.0, clearcoatRoughness: 0.04,
      emissive: 0x1f5f80, emissiveIntensity: 0.35,
    }),
    frame: new THREE.MeshStandardMaterial({
      color: 0xdfe7ee, metalness: 0.88, roughness: 0.28, envMapIntensity: 1.1,
    }),
    rubber: new THREE.MeshStandardMaterial({
      color: 0x1b2731, roughness: 0.88, metalness: 0.04,
    }),
    tank: new THREE.MeshStandardMaterial({
      color: 0xffc23d, metalness: 0.62, roughness: 0.30,
      emissive: 0x4a2c00, emissiveIntensity: 0.35,
    }),
    tankTrim: new THREE.MeshStandardMaterial({
      color: 0x2b3a44, metalness: 0.82, roughness: 0.38,
    }),
    fin: new THREE.MeshPhysicalMaterial({
      color: 0x35e0c8, roughness: 0.16, metalness: 0.06,
      transparent: true, opacity: 0.88, side: THREE.DoubleSide,
      emissive: 0x0c6a60, emissiveIntensity: 0.45, envMapIntensity: 1.1,
    }),
    hose: new THREE.MeshStandardMaterial({
      color: 0x233039, roughness: 0.72, metalness: 0.05,
    }),
  }
}

/**
 * 潜水镜：两片独立镜片 + 金属镜框（经典双眼造型），
 * 下半部再接一个软橡胶罩，把鼻子和嘴一起盖住，嘴前装二级头。
 * 全部朝 +Z（模型正面）建模，调用方直接摆在脸上即可。
 * @param {object} mats
 * @param {number} u 角色世界身高（米），所有尺寸按它换算
 */
function buildMask(mats, u) {
  const g = new THREE.Group()
  const R = 0.027 * u          // 单片镜片半径
  const gap = 0.056 * u        // 两片镜片中心距：外框刚好相切

  // ---- 两片镜片 + 金属镜框 ----
  for (const sx of [-1, 1]) {
    const cx = sx * gap * 0.5
    // 镜片：球冠绕 X 转 90°，凸面朝前；再压扁成椭圆
    const lens = new THREE.Mesh(
      new THREE.SphereGeometry(R, 24, 16, 0, TAU, 0, 1.05),
      mats.glass
    )
    lens.rotation.x = Math.PI / 2
    lens.scale.set(1.0, 0.62, 0.92)
    lens.position.set(cx, 0.012 * u, 0.006 * u)
    g.add(lens)

    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(R * 0.99, 0.0055 * u, 8, 30),
      mats.frame
    )
    rim.scale.set(1.0, 0.92, 1)
    rim.position.set(cx, 0.012 * u, 0.014 * u)
    g.add(rim)
  }

  // ---- 鼻梁：两片之间的连接件 ----
  const bridge = new THREE.Mesh(
    new THREE.BoxGeometry(gap * 0.34, 0.012 * u, 0.010 * u),
    mats.frame
  )
  bridge.position.set(0, 0.010 * u, 0.016 * u)
  g.add(bridge)

  // ---- 鼻嘴罩：盖住鼻子和嘴的下半部软罩 ----
  const cup = new THREE.Mesh(
    new THREE.SphereGeometry(0.031 * u, 20, 14),
    mats.rubber
  )
  cup.scale.set(1.0, 0.96, 0.70)
  cup.position.set(0, -0.022 * u, 0.002 * u)
  g.add(cup)

  // 罩口软边：贴着人中与下巴，避免看着像个光溜溜的球
  const lip = new THREE.Mesh(
    new THREE.TorusGeometry(0.024 * u, 0.0045 * u, 6, 26),
    mats.rubber
  )
  lip.scale.set(1.0, 0.95, 1)
  lip.position.set(0, -0.022 * u, 0.020 * u)
  g.add(lip)

  // 二级头（呼吸调节器）：嘴前的小圆筒 + 金属按钮
  const reg = new THREE.Mesh(
    new THREE.CylinderGeometry(0.013 * u, 0.015 * u, 0.016 * u, 14),
    mats.hose
  )
  reg.rotation.x = Math.PI / 2
  reg.position.set(0, -0.026 * u, 0.034 * u)
  g.add(reg)
  const btn = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008 * u, 0.008 * u, 0.005 * u, 12),
    mats.frame
  )
  btn.rotation.x = Math.PI / 2
  btn.position.set(0, -0.026 * u, 0.043 * u)
  g.add(btn)

  // ---- 头带：绕到脑后 ----
  const strap = new THREE.Mesh(
    new THREE.TorusGeometry(0.050 * u, 0.006 * u, 6, 24),
    mats.rubber
  )
  strap.rotation.y = Math.PI / 2
  strap.scale.set(1, 0.94, 1)
  strap.position.set(0, 0.008 * u, -0.028 * u)
  g.add(strap)

  return g
}

/** 双瓶氧气：两只胶囊 + 箍 + 阀门手轮，竖着背在背后。
 *  瓶身长度按「后背」来定 —— 从肩胛到腰差不多是身高的 1/3，
 *  之前的 0.165 只有半截，看着像两个小罐子。 */
function buildTank(mats, u) {
  const g = new THREE.Group()
  const r = 0.034 * u
  const len = 0.262 * u
  for (const sx of [-1, 1]) {
    const x = sx * 0.045 * u
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 8, 18), mats.tank)
    body.position.set(x, 0, 0)
    g.add(body)

    for (const by of [-0.088, 0.088]) {
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(r * 1.04, 0.0045 * u, 6, 20),
        mats.tankTrim
      )
      band.rotation.x = Math.PI / 2
      band.position.set(x, by * u, 0)
      g.add(band)
    }

    const valve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.010 * u, 0.012 * u, 0.034 * u, 12),
      mats.frame
    )
    valve.position.set(x, (len * 0.5 + r + 0.012) * 1.0, 0)
    g.add(valve)

    const knob = new THREE.Mesh(
      new THREE.TorusGeometry(0.014 * u, 0.0035 * u, 6, 14),
      mats.tankTrim
    )
    knob.rotation.x = Math.PI / 2
    knob.position.set(x, (len * 0.5 + r + 0.030) * 1.0, 0)
    g.add(knob)
  }
  return g
}

/** 肩带：两条从肩前绕到腰后的软管，把瓶子固定在背上 */
function buildStraps(mats, u) {
  const g = new THREE.Group()
  for (const sx of [-1, 1]) {
    const x = sx * 0.062 * u
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x, 0.80 * u, -0.052 * u),
      new THREE.Vector3(x * 1.06, 0.76 * u, -0.030 * u),
      new THREE.Vector3(x * 1.10, 0.66 * u, 0.020 * u),
      new THREE.Vector3(x * 1.02, 0.56 * u, 0.062 * u),
    ])
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 26, 0.0095 * u, 8, false),
      mats.rubber
    )
    g.add(tube)
  }
  return g
}

/** 呼吸软管：从左侧瓶阀绕到嘴角 */
function buildHose(mats, u) {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.043 * u, 0.845 * u, 0.040 * u),
    new THREE.Vector3(-0.070 * u, 0.870 * u, -0.010 * u),
    new THREE.Vector3(-0.055 * u, 0.895 * u, -0.055 * u),
    new THREE.Vector3(-0.012 * u, 0.892 * u, -0.070 * u),
  ])
  return new THREE.Mesh(
    new THREE.TubeGeometry(curve, 30, 0.0085 * u, 8, false),
    mats.hose
  )
}

/**
 * 脚蹼：一片从踝部向前张开的扇形软胶。
 * 用参数网格生成（u=沿长度、v=横向），宽度按幂函数张开，
 * 边缘叠一条正弦做出"软胶边"的波浪，蹼面本身也有微弱弧度。
 */
function buildFinGeo(u) {
  const len = 0.215 * u
  const wRoot = 0.034 * u
  const wTip = 0.115 * u
  const segU = 16
  const segV = 10
  const pos = []
  const uv = []
  const idx = []

  for (let i = 0; i <= segU; i++) {
    const s = i / segU
    const w = wRoot + (wTip - wRoot) * Math.pow(s, 1.45)
    const wave = 1 + 0.075 * Math.sin(s * 8.0 + 0.6)
    for (let j = 0; j <= segV; j++) {
      const v = (j / segV) * 2 - 1
      const x = v * w * wave
      const y = 0.030 * u * Math.sin(s * Math.PI * 0.85) + 0.008 * u * s * Math.cos(v * Math.PI * 2)
      const z = s * len
      pos.push(x, y, z)
      uv.push((v + 1) * 0.5, s)
    }
  }
  for (let i = 0; i < segU; i++) {
    for (let j = 0; j < segV; j++) {
      const a = i * (segV + 1) + j
      const b = a + segV + 1
      idx.push(a, b, a + 1, b, b + 1, a + 1)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}

/**
 * 创建潜水员形态
 * @param {THREE.Object3D|null} heroRoot 已载入的主角模型（会被克隆）
 * @param {{height?:number}} opts height = 成品在世界里的身高（米）
 */
export function createDiver(heroRoot, opts = {}) {
  const worldH = opts.height || 1.35

  const root = new THREE.Group()     // 外层：位置 / 朝向
  const visual = new THREE.Group()   // 前倾层：绕髋部转，让身体趴下去
  const inner = new THREE.Group()    // 建模层：脚底在 y=0，单位是米
  root.add(visual)
  visual.add(inner)

  const mats = makeMats()

  /* ---------------- 1. 克隆主角并归一到 worldH ---------------- */
  let body = null
  let bodyH = worldH
  if (heroRoot) {
    try {
      body = skeletonClone(heroRoot)
      body.position.set(0, 0, 0)
      body.rotation.set(0, 0, 0)
      // 主角模型是朝 -Z 的，而装备都按「面朝 +Z」建模（脸在 +Z、背在 -Z）。
      // 把身体转 180° 对齐到装备坐标系，比逐个把装备的 z 取反可靠得多。
      body.rotation.y = Math.PI
      inner.add(body)
      inner.updateMatrixWorld(true)

      let box = new THREE.Box3().setFromObject(body, true)
      let h = box.max.y - box.min.y
      if (!(h > 0.01)) h = 1
      body.scale.multiplyScalar(worldH / h)

      // 缩放后再量一次，把脚底压到 y=0、身体居中到 x/z 原点
      inner.updateMatrixWorld(true)
      box = new THREE.Box3().setFromObject(body, true)
      body.position.y -= box.min.y
      body.position.x -= (box.min.x + box.max.x) * 0.5
      body.position.z -= (box.min.z + box.max.z) * 0.5
      bodyH = box.max.y - box.min.y
    } catch (e) {
      console.warn('[diver] 主角模型克隆失败，改用简化身体:', e)
      body = null
    }
  }
  if (!body) {
    // 兜底：一个胶囊当身体，至少装备有地方挂
    const fallback = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.11 * worldH / 1.35, 0.5 * worldH, 8, 16),
      mats.rubber
    )
    fallback.position.y = worldH * 0.5
    inner.add(fallback)
    bodyH = worldH
  }

  /* ---------------- 2. 找骨骼，记下基准角度 ---------------- */
  const NAMES = [
    'Spine', 'Spine1', 'Spine2', 'Neck', 'Head',
    'LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand',
    'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg',
    'LeftFoot', 'RightFoot',
  ]
  const bones = {}
  const base = {}
  const baseQuat = {}
  if (body) {
    for (const n of NAMES) {
      let b = null
      body.traverse((o) => { if (o.isBone && o.name === 'mixamorig' + n) b = o })
      if (!b) {
        // 有些导出会把前缀改掉，退一步按名字包含匹配
        body.traverse((o) => { if (!b && o.isBone && o.name.endsWith(n)) b = o })
      }
      bones[n] = b
      if (b) { base[n] = b.rotation.clone(); baseQuat[n] = b.quaternion.clone() }
    }
  }

  /* ---------------- 3. 装备（全部挂在 inner，米制坐标） ---------------- */
  const gear = new THREE.Group()
  inner.add(gear)

  const mask = buildMask(mats, worldH)
  // 身体经 180° 对齐后是「脸朝 -Z」，镜片也翻到 -Z 这一面
  mask.rotation.y = Math.PI
  gear.add(mask)

  const tank = buildTank(mats, worldH)
  // 氧气瓶在背后 = +Z 那一侧。放在 -Z 会跑到肚子下面去。
  // 中心抬到后背中段（肩胛 ~0.80H、腰 ~0.47H 的中点），瓶身才不会只贴住腰。
  tank.position.set(0, 0.635 * worldH, 0.062 * worldH)
  tank.rotation.x = 0.10
  gear.add(tank)

  gear.add(buildStraps(mats, worldH))
  const hose = buildHose(mats, worldH)
  gear.add(hose)

  /* 脚蹼 + 潜水靴。
     整个角色只有一个合并网格，鞋没法单独隐藏，所以把脚蹼的根部
     做成一个包住整只脚的套子：水下不需要那双鞋，脚蹼本身就是鞋。
     套子和蹼叶用同一种材质，看不出是"另外加的"。 */
  const buildBoot = (u) => {
    const g = new THREE.Group()
    // 直径要略大于鞋（约 7cm 宽），但不能做成球 —— 0.036 刚好套住不臃肿
    const r = 0.036 * u
    const len = 0.050 * u
    const boot = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 10, 16), mats.rubber)
    boot.rotation.x = Math.PI / 2       // 胶囊默认沿 Y，转到脚尖方向
    boot.position.z = r + len * 0.5
    g.add(boot)
    // 靴口的金属箍：让它看起来像正经的潜水靴，而不是一个气囊
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(r * 1.02, 0.007 * u, 6, 18), mats.frame)
    cuff.position.z = 0.008 * u
    g.add(cuff)
    return g
  }

  const finGeoShared = buildFinGeo(worldH)
  const footL = new THREE.Group()
  const footR = new THREE.Group()
  const finL = new THREE.Mesh(finGeoShared, mats.fin)
  const finR = new THREE.Mesh(finGeoShared, mats.fin)
  finL.position.z = 0.02 * worldH
  finR.position.z = 0.02 * worldH
  finL.frustumCulled = false
  finR.frustumCulled = false
  footL.add(buildBoot(worldH), finL)
  footR.add(buildBoot(worldH), finR)
  gear.add(footL, footR)

  // 先把面罩/脚蹼摆到大致位置，避免第一帧跳到脸上
  const tmp = new THREE.Vector3()
  const qTmp = new THREE.Quaternion()
  const qInner = new THREE.Quaternion()
  const offTmp = new THREE.Vector3()
  /**
   * 把装备摆到骨骼上。
   * alongBone=true 时，偏移量沿骨骼自身的「上/前」方向换算 ——
   * 身体前倾趴平之后，世界坐标里的 +Y 已经不再是"头顶"了，
   * 用固定世界偏移会把面罩塞到嘴甚至脖子上。脚蹼不需要这个，
   * 它只要跟着踝关节的位置走。
   */
  const placeAtBone = (obj, bone, dy, dz, alongBone = false) => {
    if (!bone) return false
    bone.getWorldPosition(tmp)
    inner.worldToLocal(tmp)
    if (alongBone) {
      inner.getWorldQuaternion(qInner).invert()
      bone.getWorldQuaternion(qTmp).premultiply(qInner)
      offTmp.set(0, dy, dz).applyQuaternion(qTmp)
      obj.position.copy(tmp).add(offTmp)
    } else {
      obj.position.set(tmp.x, tmp.y + dy, tmp.z + dz)
    }
    return true
  }
  /* 面罩：创建时按「站立姿态」量一次脸上的位置，之后就固定不动。
     头部摇摆只有 0.05 弧度，肉眼看不出差别；反过来每帧去跟骨骼，
     偏移方向会被骨骼局部轴带偏 —— 身体趴平之后，面罩就会跑到后脑勺去。 */
  const maskAnchor = new THREE.Vector3(0, 0.90 * worldH, -0.055 * worldH)
  if (bones.Head) {
    bones.Head.getWorldPosition(tmp)
    inner.worldToLocal(tmp)
    maskAnchor.set(tmp.x, tmp.y + 0.042 * worldH, tmp.z - 0.052 * worldH)
  }
  mask.position.copy(maskAnchor)

  placeAtBone(footL, bones.LeftFoot, -0.010 * worldH, 0.008 * worldH)
  placeAtBone(footR, bones.RightFoot, -0.010 * worldH, 0.008 * worldH)
  if (!bones.LeftFoot) footL.position.set(0.05 * worldH, 0.03 * worldH, 0)
  if (!bones.RightFoot) footR.position.set(-0.05 * worldH, 0.03 * worldH, 0)

  /* 脚蹼的朝向必须跟着脚走，而不是钉死在某个固定角度：
     身体前倾趴平之后，固定角度会让蹼片变成"竖着插在脚上"，
     跟身体垂直。这里把蹼的 +Z（长边）对齐到脚骨的 +Y（指向脚尖），
     于是无论脚怎么摆，蹼都顺着小腿的方向延伸。 */
  const qAlign = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0))
  const alignToBone = (obj, bone) => {
    if (!bone) return false
    inner.getWorldQuaternion(qInner).invert()
    bone.getWorldQuaternion(qTmp).premultiply(qInner)
    obj.quaternion.copy(qTmp).multiply(qAlign)
    return true
  }
  alignToBone(footL, bones.LeftFoot)
  alignToBone(footR, bones.RightFoot)

  /* ---------------- 3.5 手臂目标方向 ----------------
     混模型的 T-pose 是平举的，靠欧拉角硬拧很容易拧到身后去（之前就是）。
     这里改成「定方向」：记下静止时每根手臂骨骼在父空间里的指向，
     每帧把大臂/小臂转到角色正前方（模型局部 -Z），
     于是不管身体怎么前倾、怎么侧摆，手都保持在身前。 */
  const armTargets = {}
  if (body) {
    const pA = new THREE.Vector3()
    const pB = new THREE.Vector3()
    const qT = new THREE.Quaternion()
    const dirInParent = (bone, child) => {
      bone.parent.getWorldQuaternion(qT).invert()
      bone.getWorldPosition(pA)
      child.getWorldPosition(pB)
      return pB.clone().sub(pA).normalize().applyQuaternion(qT)
    }
    const sideOf = (bone) => {
      bone.getWorldPosition(pA)
      inner.worldToLocal(pA)
      return pA.x >= 0 ? 1 : -1
    }
    const pairs = [
      ['LeftArm', 'LeftForeArm'], ['RightArm', 'RightForeArm'],
      ['LeftForeArm', 'LeftHand'], ['RightForeArm', 'RightHand'],
    ]
    for (const [n, cn] of pairs) {
      const b = bones[n]
      let c = bones[cn]
      if (!c && b) c = b.children.find((o) => o.isBone) || null
      if (!b || !c || !baseQuat[n]) continue
      const armName = n.replace('ForeArm', 'Arm')
      const sideBone = bones[armName] || b
      armTargets[n] = { baseDir: dirInParent(b, c), side: sideOf(sideBone) }
    }
  }

  /* ---------------- 4. 动画状态 ---------------- */
  let leanCur = -0.30
  let bobT = 0

  // 髋部作为前倾支点，抬高后建模层下移，避免整体绕脚底转
  const hipY = 0.47 * worldH
  inner.position.y = -hipY
  visual.position.y = hipY

  return {
    root,
    visual,
    inner,
    body,
    bones,
    gear,
    mask,
    tank,
    fins: [footL, footR],
    mats,
    hasBody: !!body,
    bodyHeight: bodyH,
    worldHeight: worldH,

    /**
     * @param {number} dt
     * @param {number} t
     * @param {{moving?:boolean, speed?:number, turn?:number}} s
     */
    update(dt, t, s = {}) {
      const moving = !!s.moving
      const speedK = clamp01((s.speed || 0) / 12)

      // ---- 躯干前倾：站着时略前倾，游动时接近水平 ----
      // 前倾取负值：这样是「面朝下、背朝上」的俯泳姿态。
      // 取正值会变成仰泳（脸朝天），那是反的
      const targetLean = moving ? -1.24 : -0.32
      leanCur += (targetLean - leanCur) * Math.min(1, dt * 2.2)
      visual.rotation.x = leanCur

      // ---- 浮沉与侧倾（左右摇是"在水里"最直接的信号）----
      bobT += dt
      visual.position.y = hipY + Math.sin(bobT * 1.25) * 0.010 * worldH
      visual.rotation.z =
        Math.sin(bobT * (1.5 + speedK * 1.3)) * (0.02 + speedK * 0.045) +
        (s.turn || 0) * 0.10
      visual.rotation.y = (s.turn || 0) * 0.08

      // ---- 骨骼：每帧都从基准值重算，绝不累积漂移 ----
      const w = 3.2 + speedK * 1.9
      const sw = Math.sin(t * w)
      const sw2 = Math.sin(t * w + Math.PI)
      const setR = (name, axis, val) => {
        const b = bones[name]
        const bs = base[name]
        if (!b || !bs) return
        b.rotation[axis] = bs[axis] + val
      }

      const kick = (0.10 + speedK * 0.10)
      setR('LeftUpLeg', 'x', -0.14 + sw * kick)
      setR('RightUpLeg', 'x', -0.14 + sw2 * kick)
      setR('LeftLeg', 'x', Math.max(0, sw) * kick * 1.7)
      setR('RightLeg', 'x', Math.max(0, sw2) * kick * 1.7)

      /* 手臂：水肺潜水靠脚蹼推进，手臂保持前伸滑行（streamline），
         只叠一点很小的打水漂摆。之前用欧拉角把手臂拧到了身后，
         看起来像倒着举手，这里改成按方向求解。 */
      if (body && armTargets.LeftArm) {
        const qW = new THREE.Quaternion()
        const qP = new THREE.Quaternion()
        const dv = new THREE.Vector3()
        const aim = (name, dx, dy, dz) => {
          const tg = armTargets[name]
          const b = bones[name]
          if (!tg || !b) return
          dv.set(dx, dy, dz).normalize()
          inner.getWorldQuaternion(qW)
          dv.applyQuaternion(qW)                // 局部方向 → 世界方向
          b.parent.getWorldQuaternion(qP).invert()
          dv.applyQuaternion(qP)                // 世界方向 → 父骨骼空间
          qP.setFromUnitVectors(tg.baseDir, dv)
          b.quaternion.copy(baseQuat[name]).premultiply(qP)
        }
        const sway = Math.sin(t * 1.9) * 0.05
        for (const [arm, fore] of [['LeftArm', 'LeftForeArm'], ['RightArm', 'RightForeArm']]) {
          const tg = armTargets[arm]
          if (!tg) continue
          const s = tg.side
          /* 注意坐标系：模型是直立绑定的，趴平之后「前进方向」是局部 +Y
             （头顶指向游动方向），不是 -Z。手臂沿 +Y 伸到头前方，
             再略微外张、略微偏向脸那一侧（-Z），就是标准的前伸滑行。 */
          aim(arm, s * (0.24 + sway), 1, -0.10)
          // 小臂：几乎顺延大臂，只内收一点，避免整条手臂像一根直棍
          aim(fore, s * (0.10 - sway * 0.5), 1, -0.03)
        }
      }

      setR('Spine2', 'y', Math.sin(t * 1.1) * 0.05)
      setR('Head', 'x', -0.05 + Math.sin(t * 0.9) * 0.025)

      // ---- 装备跟随骨骼（脚蹼跟踝、面罩跟头）----
      if (body) {
        inner.updateMatrixWorld(true)
        if (bones.LeftFoot) { placeAtBone(footL, bones.LeftFoot, -0.010 * worldH, 0.008 * worldH); alignToBone(footL, bones.LeftFoot) }
        if (bones.RightFoot) { placeAtBone(footR, bones.RightFoot, -0.010 * worldH, 0.008 * worldH); alignToBone(footR, bones.RightFoot) }
      }
    },

    dispose() {
      for (const m of Object.values(mats)) m.dispose?.()
      inner.traverse((o) => { if (o.isMesh) o.geometry?.dispose?.() })
    },
  }
}
