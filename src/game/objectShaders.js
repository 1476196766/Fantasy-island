/**
 * ============================================================
 *  奇幻岛屿 · 全场景物体着色器库（objectShaders.js）
 * ------------------------------------------------------------
 *  目标：游戏里的每一类东西——鱼、水母、珊瑚、海草、椰树、
 *  木船、沙滩、木屋、遮阳伞、渔具、海鸥、云、星星——都有自己的
 *  着色器程序，而不是全靠 MeshStandardMaterial 的默认光照。
 *
 *  做法：不换材质、不改配色，用 onBeforeCompile 往 three.js 的
 *  MeshStandardMaterial / PointsMaterial / SpriteMaterial 里
 *  「插入」一段自己写的 GLSL。好处是：
 *    · 漫反射、PBR 高光、阴影、雾、色调映射仍然走原管线
 *      → 颜色和原来一模一样，不会偏色；
 *    · 我们只做「调制」：所有系数都围绕 1.0 上下小幅摆动
 *      （例如 0.955 + 0.085*x），平均值≈1，所以整体亮度不变；
 *    · 需要强调的地方用「同色系提亮」（diffuseColor * k），
 *      不引入新的色相。
 *
 *  用到的计算机图形学公式（正文注释里都标了）：
 *    1. 世界空间法线：N_world = mat3(modelMatrix) · N_object
 *    2. Schlick 菲涅尔近似：F = F0 + (1-F0)(1-cosθ)^5
 *       （掠射角亮、正对暗，用来做鱼身/羽毛的边缘光）
 *    3. 值噪声 value noise：格点哈希 + smoothstep 双线性插值
 *       f = f*f*(3-2f)，比纯随机少很多高频噪点
 *    4. 各向异性高光：用 sin(θ) 调制 roughness，拉出细长光带
 *    5. 三平面投影 triplanar：w = |n|^4 归一化后混合三个轴向的
 *       二维图案，任意朝向的曲面都不会被拉伸
 *    6. 屏幕空间导数 bump：normal -= (∂h/∂x, ∂h/∂y, 0)·k，
 *       不用切线空间也能把高度场变成起伏的高光
 *    7. 程序化 mipmap：fwidth 求像素的世界空间足迹，图案比像素
 *       还密时按 smoothstep 淡出，避免远处出现摩尔纹
 *    8. 湿沙：smoothstep 按世界高度做暗化，模拟水线附近的湿痕
 * ============================================================
 */

/* ------------------------------------------------------------
 *  一、全局 uniform（所有材质共享同一批对象 → 每帧只改一次值）
 * ---------------------------------------------------------- */
const U = {
  uOshTime: { value: 0 },
  uOshWind: { value: 1.0 },
}

/** 顶点着色器公共声明 */
const VERT_PARS = /* glsl */ `
uniform float uOshTime;
uniform float uOshWind;
varying vec3 vOshPos;
varying vec3 vOshNrm;
`

/** 片元着色器公共声明 + 工具函数 */
const FRAG_PARS = /* glsl */ `
uniform float uOshTime;
uniform float uOshWind;
varying vec3 vOshPos;
varying vec3 vOshNrm;

// 二维哈希：把格点坐标打散成 [0,1) 的伪随机数
float oshHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

// 值噪声：四个格点哈希 + smoothstep 双线性插值
// 比直接 hash 少很多「椒盐」噪点，适合做木纹、沙粒、云边
float oshNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = oshHash(i);
  float b = oshHash(i + vec2(1.0, 0.0));
  float c = oshHash(i + vec2(0.0, 1.0));
  float d = oshHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// Schlick 菲涅尔：F = F0 + (1-F0)(1-cosθ)^5，这里只取 (1-cosθ)^5 当权重
float oshFresnel(vec3 n, vec3 v) {
  float ct = clamp(dot(normalize(n), normalize(v)), 0.0, 1.0);
  float k = 1.0 - ct;
  return k * k * k * k * k;
}

// 二维菱形鳞片：两组互相垂直、各斜 45° 的条纹相乘 → 菱形格
float oshScale2(vec2 uv) {
  return sin((uv.x + uv.y) * 30.0) * sin((uv.x - uv.y) * 30.0);
}

// 三平面投影：按法线各轴权重混合三张贴图，任何朝向都不会被拉伸
//   w = |n|^4 归一化，n 越接近某轴，该轴投影占比越大
float oshScaleTri(vec3 p, vec3 n) {
  vec3 w = pow(abs(normalize(n)), vec3(4.0));
  w /= max(w.x + w.y + w.z, 1e-4);
  return w.x * oshScale2(p.zy) + w.y * oshScale2(p.xz) + w.z * oshScale2(p.xy);
}

// 细节的「距离衰减」：fwidth 给出一个像素在世界空间覆盖多大。
// 当像素比图案的一格还大（远处）时，图案必然混叠成摩尔纹/方格，
// 所以按像素足迹把它平滑地淡出 —— 相当于程序化纹理自己做了一遍 mipmap。
float oshLod(float cell) {
  float fw = max(length(fwidth(vOshPos)), 1e-5);
  return 1.0 - smoothstep(cell * 0.7, cell * 3.0, fw);
}

// 用屏幕空间导数把高度场变成法线扰动（无需切线空间的 bump mapping 近似）
//   normal_view -= (dh/dx, dh/dy, 0) * strength
// dFdx/dFdy 直接给出这一像素邻域的高度差，等价于「坡度」
vec3 oshBump(vec3 n, float h, float strength) {
  vec2 d = clamp(vec2(dFdx(h), dFdy(h)), vec2(-0.8), vec2(0.8));
  return normalize(n - vec3(d, 0.0) * strength);
}
`

/** 顶点着色器公共代码：把「世界坐标 + 世界法线」传给片元 */
const VERT_BODY = /* glsl */ `
// 顶点阶段要做的只有一件事：给片元准备好世界空间的坐标和法线。
// 片元里的所有纹理（鳞片/木纹/沙粒）都按世界坐标算，
// 这样同一块木头的纹路会跨过多个零件连续下去，不会每个 box 重新开始。
vec3 oshObj = transformed;
vec3 oshN = normal;
#ifdef USE_INSTANCING
  // 实例化（珊瑚、礁石）：还要乘一次实例矩阵
  vOshPos = (modelMatrix * instanceMatrix * vec4(oshObj, 1.0)).xyz;
  vOshNrm = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * oshN);
#else
  vOshPos = (modelMatrix * vec4(oshObj, 1.0)).xyz;
  vOshNrm = normalize(mat3(modelMatrix) * oshN);
#endif
`

/* ------------------------------------------------------------
 *  二、各类物体的着色器片段
 *      frag  —— 插在 #include <color_fragment> 之后（此时
 *               diffuseColor 已经乘过贴图和顶点色）
 *      fragRough —— 插在 #include <roughnessmap_fragment> 之后
 * ---------------------------------------------------------- */
export const KINDS = {
  /* -------- 鱼 / 海洋生物：菱形鳞片 + 流动虹彩 + 边缘光 -------- */
  fish: {
    label: '鱼鳞',
    frag: /* glsl */ `
      // 菱形网格就是鳞片的排列（三平面投影，鱼身朝哪都不拉伸）
      float lod = oshLod(0.033);
      float s1 = oshScaleTri(vOshPos, vOshNrm);
      float scaleMask = smoothstep(-0.30, 0.45, s1);
      // 鳞片明暗：围绕 1.0 上下摆动，平均亮度不变
      diffuseColor.rgb *= mix(1.0, 0.89 + 0.17 * scaleMask, lod);
      // 游动时沿身体高度流动的虹彩带（同色系提亮，不加新色）
      float iris = 0.5 + 0.5 * sin(vOshPos.y * 9.0 - uOshTime * 2.2);
      diffuseColor.rgb += diffuseColor.rgb * 0.07 * iris * scaleMask * lod;
      // 菲涅尔边缘光：鱼身从水里「透」出来的一圈亮边
      float rimF = oshFresnel(vOshNrm, cameraPosition - vOshPos);
      diffuseColor.rgb += diffuseColor.rgb * 0.35 * rimF;
    `,
    // 鳞片不是画上去的，是真的把法线顶起来 → 高光会一颗一颗地跳
    fragNormal: /* glsl */ `
      normal = oshBump(normal, oshScaleTri(vOshPos, vOshNrm), 2.2 * oshLod(0.033));
    `,
  },

  /* -------- 水母：半透明脉动（伞盖一收一放） -------- */
  jelly: {
    label: '水母脉动',
    frag: /* glsl */ `
      float pulse = 0.5 + 0.5 * sin(uOshTime * 1.8 + vOshPos.y * 1.5);
      diffuseColor.rgb *= 0.92 + 0.16 * pulse;
      diffuseColor.a *= 0.94 + 0.06 * pulse;
    `,
  },

  /* -------- 珊瑚 / 海葵 / 海星：孔隙斑驳 + 随流呼吸 -------- */
  coral: {
    label: '珊瑚孔隙',
    frag: /* glsl */ `
      float lod = oshLod(0.10);
      float pore = oshNoise(vOshPos.xz * 10.0 + vOshPos.y * 6.0);
      diffuseColor.rgb *= mix(1.0, 0.93 + 0.12 * pore, lod);
      // 水流推着触手轻轻呼吸（低频正弦，相位按世界坐标错开）
      float breath = 0.5 + 0.5 * sin(uOshTime * 1.2 + vOshPos.x * 0.6 + vOshPos.z * 0.8);
      diffuseColor.rgb *= 0.98 + 0.05 * breath;
      float rimC = oshFresnel(vOshNrm, cameraPosition - vOshPos);
      diffuseColor.rgb += diffuseColor.rgb * 0.18 * rimC;
    `,
    fragNormal: /* glsl */ `
      normal = oshBump(normal, oshNoise(vOshPos.xz * 10.0 + vOshPos.y * 6.0), 1.1 * oshLod(0.10));
    `,
  },

  /* -------- 植物：叶脉 + 叶尖透光（摆动在 flora.js 里已有） -------- */
  plant: {
    label: '叶脉透光',
    frag: /* glsl */ `
      float lod = oshLod(0.16);
      float vein = oshNoise(vOshPos.xz * 6.0 + vec2(vOshPos.y * 12.0, 0.0));
      diffuseColor.rgb *= mix(1.0, 0.94 + 0.11 * vein, lod);
      // 越靠叶尖越亮：模拟薄叶片被阳光透过去
      float tip = smoothstep(0.3, 2.4, vOshPos.y);
      diffuseColor.rgb *= 1.0 + 0.09 * tip;
    `,
  },

  /* -------- 木头：年轮条纹（噪声扰动的正弦环） -------- */
  wood: {
    label: '木纹',
    frag: /* glsl */ `
      float lod = oshLod(0.038);
      float grain = oshNoise(vec2(vOshPos.x * 3.0 + vOshPos.z * 2.2, vOshPos.y * 16.0));
      float ring = 0.5 + 0.5 * sin(vOshPos.y * 26.0 + grain * 7.0);
      diffuseColor.rgb *= mix(1.0, 0.935 + 0.10 * ring, lod);
    `,
    // 木纹也顶起一点法线，木板边缘的高光会顺着纹理断断续续
    fragNormal: /* glsl */ `
      float wH = sin(vOshPos.y * 26.0 + oshNoise(vec2(vOshPos.x * 3.0 + vOshPos.z * 2.2, vOshPos.y * 16.0)) * 7.0);
      normal = oshBump(normal, wH, 0.9 * oshLod(0.038));
    `,
  },

  /* -------- 沙滩：沙粒 + 水线附近的湿痕 -------- */
  sand: {
    label: '沙粒湿痕',
    frag: /* glsl */ `
      float lod = oshLod(0.029);
      // 高频噪声 → 一粒一粒的沙（远处按像素足迹淡出，不然会闪）
      float grit = oshNoise(vOshPos.xz * 34.0);
      diffuseColor.rgb *= mix(1.0, 0.93 + 0.11 * grit, lod);
      // 靠近海平面（y 小）的地方压暗一点，像被浪打湿的沙
      float wet = smoothstep(0.6, 0.02, vOshPos.y);
      diffuseColor.rgb *= mix(1.0, 0.93, wet);
    `,
  },

  /* -------- 岩石：层理 + 细碎颗粒 -------- */
  stone: {
    label: '岩石层理',
    frag: /* glsl */ `
      float lodS = oshLod(0.10);
      float lodG = oshLod(0.038);
      float strata = oshNoise(vec2(vOshPos.x * 0.7 + vOshPos.z * 0.7, vOshPos.y * 4.5));
      float speck = oshNoise(vOshPos.xz * 26.0);
      diffuseColor.rgb *= mix(1.0, 0.93 + 0.09 * strata, lodS);
      diffuseColor.rgb *= mix(1.0, 0.97 + 0.05 * speck, lodG);
    `,
    fragNormal: /* glsl */ `
      normal = oshBump(normal, oshNoise(vec2(vOshPos.x * 0.7 + vOshPos.z * 0.7, vOshPos.y * 4.5)), 1.6 * oshLod(0.10));
    `,
  },

  /* -------- 布（遮阳伞、遮阳篷、帆、衣服）：经纬织纹 -------- */
  fabric: {
    label: '织物经纬',
    frag: /* glsl */ `
      float lod = oshLod(0.029);
      vec2 wv = vOshPos.xz * 34.0;
      float weave = sin(wv.x) * sin(wv.y);
      diffuseColor.rgb *= mix(1.0, 0.965 + 0.05 * weave, lod);
    `,
  },

  /* -------- 金属（渔具、金饰、金属件）：各向异性高光 -------- */
  metal: {
    label: '金属各向异性',
    frag: /* glsl */ `
      // 沿竖直方向拉出的细密高光条：sin 调制 roughness
      float aniso = 0.5 + 0.5 * sin(vOshPos.y * 45.0 + vOshPos.x * 7.0);
      float lod = oshLod(0.022);
      diffuseColor.rgb *= 1.0 + 0.05 * aniso * lod;
    `,
    fragRough: /* glsl */ `
      // 高光条上的粗糙度更低 → 光带更锐利（各向异性反射的近似）
      roughnessFactor = clamp(roughnessFactor * (0.85 + 0.25 * aniso * lod), 0.03, 1.0);
    `,
  },

  /* -------- 海鸥：羽毛纹理 + 逆光边缘 -------- */
  bird: {
    label: '羽毛边缘光',
    frag: /* glsl */ `
      float lod = oshLod(0.042);
      float feather = oshNoise(vec2(vOshPos.y * 24.0, vOshPos.x * 12.0));
      diffuseColor.rgb *= mix(1.0, 0.96 + 0.06 * feather, lod);
      // 单层翅膀从下方看容易变成黑片，用同色系边缘光把轮廓提起来
      float rimB = oshFresnel(vOshNrm, cameraPosition - vOshPos);
      diffuseColor.rgb += diffuseColor.rgb * 0.5 * rimB;
    `,
  },

  /* -------- 玻璃（窗、瓶）：掠射高光扫过 -------- */
  glass: {
    label: '玻璃反光',
    frag: /* glsl */ `
      float sheen = pow(0.5 + 0.5 * sin(vOshPos.y * 9.0 + uOshTime * 0.6), 6.0);
      diffuseColor.rgb *= 1.0 + 0.05 * sheen;
    `,
    fragRough: /* glsl */ `
      roughnessFactor = max(0.04, roughnessFactor * 0.92);
    `,
  },

  /* -------- 兜底：任何没被归类的东西也给一层细微颗粒 -------- */
  grain: {
    label: '表面颗粒',
    frag: /* glsl */ `
      float lod = oshLod(0.055);
      float g = oshNoise(vOshPos.xz * 18.0 + vOshPos.y * 11.0);
      diffuseColor.rgb *= mix(1.0, 0.972 + 0.055 * g, lod);
    `,
  },
}

/* ------------------------------------------------------------
 *  三、材质 → 种类 的判定
 *     先看显式标记（userData.oshKind），再按颜色/粗糙度/金属度推。
 *     游戏里的配色是手工挑的，所以「颜色 + 粗糙度」基本能唯一
 *     确定这是什么东西。
 * ---------------------------------------------------------- */
const CREATURE_COLORS = new Set([
  '#1d5f44', '#4aa274', '#4a8f63', // 电鳗
  '#51a05b', '#3e7d46', '#2f6b38', // 海龟
  '#8a99a6', '#5d7482', '#17335f', '#0e8fa8', // 鲨鱼 / 石斑 / 金枪 / 蓝纹鲷
])

const SAND_COLORS = new Set(['#eddcba', '#efdfbe', '#e6dccb', '#d6c39c', '#d8d2c4', '#e8e2d2'])

const WOOD_COLORS = new Set([
  '#b98b5c', '#8d6239', '#9c7042', '#c99a63', '#8a5a30', '#7a5a34',
  '#5c3d24', '#6b4a2c', '#7d5533', '#c98a4b', '#9a6a3c', '#3d2413', '#b8654a',
])

const _hsl = { h: 0, s: 0, l: 0 }

/** 给一个材质推断它属于哪一类 */
function classify(mat, mesh) {
  if (!mat || !mat.color) return null
  if (mat.userData && mat.userData.oshKind) return mat.userData.oshKind
  if (mesh && mesh.userData && mesh.userData.oshKind) return mesh.userData.oshKind

  const hex = '#' + mat.color.getHexString()
  const r = mat.roughness ?? 1
  const m = mat.metalness ?? 0
  mat.color.getHSL(_hsl)
  const { h, s, l } = _hsl

  if (CREATURE_COLORS.has(hex)) return 'fish'
  // 鱼的鳞片：低粗糙 + 几乎无金属 + 不吃贴图
  if (r <= 0.35 && m <= 0.18 && !mat.map) return 'fish'
  // 玻璃：很光滑 + 有金属感（窗玻璃、冰晶配饰）
  if (r <= 0.22 && m >= 0.1) return 'glass'
  if (mat.transparent && (mat.opacity ?? 1) < 0.65 && (mat.emissiveIntensity ?? 0) >= 0.3) return 'jelly'
  if (mat.transparent && r <= 0.3) return 'glass'
  // 金属工具 / 金饰（鱼竿的铜环、金渔网）
  if (m >= 0.3) return 'metal'
  // 珊瑚：顶点色 + 中等粗糙（礁石、海葵、海星都在这一档）
  if (mat.vertexColors && r >= 0.55 && r <= 0.82) return 'coral'
  if (SAND_COLORS.has(hex)) return 'sand'
  if (mat.map && r >= 0.9 && h > 0.08 && h < 0.17) return 'sand'
  if (WOOD_COLORS.has(hex)) return 'wood'
  // 绿植：色相 72°~162°
  if (h > 0.20 && h < 0.45 && s > 0.12 && r >= 0.72) return 'plant'
  // 棕木：色相 7°~47°，偏暗
  if (h >= 0.02 && h < 0.13 && s > 0.18 && l < 0.62 && r >= 0.5) return 'wood'
  // 石灰色：低饱和 + 粗糙
  if (s < 0.22 && r >= 0.8) return 'stone'
  // 布：高饱和 + 中粗糙（伞面、遮阳篷）
  if (s > 0.45 && r >= 0.45 && r <= 0.7) return 'fabric'
  return 'grain'
}

/* ------------------------------------------------------------
 *  四、把某一类着色器装进一个材质
 * ---------------------------------------------------------- */
function applyKind(mat, kind) {
  if (!mat || mat.userData.oshApplied) return false
  const def = KINDS[kind] || KINDS.grain

  mat.userData.oshApplied = true
  mat.userData.oshKind = kind

  // 保留材质原本的 onBeforeCompile（珊瑚摆动、椰树摆动都在里面），
  // 我们只是「接在它后面」再插一段。
  const prevCompile = mat.onBeforeCompile
  const prevKey = typeof mat.customProgramCacheKey === 'function'
    ? mat.customProgramCacheKey.bind(mat)
    : null

  mat.onBeforeCompile = function (shader, renderer) {
    if (prevCompile) prevCompile.call(this, shader, renderer)

    shader.uniforms.uOshTime = U.uOshTime
    shader.uniforms.uOshWind = U.uOshWind

    shader.vertexShader = VERT_PARS + shader.vertexShader
    shader.fragmentShader = FRAG_PARS + shader.fragmentShader

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n' + VERT_BODY
    )
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      '#include <color_fragment>\n' + def.frag
    )
    if (def.fragNormal) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\n' + def.fragNormal
      )
    }
    if (def.fragRough) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\n' + def.fragRough
      )
    }
  }

  // 每种着色器单独一份程序缓存，避免不同种类共用同一个 program
  mat.customProgramCacheKey = () => 'osh:' + kind + '|' + (prevKey ? prevKey() : '')
  mat.needsUpdate = true
  return true
}

/* ------------------------------------------------------------
 *  五、星星：点精灵闪烁（改 gl_PointSize）
 * ---------------------------------------------------------- */
function applyStar(mat) {
  if (mat.userData.oshApplied) return false
  mat.userData.oshApplied = true
  mat.userData.oshKind = 'star'

  const prevCompile = mat.onBeforeCompile
  mat.onBeforeCompile = function (shader, renderer) {
    if (prevCompile) prevCompile.call(this, shader, renderer)
    shader.uniforms.uOshTime = U.uOshTime
    shader.vertexShader = 'uniform float uOshTime;\n' + shader.vertexShader
    // 每颗星按自己的坐标错开相位，整片星空才像在「眨眼」而不是整体呼吸
    shader.vertexShader = shader.vertexShader.replace(
      'gl_PointSize = size;',
      'gl_PointSize = size * (0.78 + 0.34 * sin(uOshTime * 2.1 + position.x * 3.7 + position.z * 2.3));'
    )
  }
  mat.customProgramCacheKey = () => 'osh:star'
  mat.needsUpdate = true
  return true
}

/* ------------------------------------------------------------
 *  六、云：精灵贴图的边缘做极缓慢的低频扰动
 * ---------------------------------------------------------- */
function applyCloud(mat) {
  if (mat.userData.oshApplied) return false
  mat.userData.oshApplied = true
  mat.userData.oshKind = 'cloud'

  const prevCompile = mat.onBeforeCompile
  mat.onBeforeCompile = function (shader, renderer) {
    if (prevCompile) prevCompile.call(this, shader, renderer)
    shader.uniforms.uOshTime = U.uOshTime
    shader.fragmentShader = /* glsl */ `
      uniform float uOshTime;
      float oshHash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float oshNoise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(oshHash(i), oshHash(i + vec2(1.0, 0.0)), f.x),
                   mix(oshHash(i + vec2(0.0, 1.0)), oshHash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
    ` + shader.fragmentShader
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      /* glsl */ `#include <map_fragment>
      #ifdef USE_MAP
        // 云团边缘一点点「翻滚」，几乎察觉不到，但静止画面不再死板
        float cn = oshNoise(vMapUv * 3.0 + vec2(uOshTime * 0.04, 0.0));
        diffuseColor.a *= 0.94 + 0.06 * cn;
      #endif`
    )
  }
  mat.customProgramCacheKey = () => 'osh:cloud'
  mat.needsUpdate = true
  return true
}

/* ------------------------------------------------------------
 *  七、对外入口
 * ---------------------------------------------------------- */

/**
 * 给整棵场景树装上着色器。
 * 可以反复调用（新加载进来的模型、新生成的鱼都能补上）。
 * @param {THREE.Object3D} root 场景根节点
 * @returns {{meshes:number, materials:number, kinds:Object}}
 */
export function installObjectShaders(root) {
  const stats = { meshes: 0, materials: 0, kinds: {} }
  const seen = new Set()

  root.traverse((o) => {
    if (!o.isMesh && !o.isPoints && !o.isSprite) return
    // 带骨骼的角色模型（主角 GLB）跳过：蒙皮后的法线在顶点着色器里
    // 拿到的还是绑定姿势，硬插会算错位置
    if (o.isSkinnedMesh) return
    const raw = o.material
    if (!raw) return
    const mats = Array.isArray(raw) ? raw : [raw]

    for (const mat of mats) {
      if (!mat || seen.has(mat.uuid)) continue
      seen.add(mat.uuid)

      // 已经是自己写的 ShaderMaterial（海面、天空、漩涡、隧道）→ 不动
      if (mat.isShaderMaterial || mat.isRawShaderMaterial) continue

      if (mat.isPointsMaterial) {
        // 只处理明确标记过的星空（雨滴等其它点云不动）
        if (mat.userData.oshKind === 'star' && applyStar(mat)) {
          stats.materials++; stats.kinds.star = (stats.kinds.star || 0) + 1
        }
        continue
      }
      if (mat.isSpriteMaterial) {
        // 只处理明确标记过的云；光晕/浪花/鱼饵都是加色混合，不能动
        if (mat.userData.oshKind === 'cloud' && applyCloud(mat)) {
          stats.materials++; stats.kinds.cloud = (stats.kinds.cloud || 0) + 1
        }
        continue
      }
      // 纯色发光片（太阳、光斑、粒子）不参与
      if (mat.isMeshBasicMaterial || mat.isMeshDepthMaterial) continue

      const kind = classify(mat, o)
      if (!kind) continue
      if (applyKind(mat, kind)) {
        stats.materials++
        stats.kinds[kind] = (stats.kinds[kind] || 0) + 1
        stats.meshes++
      }
    }
  })

  return stats
}

/** 每帧推进一次（全局只改两个数，所有材质同时生效） */
export function updateObjectShaders(t, wind = 1.0) {
  U.uOshTime.value = t
  U.uOshWind.value = wind
}

/** 调试用：手动指定某个物体用哪种着色器（要在 install 之前调用） */
export function tagShaderKind(obj, kind) {
  if (!obj) return
  obj.userData.oshKind = kind
  const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
  mats.forEach((m) => { if (m) m.userData.oshKind = kind })
}
