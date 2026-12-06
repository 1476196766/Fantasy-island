/**
 * ============================================================
 *  神秘海域 · 时光胶囊解锁区
 *  - 未解锁：一圈会流动的迷雾墙 + 悬浮的红色「!」提示
 *  - 解锁瞬间：迷雾散开，海面上浮出竖直的蓝色漩涡（与海面垂直、贴着海面）
 *  - 进入漩涡：由 engine 接管消失动画
 *  全部为程序化材质（自定义 shader），不依赖任何外部贴图
 * ============================================================
 */
import * as THREE from 'three'
import { MYSTIC } from './config.js'

/** 时空隧道（被卷进漩涡后看到的那条「洞」）的尺寸，engine 的过场镜头按这套参数对齐 */
export const TUNNEL = {
  r: 22,      // 洞口横向半径（要比视野窄，洞沿不出现在画面里）
  sy: 0.34,   // 纵向压扁系数（洞是扁的，下沿才不会插进海床）
  len: 520,   // 完全张开后的长度
  turns: 5,   // 过场里一共绕几圈
}

const cl = (v, a, b) => (v < a ? a : v > b ? b : v)
const sstep = (a, b, x) => {
  const t = cl((x - a) / (b - a || 1), 0, 1)
  return t * t * (3 - 2 * t)
}

const NOISE_GLSL = /* glsl */ `
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i), b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float fbm(vec2 p){
    float v = 0.0, amp = 0.5;
    for (int i = 0; i < 4; i++){ v += amp * vnoise(p); p *= 2.03; amp *= 0.5; }
    return v;
  }
`

/** 画一张柔边圆形贴图（给光晕/雾团用） */
function radialTexture(stops) {
  const size = 128
  const cv = document.createElement('canvas')
  cv.width = cv.height = size
  const ctx = cv.getContext('2d')
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  for (const [o, c] of stops) g.addColorStop(o, c)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** 红色「!」圆形徽章贴图 */
function exclaimTexture() {
  const s = 256
  const cv = document.createElement('canvas')
  cv.width = cv.height = s
  const ctx = cv.getContext('2d')
  const cx = s / 2
  const cy = s / 2
  const R = 82

  // 外发光（压暗，别刺眼）
  const glow = ctx.createRadialGradient(cx, cy, R * 0.6, cx, cy, s * 0.5)
  glow.addColorStop(0, 'rgba(190,60,55,0.22)')
  glow.addColorStop(0.7, 'rgba(170,45,45,0.07)')
  glow.addColorStop(1, 'rgba(170,45,45,0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, s, s)

  // 圆形底板（暗红，不要荧光感）
  const bg = ctx.createLinearGradient(cx, cy - R, cx, cy + R)
  bg.addColorStop(0, '#c2564c')
  bg.addColorStop(0.55, '#a02a2c')
  bg.addColorStop(1, '#71111c')
  ctx.beginPath()
  ctx.arc(cx, cy, R, 0, Math.PI * 2)
  ctx.fillStyle = bg
  ctx.shadowColor = 'rgba(190,50,45,0.45)'
  ctx.shadowBlur = 12
  ctx.fill()
  ctx.shadowBlur = 0

  // 白色描边
  ctx.beginPath()
  ctx.arc(cx, cy, R - 6, 0, Math.PI * 2)
  ctx.lineWidth = 6
  ctx.strokeStyle = 'rgba(240,236,232,0.72)'
  ctx.stroke()

  // 感叹号
  ctx.fillStyle = 'rgba(248,244,240,0.92)'
  ctx.beginPath()
  ctx.roundRect(cx - 10, cy - 40, 20, 54, 10)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(cx, cy + 34, 11.5, 0, Math.PI * 2)
  ctx.fill()

  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** 积云团贴图：多个球状瓣叠出轮廓，上亮下暗，像真的云块 */
function puffTexture(seed) {
  const S = 256
  const cv = document.createElement('canvas')
  cv.width = cv.height = S
  const ctx = cv.getContext('2d')

  // 确定性随机
  let st = seed
  const rnd = () => {
    st = (st * 1103515245 + 12345) & 0x7fffffff
    return st / 0x7fffffff
  }

  const cx = S / 2
  const cy = S / 2
  const lobes = 14
  for (let i = 0; i < lobes; i++) {
    const ang = rnd() * Math.PI * 2
    const dist = Math.pow(rnd(), 0.7) * S * 0.26
    const r = (0.15 + rnd() * 0.11) * S
    const x = cx + Math.cos(ang) * dist
    const y = cy + Math.sin(ang) * dist * 0.72

    // 光从上方来：高光偏上，底部偏冷灰
    const g = ctx.createRadialGradient(x, y - r * 0.34, r * 0.04, x, y, r)
    g.addColorStop(0, 'rgba(255,255,255,0.98)')
    g.addColorStop(0.42, 'rgba(248,252,255,0.86)')
    g.addColorStop(0.72, 'rgba(226,238,248,0.42)')
    g.addColorStop(1, 'rgba(210,226,240,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }

  // 底部阴影：让云团有厚度
  ctx.globalCompositeOperation = 'source-atop'
  const sh = ctx.createLinearGradient(0, S * 0.34, 0, S)
  sh.addColorStop(0, 'rgba(150,175,196,0)')
  sh.addColorStop(0.65, 'rgba(140,166,190,0.26)')
  sh.addColorStop(1, 'rgba(120,148,176,0.46)')
  ctx.fillStyle = sh
  ctx.fillRect(0, 0, S, S)

  // 整体软边，避免出现圆的硬边
  ctx.globalCompositeOperation = 'destination-in'
  const mask = ctx.createRadialGradient(cx, cy, S * 0.16, cx, cy, S * 0.5)
  mask.addColorStop(0, 'rgba(0,0,0,1)')
  mask.addColorStop(0.62, 'rgba(0,0,0,0.9)')
  mask.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = mask
  ctx.fillRect(0, 0, S, S)
  ctx.globalCompositeOperation = 'source-over'

  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export class MysticZone {
  constructor(scene) {
    this.scene = scene
    this.center = new THREE.Vector3(MYSTIC.x, 0, MYSTIC.z)
    this.openAmount = 0        // 0 未开启 → 1 完全打开
    this.opening = false
    this.vortexSpin = 0
    this.spinTime = 0          // 旋臂内部累积时间（可被加速）
    this.spinScale = 1         // 旋臂转速倍率（过场时加速）
    this.vortexBoost = 1       // 漩涡盘放大倍率（过场时变成「巨大的漩涡」）
    this.vortexFade = 1        // 漩涡盘透明度（进隧道后淡出）
    this.tunnelActive = false
    this.tunnelLen = 6

    this.root = new THREE.Group()
    this.root.position.set(MYSTIC.x, 0, MYSTIC.z)
    scene.add(this.root)

    this.buildFog()
    this.buildMarker()
    this.buildVortex()
    this.buildTunnel()
    this.buildFogDome()
  }

  // ---------------- 迷雾（纯云团堆叠） ----------------
  buildFog() {
    this.fogGroup = new THREE.Group()
    this.root.add(this.fogGroup)
    // 只保留整体淡出用的 uniform（散雾动画用）
    this.fogUniforms = { uTime: { value: 0 }, uFade: { value: 1 } }
    this.clipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.6)

    const puffTexes = [puffTexture(1337), puffTexture(90210), puffTexture(55512), puffTexture(4711)]
    this.clouds = []
    let st = 20261029
    const rnd = () => {
      st = (st * 1103515245 + 12345) & 0x7fffffff
      return st / 0x7fffffff
    }

    const addPuff = (a, rr, baseY, sc, squash, op, tint) => {
      const mat = new THREE.SpriteMaterial({
        map: puffTexes[Math.floor(rnd() * puffTexes.length)],
        color: new THREE.Color(tint),
        transparent: true,
        depthWrite: false,
        opacity: op,
        rotation: (rnd() - 0.5) * 0.9,
        // 水面以下的部分裁掉，否则会在海上糊出一层灰纱
        clippingPlanes: [this.clipPlane],
      })
      const sp = new THREE.Sprite(mat)
      sp.position.set(Math.cos(a) * rr, baseY, Math.sin(a) * rr)
      sp.scale.set(sc, sc * squash, 1)
      sp.userData = {
        a, rr, baseY,
        speed: 0.004 + rnd() * 0.009,
        spin: (rnd() - 0.5) * 0.03,
        phase: rnd() * 6.28,
        bob: 0.5 + rnd() * 1.0,
        op,
      }
      sp.renderOrder = 7
      this.fogGroup.add(sp)
      this.clouds.push(sp)
    }

    // ---- 11 朵积云围着海域排开：每朵从海面堆到不同高度的云顶 ----
    const CLUSTERS = 11
    for (let c = 0; c < CLUSTERS; c++) {
      const baseA = (c / CLUSTERS) * Math.PI * 2 + rnd() * 0.26
      const cr = MYSTIC.r * (0.80 + rnd() * 0.22)
      const cTop = 13 + rnd() * 9                  // 云顶 13~22 高，高低错落
      const cS = 26 + rnd() * 12                   // 云瓣基准尺寸
      const lobes = 10 + Math.floor(rnd() * 4)     // 每朵 10~13 个云瓣叠成
      for (let i = 0; i < lobes; i++) {
        const a = baseA + (rnd() - 0.5) * 0.72
        const rr = cr * (1 + (rnd() - 0.5) * 0.26)
        const h = rnd()                            // 0 底部 → 1 云顶
        // 上小下大，堆出圆拱形的云朵轮廓
        const s = cS * (1.08 - 0.46 * h) * (0.72 + rnd() * 0.5)
        const squeeze = 0.72 + rnd() * 0.24
        const y = 1.0 + h * (cTop - 1.0)
        const tint = rnd() > 0.70 ? '#ccdcec' : '#e6eef7'
        addPuff(a, rr, y, s, squeeze, 0.92 + rnd() * 0.08, tint)
      }
    }

    // ---- 内部填充：大而厚的云块，从任何角度看都不会露出缝隙 ----
    for (let i = 0; i < 30; i++) {
      const a = rnd() * Math.PI * 2
      const rr = MYSTIC.r * (0.28 + rnd() * 0.48)
      addPuff(a, rr, 3.0 + rnd() * 9.0, 46 + rnd() * 24, 0.78 + rnd() * 0.16, 0.9, '#d8e5f1')
    }

    // ---- 云底：贴海面的一圈厚云，把雾脚和海面接上，同时挡死后方的海 ----
    for (let i = 0; i < 52; i++) {
      const a = (i / 52) * Math.PI * 2 + rnd() * 0.30
      const rr = MYSTIC.r * (0.82 + rnd() * 0.24)
      const sq = 0.46 + rnd() * 0.18
      const s = 34 + rnd() * 22
      // 云心抬高，让大部分云体浮在水面以上（水下部分由裁剪面切掉）
      addPuff(a, rr, s * sq * 0.34, s, sq, 0.97, '#eaf3fa')
    }
    // ---- 云腰：再来一圈，让底部到中部是实心的 ----
    for (let i = 0; i < 36; i++) {
      const a = rnd() * Math.PI * 2
      const rr = MYSTIC.r * (0.78 + rnd() * 0.26)
      addPuff(a, rr, 7.5 + rnd() * 5.0, 40 + rnd() * 22, 0.58 + rnd() * 0.18, 0.95, '#dfeaf4')
    }
  }

  // ---------------- 红色「!」 ----------------
  buildMarker() {
    this.markerGroup = new THREE.Group()
    this.markerGroup.position.set(0, 4.4, 0)
    this.root.add(this.markerGroup)

    const tex = exclaimTexture()
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      opacity: 0.88,
    })
    const sp = new THREE.Sprite(mat)
    sp.scale.set(4.5, 4.5, 1)
    sp.renderOrder = 20
    this.markerGroup.add(sp)
    this.marker = sp

    const glowTex = radialTexture([
      [0, 'rgba(210,90,80,0.28)'],
      [0.5, 'rgba(180,60,55,0.09)'],
      [1, 'rgba(160,50,50,0)'],
    ])
    const gm = new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, opacity: 0.55 })
    const glow = new THREE.Sprite(gm)
    glow.scale.set(10, 10, 1)
    glow.renderOrder = 19
    this.markerGroup.add(glow)
    this.markerGlow = glow
  }

  // ---------------- 漩涡（星系状螺旋） ----------------
  buildVortex() {
    this.vortexGroup = new THREE.Group()
    this.vortexGroup.position.y = MYSTIC.vortexY
    this.vortexGroup.visible = false
    this.root.add(this.vortexGroup)
    this.vortexReveal = 0

    // 主盘：竖直的螺旋星系面
    this.vortexUniforms = { uTime: { value: 0 }, uOpen: { value: 0 }, uFade: { value: 1 } }
    const size = 30
    const mat = new THREE.ShaderMaterial({
      uniforms: this.vortexUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main(){
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform float uTime, uOpen, uFade;
        ${NOISE_GLSL}

        void main(){
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          if (r > 1.0) discard;
          float ang = atan(p.y, p.x);
          float t = uTime;

          // ---- 对数螺旋臂（两条主臂 + 两条淡臂） ----
          float spin = t * 0.20;              // 非常缓慢地旋转（约 16 秒一圈）
          float a1 = ang * 2.0 + log(max(r, 0.045)) * 5.4 - spin * 2.0;
          float a2 = ang * 2.0 + log(max(r, 0.045)) * 5.4 - spin * 2.0 + 3.14159;
          float arm1 = pow(0.5 + 0.5 * cos(a1), 1.55);
          float arm2 = pow(0.5 + 0.5 * cos(a2 * 2.0 + 1.1), 3.0) * 0.42;
          float arms = clamp(arm1 + arm2, 0.0, 1.35);

          // ---- 星尘颗粒（随时间缓慢流动） ----
          float grainN = fbm(p * 7.0 + vec2(t * 0.05, -t * 0.04));
          float spec = hash(floor(p * 190.0) + floor(vec2(t * 1.1, t * 0.8)));
          float stars = smoothstep(0.86, 1.0, spec) * smoothstep(1.0, 0.15, r);

          // ---- 核球：暖金色，最亮 ----
          float core = smoothstep(0.34, 0.02, r);
          float coreHalo = smoothstep(0.62, 0.05, r) * 0.6;

          // ---- 暗尘带：让手臂有层次 ----
          float dust = pow(0.5 + 0.5 * cos(a1 + 1.9), 6.0) * 0.55 * smoothstep(0.95, 0.30, r);

          // ---- 颜色：深蓝为主，紫色只做点缀（神秘感） ----
          vec3 deepIndigo = vec3(0.02, 0.02, 0.18);
          vec3 armBlue    = vec3(0.07, 0.26, 0.88);
          vec3 armViolet  = vec3(0.36, 0.11, 0.82);
          vec3 armWhite   = vec3(0.66, 0.72, 1.00);
          vec3 gold       = vec3(1.00, 0.86, 0.62);

          vec3 col = mix(deepIndigo, armBlue, clamp(arms, 0.0, 1.0));
          // 只在外圈浅浅染一层紫
          float outer = smoothstep(0.25, 0.98, r);
          col = mix(col, armViolet, outer * 0.34);
          col = mix(col, armWhite, pow(clamp(arms, 0.0, 1.0), 2.8) * 0.12);
          col = mix(col, gold, core * 0.90);
          col = mix(col, vec3(0.62, 0.48, 1.00), coreHalo * 0.22);
          col += vec3(0.72, 0.76, 1.00) * stars * 0.24;
          col += armBlue * grainN * 0.18;
          col *= 1.0 - dust * 0.85;
          // 暗尘带偏一点紫
          col = mix(col, vec3(0.08, 0.03, 0.24), dust * 0.40);

          // ---- 透明度 ----
          float disc = smoothstep(0.98, 0.16, r) * 0.62;
          float a = disc + arms * 0.78 + core * 0.95 + coreHalo * 0.30 + stars * 0.38;
          a *= smoothstep(1.0, 0.62, r);
          a = clamp(a, 0.0, 0.96);

          gl_FragColor = vec4(col, a * uOpen * uFade);
        }
      `,
    })
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(size, size, 1, 1), mat)
    plane.renderOrder = 12
    this.vortexGroup.add(plane)
    this.vortexPlane = plane

    // 中心暖光（核球的体积感），外圈带紫
    const coreTex = radialTexture([
      [0, 'rgba(255,246,222,0.90)'],
      [0.20, 'rgba(255,222,160,0.40)'],
      [0.42, 'rgba(168,140,255,0.28)'],
      [0.70, 'rgba(120,90,255,0.14)'],
      [1, 'rgba(90,60,220,0)'],
    ])
    this.vortexCore = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: coreTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 })
    )
    this.vortexCore.scale.set(5.2, 5.2, 1)
    this.vortexCore.renderOrder = 13
    this.vortexGroup.add(this.vortexCore)

    // 外围冷光晕
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: radialTexture([
          [0, 'rgba(112,104,255,0.26)'],
          [0.55, 'rgba(72,72,232,0.12)'],
          [1, 'rgba(40,40,180,0)'],
        ]),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity: 0,
      })
    )
    halo.scale.set(26, 26, 1)
    halo.renderOrder = 11
    this.vortexGroup.add(halo)
    this.vortexHalo = halo

    // 海面上的冲击环
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#b58cff',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
    const ring = new THREE.Mesh(new THREE.RingGeometry(10.4, 11.9, 96, 1), ringMat)
    ring.rotation.x = -Math.PI / 2
    ring.position.y = -MYSTIC.vortexY + 0.08
    ring.renderOrder = 11
    this.vortexGroup.add(ring)
    this.baseRing = ring

    // 被吸进漩涡的水花 / 星尘粒子
    const PN = 260
    const pos = new Float32Array(PN * 3)
    const data = []
    for (let i = 0; i < PN; i++) {
      data.push({ a: Math.random() * Math.PI * 2, r: 0.3 + Math.random() * 0.9, sp: 0.6 + Math.random() * 1.5 })
      pos[i * 3] = 0
      pos[i * 3 + 1] = 0
      pos[i * 3 + 2] = 0
    }
    const pg = new THREE.BufferGeometry()
    pg.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    const pm = new THREE.PointsMaterial({
      color: '#e6dcff',
      size: 0.9,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      map: radialTexture([[0, 'rgba(255,255,255,1)'], [0.5, 'rgba(210,190,255,0.5)'], [1, 'rgba(170,140,255,0)']]),
    })
    const pts = new THREE.Points(pg, pm)
    pts.renderOrder = 14
    this.vortexGroup.add(pts)
    this.vortexParticles = pts
    this.particleData = data
  }

  /** 开启：先散雾，雾散尽之后漩涡才浮现 */
  open() {
    if (this.opening || this.openAmount > 0) return
    this.opening = true
  }

  update(dt, time, camera) {
    this.fogUniforms.uTime.value = time
    this.fogUniforms.uFade.value = Math.max(0.001, 1 - this.openAmount)

    // 雾团自转 + 上下轻浮
    const fade = 1 - this.openAmount
    // 散雾时云团向外飘散、缓缓上升，而不是简单地淡出
    const spread = 1 + this.openAmount * 0.45
    const lift = this.openAmount * 7
    for (const sp of this.clouds) {
      const d = sp.userData
      d.a += d.speed * dt * (1 + this.openAmount * 2.2)
      sp.position.x = Math.cos(d.a) * d.rr * spread
      sp.position.z = Math.sin(d.a) * d.rr * spread
      sp.position.y = d.baseY + Math.sin(time * 0.42 + d.phase) * d.bob + lift
      sp.material.rotation += d.spin * dt
      sp.material.opacity = d.op * (0.86 + 0.14 * Math.sin(time * 0.7 + d.phase)) * fade
      sp.visible = fade > 0.02
    }
    this.fogGroup.visible = fade > 0.01

    // 「!」呼吸 + 上下浮动（开启后淡出）
    const pulse = 1 + Math.sin(time * 2.6) * 0.06
    this.marker.scale.set(4.5 * pulse, 4.5 * pulse, 1)
    const gp = 10 * (1 + Math.sin(time * 2.6 + 1) * 0.1)
    this.markerGlow.scale.set(gp, gp, 1)
    this.markerGroup.position.y = 4.4 + Math.sin(time * 1.1) * 0.4
    const mk = Math.max(0, 1 - this.openAmount * 2.2)
    this.markerGroup.visible = mk > 0.02
    this.marker.material.opacity = mk * 0.88
    this.markerGlow.material.opacity = mk * 0.55

    // 迷雾先散尽（约 1.9 秒），之后漩涡才浮现
    if (this.opening && this.openAmount < 1) {
      this.openAmount = Math.min(1, this.openAmount + dt * 0.52)
      if (this.openAmount >= 1 && !this.vortexGroup.visible) {
        this.vortexGroup.visible = true
        this.vortexReveal = 0
      }
    }
    if (!this.vortexGroup.visible) return

    // 漩涡浮现进度
    this.vortexReveal = Math.min(1, this.vortexReveal + dt * 0.8)
    const k = this.vortexReveal
    const ease = k * k * (3 - 2 * k)
    this.spinTime += dt * this.spinScale
    this.vortexUniforms.uTime.value = this.spinTime
    this.vortexUniforms.uOpen.value = ease
    this.vortexUniforms.uFade.value = this.vortexFade
    this.vortexSpin = time

    // 面对相机（只绕 Y 轴，保持竖直）
    if (camera) {
      const dx = camera.position.x - this.root.position.x
      const dz = camera.position.z - this.root.position.z
      this.vortexGroup.rotation.y = Math.atan2(dx, dz)
    }

    // 漩涡整体缩放呼吸
    const grow = (0.35 + 0.65 * ease) * this.vortexBoost
    this.vortexGroup.scale.setScalar(grow)
    this.vortexCore.material.opacity = ease * (0.26 + 0.08 * Math.sin(time * 3.4))
    this.vortexCore.scale.setScalar(5.2 + Math.sin(time * 2.6) * 0.8)
    this.vortexHalo.material.opacity = ease * (0.22 + 0.08 * Math.sin(time * 1.9))

    this.baseRing.material.opacity = ease * (0.16 + 0.07 * Math.sin(time * 2.4))
    this.baseRing.scale.setScalar(0.8 + 0.2 * ease + Math.sin(time * 1.6) * 0.03)

    // 粒子：绕漩涡螺旋向内
    const arr = this.vortexParticles.geometry.attributes.position.array
    const R = 12
    for (let i = 0; i < this.particleData.length; i++) {
      const d = this.particleData[i]
      d.a += d.sp * dt * (0.55 + (1.0 - d.r) * 0.9)
      d.r -= dt * 0.055 * d.sp
      if (d.r < 0.06) { d.r = 1.0 + Math.random() * 0.12; d.a = Math.random() * Math.PI * 2 }
      const rr = d.r * R
      arr[i * 3] = Math.cos(d.a) * rr
      arr[i * 3 + 1] = Math.sin(d.a) * rr * 0.92 + Math.sin(time * 1.4 + i) * 0.6
      arr[i * 3 + 2] = Math.sin(d.a * 0.5 + time) * 1.6
    }
    this.vortexParticles.geometry.attributes.position.needsUpdate = true
    this.vortexParticles.material.opacity = ease * 0.85
  }

  /** 进入漩涡时加速旋臂（交给 engine 的过场动画调用） */
  setSpinScale(k) {
    this.spinScale = Math.max(0.2, Math.min(6, k))
  }

  // ==================== 时空隧道 ====================
  /**
   * 隧道内壁：一根向深处收窄的管子，接在漩涡口上
   * 用 BackSide 渲染，所以从洞口看进去就能看到「洞」，而不是一张平面
   */
  buildTunnel() {
    const g = new THREE.Group()
    g.position.set(0, MYSTIC.vortexY, 0)   // root 已经带 (MYSTIC.x, 0, MYSTIC.z)
    g.visible = false
    this.root.add(g)
    this.tunnelGroup = g

    this.tunnelUniforms = {
      uTime: { value: 0 },
      uOpen: { value: 0 },
      uAlong: { value: 0 },
      uLen: { value: 1 },
    }

    // radiusTop 在 +Y，rotateX 之后就是 +Z（洞口这一端）
    const geo = new THREE.CylinderGeometry(TUNNEL.r, TUNNEL.r * 0.34, 1, 128, 150, true)
    // 注意：这里的 0.34 是深处收窄比，纵向压扁在 scale 上做
    geo.rotateX(Math.PI / 2)
    const mat = new THREE.ShaderMaterial({
      uniforms: this.tunnelUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main(){
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform float uTime, uOpen, uAlong, uLen;
        ${NOISE_GLSL}

        void main(){
          float along = 1.0 - vUv.y;          // 0 = 洞口 → 1 = 隧道深处
          float ang = vUv.x * 6.2831853;
          float t = uTime;

          // ---- 螺旋旋臂：一圈圈缠着隧道壁往深处跑（和漩涡盘是同一套语言）----
          float a1 = ang * 3.0 + along * 26.0 - t * 2.4;
          float arm = pow(0.5 + 0.5 * cos(a1), 2.4);
          arm += pow(0.5 + 0.5 * cos(a1 + 2.0944), 2.4) * 0.72;
          arm += pow(0.5 + 0.5 * cos(a1 + 4.1888), 2.4) * 0.50;
          arm = clamp(arm, 0.0, 1.15);

          // ---- 壁上的云絮：比旋臂更慢、更大块 ----
          float cloudN = fbm(vec2(cos(ang) * 3.6, sin(ang) * 3.6 + along * 14.0 - t * 0.55));
          float cloud2 = fbm(vec2(cos(ang) * 5.1, sin(ang) * 5.1 + along * 26.0 + t * 0.30));

          vec3 deepBlue = vec3(0.012, 0.026, 0.150);
          vec3 armBlue  = vec3(0.045, 0.185, 0.780);
          vec3 violet   = vec3(0.270, 0.095, 0.700);
          vec3 mist     = vec3(0.845, 0.898, 0.968);

          vec3 col = deepBlue;
          col = mix(col, armBlue, smoothstep(0.05, 0.95, arm) * 0.92);
          col = mix(col, violet, smoothstep(0.55, 1.15, arm) * 0.50);

          // ---- 环状推进带：一圈一圈的隧道环，沿轴看时是层层收缩的同心环 ----
          float ring = pow(0.5 + 0.5 * cos((along * 40.0 - t * 3.2) * 6.2831853), 7.0);
          col += vec3(0.20, 0.42, 0.86) * ring * 0.36;

          col += mist * cloudN * 0.09;
          col += vec3(0.45, 0.62, 1.00) * pow(cloud2, 3.0) * 0.20;

          // ---- 纵深雾：离相机越远越白，深处彻底化成雾（看不到尽头）----
          float dW = abs(along - uAlong) * uLen;
          float fog = smoothstep(46.0, 260.0, dW);
          col = mix(col, mist, fog * 0.82);

          float a = 0.90 + arm * 0.10;
          a = mix(a, 0.985, fog);
          a *= smoothstep(0.0, 1.2, dW);   // 只在贴脸的一小圈融进雾里
          gl_FragColor = vec4(col, clamp(a, 0.0, 1.0) * uOpen);
        }
      `,
    })
    const mesh = new THREE.Mesh(geo, mat)
    mesh.frustumCulled = false
    mesh.renderOrder = 8
    g.add(mesh)
    this.tunnelMesh = mesh

    // ---- 隧道里的雾团：从身边飞速掠过，速度感全靠它们 ----
    const texs = [puffTexture(2024), puffTexture(7788), puffTexture(31337)]
    const data = []
    for (let i = 0; i < 142; i++) {
      // 前 32 个是「洞口云领」：围在洞沿外的厚云，把洞沿的硬边藏起来
      const collar = i < 32
      const d = {
        collar,
        u: collar ? Math.random() * 0.05 : Math.random(),
        a: Math.random() * Math.PI * 2,
        f: collar ? 1.04 + Math.random() * 0.55 : 0.58 + Math.random() * 0.55,
        rot: Math.random() * 6.28,
        spin: (Math.random() - 0.5) * 0.55,
        drift: 0.006 + Math.random() * 0.018,
        op: collar ? 0.30 + Math.random() * 0.25 : 0.10 + Math.random() * 0.14,
      }
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: texs[i % texs.length],
          color: new THREE.Color('#e6f0fa'),
          transparent: true,
          depthWrite: false,
          opacity: d.op,
        })
      )
      const sz = collar ? 30 + Math.random() * 34 : 10 + Math.random() * 17
      sp.scale.set(sz, sz * 0.86, 1)
      sp.renderOrder = 9
      g.add(sp)
      d.sprite = sp
      data.push(d)
    }
    this.tunnelMist = data
  }

  /** 雾罩：把海面、天空全部糊掉的浓雾球（跟着镜头走，depthTest 关掉才盖得住海） */
  buildFogDome() {
    const uniforms = { uTime: { value: 0 }, uOpacity: { value: 0 } }
    this.fogDomeUniforms = uniforms
    const mat = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.BackSide,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main(){
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        uniform float uTime, uOpacity;
        ${NOISE_GLSL}

        void main(){
          vec3 d = normalize(vDir);
          float n1 = fbm(d.xy * 3.4 + vec2(uTime * 0.02, uTime * 0.01));
          float n2 = fbm(d.yz * 7.2 - vec2(uTime * 0.015, 0.0));
          vec3 c1 = vec3(0.640, 0.712, 0.796);
          vec3 c2 = vec3(0.930, 0.955, 0.988);
          vec3 col = mix(c1, c2, smoothstep(0.26, 0.80, n1 * 0.68 + n2 * 0.32));
          col += vec3(0.05, 0.06, 0.09) * pow(n2, 2.0);
          float a = uOpacity * (0.94 + 0.06 * n2);
          gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
        }
      `,
    })
    const dome = new THREE.Mesh(new THREE.SphereGeometry(340, 40, 28), mat)
    dome.frustumCulled = false
    dome.renderOrder = 1
    dome.visible = false
    this.fogDomeBaseRO = 1
    this.scene.add(dome)
    this.fogDome = dome
  }

  /** 开始过场：把隧道与雾罩拉出来 */
  beginTunnel() {
    this.tunnelActive = true
    this.tunnelGroup.visible = true
    // 过场期间的绘制顺序：雾罩(20) 盖住海/天/浪花 → 隧道(21) → 隧道雾团(22) → 漩涡盘(+20)
    this.fogDome.renderOrder = 20
    this._savedRO = []
    this.vortexGroup.traverse((o) => {
      this._savedRO.push([o, o.renderOrder])
      o.renderOrder += 20
    })
    this.tunnelMesh.renderOrder = 21
    for (const d of this.tunnelMist) d.sprite.renderOrder = 22
    this.tunnelLen = 6
    this.tunnelMesh.scale.set(1, TUNNEL.sy, 6)
    this.tunnelMesh.position.z = -3
    this.tunnelUniforms.uOpen.value = 0
    this.tunnelUniforms.uAlong.value = 0
    this.tunnelUniforms.uLen.value = 6
    this.tunnelUniforms.uTime.value = 0
    this.spinTime = 0
    this.fogDome.visible = true
    this.fogDomeUniforms.uOpacity.value = 0
    this.baseRing.visible = false
  }

  /**
   * 过场每帧更新（engine 在推完镜头之后调用）
   * @param {number} p      过场进度 0~1
   * @param {Vector3} camPos 镜头世界坐标
   * @param {number} yaw    漩涡朝向（隧道轴向）
   */
  updateTunnel(dt, p, camPos, yaw) {
    if (!this.tunnelActive) return
    const g = this.tunnelGroup
    g.rotation.y = yaw

    // ---- 从被吸进去的那一刻起，漩涡开始「变长」 ----
    const grow = cl((p - 0.015) / 0.30, 0, 1)
    const ge = 1 - Math.pow(1 - grow, 2.6)
    const L = 6 + (TUNNEL.len - 6) * ge
    this.tunnelLen = L
    this.tunnelMesh.scale.set(1, TUNNEL.sy, L)
    this.tunnelMesh.position.z = -L / 2

    const u = this.tunnelUniforms
    u.uLen.value = L
    u.uOpen.value = Math.min(1, u.uOpen.value + dt * 2.6)
    this.spinTime += dt * this.spinScale
    u.uTime.value = this.spinTime

    // ---- 镜头在隧道里的位置（隧道局部坐标：z 正 = 洞口外）----
    const nx = Math.sin(yaw)
    const nz = Math.cos(yaw)
    const ax = Math.cos(yaw)
    const az = -Math.sin(yaw)
    const dx = camPos.x - MYSTIC.x
    const dz = camPos.z - MYSTIC.z
    const cz = dx * nx + dz * nz
    const cx = dx * ax + dz * az
    const cy = camPos.y - MYSTIC.vortexY
    u.uAlong.value = cl(-cz / L, 0, 1.05)

    // ---- 雾罩：越来越浓，海面和蓝天都糊掉 ----
    const fd = cl((p - 0.004) / 0.10, 0, 1)
    this.fogDomeUniforms.uOpacity.value = 0.97 * fd
    this.fogDomeUniforms.uTime.value += dt
    this.fogDome.position.copy(camPos)
    this.fogDome.rotation.y += dt * 0.03

    // ---- 隧道里的雾团 ----
    const mist = this.tunnelMist
    const open = u.uOpen.value
    for (let i = 0; i < mist.length; i++) {
      const d = mist[i]
      d.u += dt * d.drift
      if (d.u > 1) d.u -= 1
      const z = -d.u * L
      const rr = TUNNEL.r * (1 - 0.62 * d.u) * d.f
      const a = d.a + this.spinTime * 0.55
      const x = Math.cos(a) * rr
      const y = Math.sin(a) * rr * TUNNEL.sy * 0.92
      const sp = d.sprite
      sp.position.set(x, y, z)
      sp.material.rotation = d.rot + this.spinTime * d.spin
      const dist = Math.hypot(x - cx, y - cy, z - cz)
      // 云领只在建洞阶段有用，镜头钻进去之后要退场
      const kk = d.collar ? 1 - sstep(0.10, 0.20, p) : 1
      const k = sstep(11, 32, dist) * (1 - sstep(150, 320, dist)) * kk
      // 轴线附近留一条通透的视线通道：漩涡中心不能被雾团糊住
      const axial = Math.hypot(x, y / (TUNNEL.sy * 0.92))
      const clear = 0.18 + 0.82 * sstep(3.0, 9.0, axial)
      sp.material.opacity = d.op * k * clear * open
      sp.visible = k > 0.01
    }
  }

  /** 结束过场 / 从人鱼王国回来：收掉隧道与雾罩 */
  endTunnel() {
    this.tunnelActive = false
    this.tunnelGroup.visible = false
    this.fogDome.renderOrder = this.fogDomeBaseRO
    for (const [o, ro] of this._savedRO || []) o.renderOrder = ro
    this._savedRO = null
    this.tunnelMesh.renderOrder = 8
    for (const d of this.tunnelMist) d.sprite.renderOrder = 9
    this.fogDome.visible = false
    this.fogDomeUniforms.uOpacity.value = 0
    this.tunnelUniforms.uOpen.value = 0
    this.vortexBoost = 1
    this.vortexFade = 1
    this.spinScale = 1
    if (this.baseRing) this.baseRing.visible = true
  }

  dispose() {
    this.scene.remove(this.root)
    this.scene.traverse(() => {})
    const kill = (o) => {
      if (o.geometry) o.geometry.dispose()
      if (o.material) {
        if (o.material.map) o.material.map.dispose()
        o.material.dispose()
      }
    }
    this.root.traverse((o) => { if (o.isMesh || o.isPoints || o.isSprite) kill(o) })
  }
}
