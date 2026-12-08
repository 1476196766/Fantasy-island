/**
 * ============================================================
 *  人鱼形态 · 角色（mermaid.js）
 * ------------------------------------------------------------
 *  做法：不动人物本体，只换「下半身」。
 *   · 上半身 / 脸 / 发型完全沿用主角的 FBX 模型（同一张贴图）
 *   · 把小腿骨缩短，让腿藏进尾巴里
 *   · 用程序化生成的锥形尾管 + 尾鳍包住下半身，材质是自写的鳞片着色器
 *
 *  尾巴的摆动不在 CPU 上做骨骼动画，而是在顶点着色器里按 uv.y
 *  （沿尾巴长度）做正弦延迟，越靠尾尖摆幅越大 —— 这就是鱼/海豚
 *  游动时的「行波」，比逐帧插值便宜，也不会因为掉帧变成抽搐。
 *
 *  ★ 尺寸约定：尾巴几何按「脚底 y=0、身高 1.0」归一化建模，
 *    创建时先量出克隆体的真实身高，再整体缩放 —— 这样不管主角
 *    模型的原始单位是厘米还是米、克隆后有没有丢父级缩放，
 *    尾巴都能长在胯上，不会出现「尾巴比人还大」的情况。
 * ============================================================
 */
import * as THREE from 'three'
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js'

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)

/* ---------------- 尾巴外形（归一化：脚底 y=0，身高 1.0） ----------------
 * 胯部 0.50 → 顺腿而下 → 到脚踝处向后翻 → 尾柄抬起 → 尾鳍接在尾柄末端
 * 半径同样按身高归一：胯部 0.09、尾尖 0.013（约等于胯宽的一半）
 */
const TAIL_POINTS = [
  [0, 0.470, 0.000],
  [0, 0.380, 0.004],
  [0, 0.286, 0.010],
  [0, 0.190, 0.006],
  [0, 0.105, -0.020],
  [0, 0.045, -0.078],
  [0, 0.020, -0.164],
  [0, 0.030, -0.246],
]
const TAIL_RADII = [0.190, 0.196, 0.186, 0.166, 0.144, 0.112, 0.068, 0.022]
/** 尾巴在归一化空间里的总长（胯 → 尾柄末端），用来换算尾鳍尺寸 */
const TAIL_LEN = 0.53

/** 尾巴材质：鳞片 + 虹彩 + 菲涅尔边缘光，全程序化 */
const TAIL_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uSwim;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying vec3 vNrm;

  void main() {
    vUv = uv;
    vec3 p = position;
    /* 行波：uv.y=0 是胯部，1 是尾尖。相位沿长度递增 → 摆动像波一样传下去 */
    float k = pow(clamp(vUv.y, 0.0, 1.0), 1.45);
    float phase = uTime * 5.2 - vUv.y * 5.6;
    /* 摆幅按模型自身的粗细走，缩放后仍然自然（0.02 是归一化空间的量级） */
    p.x += sin(phase) * k * (0.010 + uSwim * 0.026);
    p.y += cos(phase * 0.7) * k * 0.004;
    /* 尾鳍额外的翻转 */
    p.x += sin(uTime * 6.4 - 1.2) * k * uSwim * 0.010;

    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorld = wp.xyz;
    vNrm = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`

const TAIL_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uTop;
  uniform vec3 uTip;
  uniform vec3 uGlow;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying vec3 vNrm;

  void main() {
    float v = clamp(vUv.y, 0.0, 1.0);
    /* 底色：胯部偏珍珠青，尾尖偏玫红（自下而上渐变，像真的人鱼尾） */
    vec3 col = mix(uTop, uTip, smoothstep(0.10, 1.0, v));

    /* 菱形鳞片：横向 26 列，纵向按长度递增；每行错开半格 */
    vec2 g = vec2(vUv.x * 26.0, vUv.y * 40.0);
    g.x += step(1.0, mod(floor(g.y), 2.0)) * 0.5;
    vec2 f = fract(g) - 0.5;
    float d = abs(f.x) * 1.15 + abs(f.y) * 0.85;
    float scale = smoothstep(0.46, 0.30, d);
    col *= 0.86 + 0.30 * scale;

    /* 鳞片边缘高光：沿长度方向流动，像湿的 */
    float rim = smoothstep(0.40, 0.50, d) * smoothstep(0.52, 0.42, d);
    float flow = 0.5 + 0.5 * sin(vUv.y * 22.0 - uTime * 2.4);
    col += uGlow * rim * (0.10 + 0.22 * flow);

    /* 虹彩：颜色随视角和长度轻微偏移（不是加新色，只是提亮同色系） */
    vec3 N = normalize(vNrm);
    vec3 V = normalize(cameraPosition - vWorld);
    float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.6);
    col += uGlow * fres * 0.55;
    float sheen = pow(max(0.0, dot(reflect(-V, N), normalize(vec3(0.3, 1.0, 0.2)))), 22.0);
    col += vec3(1.0) * sheen * 0.35;

    /* 尾尖略微透光（薄鳍的质感） */
    col += uTip * smoothstep(0.82, 1.0, v) * 0.18;

    gl_FragColor = vec4(col, 1.0);
  }
`

/** 沿曲线生成「半径可变的管」：TubeGeometry 只能等半径，这里自己铺环 */
function buildTaperedTube(points, radii, radial = 24, segs = 88) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)))
  const pos = []
  const nor = []
  const uv = []
  const idx = []
  const frames = curve.computeFrenetFrames(segs, false)

  for (let i = 0; i <= segs; i++) {
    const t = i / segs
    const c = curve.getPointAt(t)
    /* 半径按曲线参数插值（不是按段号取整），避免分段处出现台阶 */
    const fr = t * (radii.length - 1)
    const i0 = Math.floor(fr)
    const i1 = Math.min(radii.length - 1, i0 + 1)
    const r = radii[i0] + (radii[i1] - radii[i0]) * (fr - i0)
    const N = frames.normals[i]
    const B = frames.binormals[i]
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2
      const sin = Math.sin(a)
      const cos = -Math.cos(a)
      const nx = cos * N.x + sin * B.x
      const ny = cos * N.y + sin * B.y
      const nz = cos * N.z + sin * B.z
      pos.push(c.x + r * nx, c.y + r * ny, c.z + r * nz)
      nor.push(nx, ny, nz)
      uv.push(j / radial, t)
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j
      const b = a + radial + 1
      idx.push(a, b, a + 1, b, b + 1, a + 1)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setIndex(idx)
  geo.computeBoundingSphere()
  geo.computeBoundingBox()
  return { geo, curve }
}

/**
 * 尾鳍：两片扇贝形的薄鳍，左右对称。
 * 人鱼的尾鳍是「横向铺开」的一对叶片（像鲸尾），从侧面看是一条弧，
 * 从正面/后面看才展开成扇形 —— 这里按这个形态生成两片。
 */
function buildFin(curve, scale = 1) {
  const tip = curve.getPointAt(1)
  const dir = curve.getTangentAt(1).normalize()          // 尾柄朝向（向后上）
  const up = new THREE.Vector3(0, 1, 0)
  const side = new THREE.Vector3().crossVectors(dir, up).normalize()  // 横向

  const pos = []
  const uv = []
  const idx = []
  const segs = 16
  /* 每片鳍：从尾柄末端向外展开，边缘带波浪 */
  const halfSpan = 0.190 * scale

  for (let s = -1; s <= 1; s += 2) {
    const base = pos.length / 3
    for (let i = 0; i <= segs; i++) {
      const t = i / segs
      /* 叶尖轮廓：靠根短、靠外长，再叠正弦做出鳍条的起伏 */
      const leaf = Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.06) * 0.92), 0.72)
      const wave = 1 + 0.16 * Math.sin(t * 7.0)
      const len = halfSpan * 2.4 * leaf * wave
      const x = s * halfSpan * t
      const p = tip.clone().addScaledVector(side, x).addScaledVector(dir, len * 0.75)
      p.y -= len * 0.12
      pos.push(p.x, p.y, p.z)
      uv.push(0.5 + 0.5 * s * t, t)
    }
    // 根部收在尾柄上
    const rootA = new THREE.Vector3().copy(tip).addScaledVector(dir, -0.004 * scale)
    pos.push(rootA.x, rootA.y, rootA.z)
    uv.push(0.5, 0)
    const rootIdx = pos.length / 3 - 1
    for (let i = 0; i < segs; i++) idx.push(rootIdx, base + i, base + i + 1)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}

/** 把小腿缩短，让腿藏进尾巴（骨盆以上不动，裙子形状基本不受影响） */
function tuckLegs(root) {
  const shrink = (name, k) => {
    let bone = null
    root.traverse((o) => { if (o.isBone && o.name === name) bone = o })
    if (bone) bone.scale.set(1, k, 1)
  }
  shrink('mixamorigLeftLeg', 0.55)
  shrink('mixamorigRightLeg', 0.55)
  shrink('mixamorigLeftFoot', 0.45)
  shrink('mixamorigRightFoot', 0.45)
}

/**
 * 量一个角色模型的实际身高（世界单位）。
 * 网格包围盒与骨骼高度都取一次，取较大的那个 —— FBX 的蒙皮网格包围盒
 * 有时是绑定姿势的、有时会被父级缩放压扁，骨骼位置则一定是渲染用的。
 * @returns {{height:number, footY:number}}
 */
export function measureHero(root) {
  const out = { height: 1.2, footY: 0 }
  if (!root) return out
  root.updateWorldMatrix(true, true)
  let minY = Infinity
  let maxY = -Infinity
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry) return
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox()
    const b = o.geometry.boundingBox
    for (const v of [b.min, b.max]) {
      const w = v.clone().applyMatrix4(o.matrixWorld)
      minY = Math.min(minY, w.y)
      maxY = Math.max(maxY, w.y)
    }
  })
  let boneMin = Infinity
  let boneMax = -Infinity
  const p = new THREE.Vector3()
  root.traverse((o) => {
    if (!o.isBone) return
    o.getWorldPosition(p)
    boneMin = Math.min(boneMin, p.y)
    boneMax = Math.max(boneMax, p.y)
  })
  const meshH = Number.isFinite(minY) ? maxY - minY : 0
  const boneH = Number.isFinite(boneMin) ? boneMax - boneMin : 0
  out.height = Math.max(meshH, boneH * 0.92, 0.3)
  // 脚底：网格底边（骨骼最低点通常落在脚踝，会比实际脚底高一点）
  out.footY = Number.isFinite(minY) ? minY : 0
  return out
}

/**
 * 创建人鱼形态
 * @param {THREE.Object3D|null} heroRoot 已经载入并缩放好的主角模型（会被克隆，不动原件）
 * @param {{height?:number}} opts height = 成品在世界里的身高（米）
 */
export function createMermaid(heroRoot, opts = {}) {
  const worldH = opts.height || 1.35        // 人鱼在世界里应有的身高

  const root = new THREE.Group()          // 外层容器：位置 / 朝向 / 整体缩放
  const visual = new THREE.Group()        // 前倾层：绕胯部旋转，所以挂在胯高上
  const inner = new THREE.Group()         // 建模层：脚底在 y=0，内容都在这儿生成
  root.add(visual)
  visual.add(inner)

  // ---- 上半身：克隆主角，先量身高 ----
  let body = null
  let bodyH = 1.0
  let footY = 0
  if (heroRoot) {
    try {
      body = skeletonClone(heroRoot)
      body.visible = true
      body.position.set(0, 0, 0)
      body.rotation.set(0, 0, 0)
      tuckLegs(body)
      const m = measureHero(body)
      bodyH = m.height
      footY = m.footY
      // 把身体的脚底挪到 y=0，方便按「脚底起算」摆尾巴
      body.position.y = -footY
      inner.add(body)
    } catch (e) {
      console.warn('[mermaid] 主角模型克隆失败，仅使用尾巴:', e)
      body = null
    }
  }

  /* 尾巴的缩放：几何按身高 1.0 建模，这里乘上实测身高 */
  const S = bodyH

  const uniforms = {
    uTime: { value: 0 },
    uSwim: { value: 0.35 },
    uTop: { value: new THREE.Color('#5fe6d6') },
    uTip: { value: new THREE.Color('#ff8cc2') },
    uGlow: { value: new THREE.Color('#c8f8ff') },
  }
  const tailMat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: TAIL_VERT,
    fragmentShader: TAIL_FRAG,
    side: THREE.DoubleSide,
  })

  /* 尾巴整体挂在一个缩放组里：几何本身保持归一化，缩放一次到位 */
  const tailGroup = new THREE.Group()
  tailGroup.scale.set(S, S, S * 1.08)
  inner.add(tailGroup)

  // ---- 尾巴主体 ----
  const { geo: tailGeo, curve } = buildTaperedTube(TAIL_POINTS, TAIL_RADII)
  const tail = new THREE.Mesh(tailGeo, tailMat)
  tail.frustumCulled = false
  tailGroup.add(tail)

  // ---- 尾鳍 ----
  const finGeo = buildFin(curve)
  const fin = new THREE.Mesh(finGeo, tailMat)
  fin.frustumCulled = false
  tailGroup.add(fin)

  // ---- 腰饰：一圈金色鳞片，遮住身体与尾巴的接缝（位置取胯高 0.50） ----
  const belt = new THREE.Mesh(
    new THREE.TorusGeometry(0.196, 0.020, 8, 32),
    new THREE.MeshStandardMaterial({ color: 0xffe6a8, metalness: 0.9, roughness: 0.25, emissive: 0x6b4a12, emissiveIntensity: 0.4 })
  )
  belt.rotation.x = Math.PI / 2
  belt.position.y = 0.470
  belt.scale.setScalar(1)
  tailGroup.add(belt)

  /* 缩到世界身高：内部一切按 bodyH 建模，这里把「建模层」整体放大/缩小。
     缩放放在 inner 上而不是 root 上，是为了让外部还能对 root 做等比调整
     （公主就比玩家矮一点），root 自身的缩放保持 1，世界坐标才好算。 */
  const k = worldH / Math.max(0.001, bodyH)
  inner.scale.setScalar(k)

  /* 前倾的旋转中心放在胯上：建模层下移胯高，旋转层抬到胯高 */
  const hipY = 0.47 * bodyH * k
  inner.position.y = -hipY
  visual.position.y = hipY

  let swimK = 0
  let leanCur = 0

  return {
    root,
    visual,
    tail,
    fin,
    belt,
    uniforms,
    hasBody: !!body,
    /** 内部身高（实测）与世界身高，便于外部摆姿势 */
    bodyHeight: bodyH,
    worldHeight: worldH,
    scale: k,
    /**
     * @param {number} dt
     * @param {number} t
     * @param {{moving:boolean, speed:number, dive:number}} s
     */
    update(dt, t, s = {}) {
      uniforms.uTime.value = t
      const moving = !!s.moving
      swimK += ((moving ? 1 : 0.28) - swimK) * Math.min(1, dt * 3.2)
      uniforms.uSwim.value = swimK

      /* 前倾：静止时几乎直立，游动时身体压向前方（约 58°）
         旋转中心在胯部（visual 的原点就是胯高），尾巴根部不会甩出去 */
      const target = moving ? 1.02 : 0.05
      leanCur += (target - leanCur) * Math.min(1, dt * 2.6)
      visual.rotation.x = leanCur

      /* 摆动频率跟着速度走：慢游时尾巴懒洋洋，冲刺时拍得快 */
      const speedK = clamp01((s.speed || 0) / 12)
      uniforms.uTime.value = t * (0.85 + speedK * 0.9)

      /* 静止时轻微上下浮沉，游动时随尾摆有一点侧倾，像真的在水里 */
      const bob = Math.sin(t * 1.4) * 0.012 * bodyH * k
      visual.position.y = hipY + bob
      const roll = Math.sin(t * (4.2 + speedK * 2.6)) * (0.03 + speedK * 0.06)
      visual.rotation.z = moving ? roll : Math.sin(t * 0.9) * 0.03
      /* 转弯时上半身先倒一点，尾巴再跟上 —— 只是视觉上的惯性 */
      visual.rotation.y = (s.turn || 0) * 0.12
    },
    dispose() {
      tailGeo.dispose()
      finGeo.dispose()
      belt.geometry.dispose()
      belt.material.dispose()
      tailMat.dispose()
    },
  }
}
