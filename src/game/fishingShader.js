/**
 * ============================================================
 *  深海捕鱼 · 专属着色器：捕获涟漪（Catch Ripple）
 * ------------------------------------------------------------
 *  这是给这个捕鱼游戏单独写的一套水面特效着色器：
 *  鱼被捞出水面的那一刻，在水面留下一圈向外扩散的同心波，
 *  波峰带焦散亮环、波面按菲涅尔反射天空、迎光处有碎光高光。
 *
 *  设计原则（很重要）：
 *  1. 只做「叠加」，不做「替换」——材质用 AdditiveBlending，
 *     不写入深度、不遮挡任何东西，所以水面、海底、船、岛的
 *     原有颜色一个像素都不会被改写。
 *  2. 颜色全部取自 config.js 里已有的 SEA 色板（caustic / foam），
 *     不引入新色相，所以画面调子保持一致。
 *  3. 平时完全不可见（mesh.visible = false，不参与渲染），
 *     只在捕获命中的 1.15 秒内出现，静止画面与改动前逐像素一致。
 *
 *  用到的计算机图形学公式：
 *  · 圆柱波（点源二维波动方程的近似解）
 *      h(r,t) = sin(k(r − c·t)) · e^(−αr) / (1 + βr)
 *    真实解含 1/√r 的振幅衰减，r→0 时会发散；这里用 1/(1+βr)
 *    近似，既保留「越远越弱」的物理趋势，又不会在中心炸出 Inf。
 *  · 法线：N = normalize(−∂h/∂x, 1, −∂h/∂z)
 *    对上面的解析式直接求导（比有限差分少 4 次采样，且不会抖）。
 *  · 菲涅尔反射（Schlick 近似）
 *      F(θ) = F0 + (1 − F0)(1 − cosθ)^5 ，水的 F0 ≈ 0.02
 *  · 高光（Blinn-Phong）
 *      H = normalize(L + V)，spec = (N·H)^n
 *  · 焦散亮环：|sin(相位)| 取高次幂 → 只留波峰附近的细窄亮带
 *  · 时间窗：smoothstep 淡入淡出，避免特效凭空出现 / 硬切消失
 * ============================================================
 */
import * as THREE from 'three'
import { OCEAN, SEA } from './config.js'
import { getWaveHeight } from './water.js'

/** 同时最多几圈涟漪（渔网一次捕多条时会叠好几圈） */
const MAX_RIPPLES = 6

/* ------------------------------------------------------------
 *  公共 GLSL：波形、解析导数、时间窗
 *  顶点着色器用它算位移，片元着色器用它算法线，两边必须是同一份，
 *  否则高光和波峰会对不上（和 water.js 里 wave/shoreGate 的思路一致）。
 * ---------------------------------------------------------- */
const RIPPLE_GLSL = /* glsl */ `
  uniform float uAge;      // 已存活秒数
  uniform float uLife;     // 总寿命
  uniform float uAmp;      // 波幅（米）
  uniform float uK;        // 波数 k（单位圆盘内的相位密度）
  uniform float uSpeed;    // 相速度 c（圆盘半径/秒）

  /* 圆柱波：h(r,t) = sin(k(r − c·t)) · e^(−αr) / (1 + βr) */
  float rippleH(float r) {
    float ph = uK * (r - uSpeed * uAge);
    return sin(ph) * exp(-1.7 * r) / (1.0 + 2.4 * r);
  }

  /* 解析导数 dh/dr（商法则 + 乘积法则）：
   *   dh/dr = [k·cos(ph) − α·sin(ph)]·e^(−αr)/(1+βr)
   *         − β·sin(ph)·e^(−αr)/(1+βr)²
   */
  float rippleD(float r) {
    float ph = uK * (r - uSpeed * uAge);
    float e = exp(-1.7 * r);
    float d = 1.0 + 2.4 * r;
    return (uK * cos(ph) * e - 1.7 * sin(ph) * e) / d
         - 2.4 * sin(ph) * e / (d * d);
  }

  /* 时间窗 × 外缘软收边：起始 0.10s 淡入，后 45% 淡出，圆盘边缘不外切 */
  float rippleWin(float r) {
    float w = smoothstep(0.0, 0.10, uAge)
            * (1.0 - smoothstep(uLife * 0.55, uLife, uAge));
    return w * (1.0 - smoothstep(0.70, 1.0, r));
  }

`

/** 单位圆盘网格（中心向外 28 圈 × 96 段），顶点密度够撑起同心波 */
function makeRippleGrid(rings = 28, segs = 96) {
  const verts = []
  const idx = []
  for (let i = 0; i <= rings; i++) {
    const r = i / rings
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * Math.PI * 2
      verts.push(Math.cos(a) * r, 0, Math.sin(a) * r)
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const j2 = (j + 1) % segs
      const a = i * segs + j
      const b = i * segs + j2
      const c = (i + 1) * segs + j
      const d = (i + 1) * segs + j2
      idx.push(a, c, b, b, c, d)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
  geo.setIndex(idx)
  geo.computeBoundingSphere()
  return geo
}

/**
 * 创建捕获涟漪系统
 * @param {THREE.Scene} scene
 */
export function createFishingFX(scene) {
  const geo = makeRippleGrid()

  const vertexShader = /* glsl */ `
    ${RIPPLE_GLSL}
    varying float vH;
    varying vec2 vP;
    varying vec3 vWorld;

    void main() {
      vec3 p = position;
      float r = length(p.xz);
      float h = rippleH(r) * rippleWin(r);
      p.y += h * uAmp;

      vH = h;
      vP = p.xz;
      vec4 wp = modelMatrix * vec4(p, 1.0);
      vWorld = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `

  const fragmentShader = /* glsl */ `
    ${RIPPLE_GLSL}
    uniform vec3 uCaustic;
    uniform vec3 uFoam;
    uniform vec3 uSunDir;
    uniform vec3 uCamPos;
    uniform float uStrength;
    varying float vH;
    varying vec2 vP;
    varying vec3 vWorld;

    void main() {
      float r = length(vP);

      // ---- 法线：N = normalize(−dh/dx, 1, −dh/dz) ----
      float win = rippleWin(r);
      float dh = rippleD(r) * win * uAmp;
      vec2 dir = r > 1e-4 ? vP / r : vec2(0.0);
      vec3 N = normalize(vec3(-dh * dir.x, 1.0, -dh * dir.y));

      vec3 V = normalize(uCamPos - vWorld);
      vec3 L = normalize(uSunDir);

      // ---- 菲涅尔（Schlick）：F = F0 + (1−F0)(1−cosθ)^5 ----
      float F0 = 0.02;
      float cosT = clamp(dot(N, V), 0.0, 1.0);
      float F = F0 + (1.0 - F0) * pow(1.0 - cosT, 5.0);

      // ---- Blinn-Phong：H = normalize(L+V)，spec = (N·H)^220 ----
      vec3 Hv = normalize(L + V);
      float spec = pow(max(dot(N, Hv), 0.0), 220.0);

      // ---- 焦散亮环：|sin(相位)|^10，只留波峰附近的细窄亮带 ----
      float ph = uK * (r - uSpeed * uAge);
      float crestRing = pow(clamp(abs(sin(ph)), 0.0, 1.0), 10.0);

      // ---- 波峰泡沫：h 的正峰越高，白沫越明显 ----
      float foam = smoothstep(0.12, 0.85, vH) * (0.35 + 0.65 * crestRing);

      // ---- 时间衰减 + 边缘收口 + 圆心收口 ----
      float fade = 1.0 - smoothstep(uLife * 0.5, uLife, uAge);
      float edge = 1.0 - smoothstep(0.55, 1.0, r);
      float core = mix(0.30, 1.0, smoothstep(0.0, 0.30, r));

      vec3 col = uCaustic * crestRing * (0.35 + 0.65 * F);
      col += uFoam * (foam * 0.40 + spec * 1.60);
      col *= fade * edge * core * uStrength * 0.85;

      // 加法混合：输出即「叠加的光」，不会覆盖下面任何颜色
      gl_FragColor = vec4(clamp(col, 0.0, 1.5), 1.0);
    }
  `

  const items = []
  for (let i = 0; i < MAX_RIPPLES; i++) {
    const uniforms = {
      uAge: { value: 0 },
      uLife: { value: 1.15 },
      uAmp: { value: 0.16 },
      uK: { value: 19.0 },
      uSpeed: { value: 0.85 },
      uStrength: { value: 1.0 },
      uCaustic: { value: new THREE.Color(SEA.caustic) },
      uFoam: { value: new THREE.Color(SEA.foam) },
      uSunDir: { value: new THREE.Vector3(0.1, 1, 0.25).normalize() },
      uCamPos: { value: new THREE.Vector3() },
    }
    const mat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      blending: THREE.AdditiveBlending,   // 只叠加、不覆盖 → 原有颜色不变
      depthWrite: false,                  // 不写深度，不挡后面的任何东西
      depthTest: true,
      side: THREE.DoubleSide,
    })
    const mesh = new THREE.Mesh(geo, mat)
    mesh.visible = false                  // 平时完全不参与渲染
    mesh.frustumCulled = false
    mesh.renderOrder = 12                 // 排在海面（10）之后叠加
    scene.add(mesh)
    items.push({ mesh, mat, uniforms, age: 0, life: 1.15, alive: false })
  }

  return {
    /**
     * 在水面某点激起一圈涟漪
     * @param {number} x 世界 x
     * @param {number} z 世界 z
     * @param {object} opt { size: 鱼的体型 1~4, strength: 强度, life: 寿命 }
     */
    spawnRipple(x, z, opt = {}) {
      const size = Math.max(0.5, Math.min(4, opt.size ?? 1))
      const strength = opt.strength ?? 1
      const life = opt.life ?? 1.15

      // 先找空闲的；全在用就覆盖「进度最靠后」的那一圈（视觉上已经快消失）
      let it = items.find((v) => !v.alive)
      if (!it) {
        it = items.reduce((a, b) => (a.age / a.life > b.age / b.life ? a : b))
      }

      it.alive = true
      it.age = 0
      it.life = life
      // 鱼越大，涟漪越大越缓；小鱼则是一圈急促的细纹
      const radius = 2.6 + size * 0.85
      it.mesh.scale.setScalar(radius)
      it.mesh.position.set(x, OCEAN.seaLevel + 0.06, z)
      it.mesh.visible = true

      it.uniforms.uAge.value = 0
      it.uniforms.uLife.value = life
      it.uniforms.uAmp.value = 0.11 + size * 0.045
      it.uniforms.uK.value = 26.0 - size * 1.5
      it.uniforms.uSpeed.value = 0.75 + size * 0.06
      it.uniforms.uStrength.value = strength
    },

    /** 每帧推进：涟漪贴着实时海面走，不会浮在浪尖之上或陷进波谷 */
    update(dt, t) {
      for (const it of items) {
        if (!it.alive) continue
        it.age += dt
        if (it.age >= it.life) {
          it.alive = false
          it.mesh.visible = false
          continue
        }
        it.uniforms.uAge.value = it.age
        const { x, z } = it.mesh.position
        it.mesh.position.y =
          OCEAN.seaLevel + getWaveHeight(x, z, t) + 0.06
      }
    },

    /** 光照 / 相机：与海面着色器读同一组值，高光方向才不会打架 */
    setEnv(sunDir, camPos) {
      for (const it of items) {
        if (sunDir) it.uniforms.uSunDir.value.copy(sunDir)
        if (camPos) it.uniforms.uCamPos.value.copy(camPos)
      }
    },

    /** 立即收掉所有涟漪（重开一局 / 死亡冻结时用） */
    clear() {
      for (const it of items) {
        it.alive = false
        it.mesh.visible = false
      }
    },

    get activeCount() {
      return items.filter((v) => v.alive).length
    },

    dispose() {
      for (const it of items) {
        scene.remove(it.mesh)
        it.mat.dispose()
      }
      geo.dispose()
      items.length = 0
    },
  }
}
