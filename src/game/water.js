/**
 * ============================================================
 *  奇幻岛屿 · 水体渲染
 *  热带浅海海面着色器（浅滩青绿 → 深海蓝绿渐变、菲涅尔天空反射、
 *  日光碎钻高光、浪峰/岸边泡沫）+ 海底沙地与水下焦散
 * ============================================================
 */
import * as THREE from 'three'
import { OCEAN, SEA, ISLAND } from './config.js'
import { makeSandTexture } from './utils.js'

/* ------------------------------------------------------------
 *  波浪公式：JS 与 GLSL 必须完全一致，船的浮力才不会“浮在浪上”
 * ---------------------------------------------------------- */
/** 风暴（海啸）等级 0~1：由 ocean.setStorm 驱动，海浪随之翻滚 */
let stormK = 0
export function setStormK(v) { stormK = Math.max(0, Math.min(1, v)) }
export function getStormK() { return stormK }

/** 平时的小涌浪 */
function waveBase(x, z, t) {
  return (
    Math.sin(x * 0.30 + t * 1.15) * 0.55 +
    Math.sin(z * 0.24 - t * 0.95 + 1.7) * 0.42 +
    Math.sin((x + z) * 0.42 + t * 1.5) * 0.26 +
    Math.sin(x * 0.66 - z * 0.48 + t * 2.0) * 0.16 +
    Math.sin(x * 0.14 + z * 0.17 + t * 0.55) * 0.35
  )
}

/**
 * 风暴 / 海啸的浪。
 * 关键是「周期」：原来角频率给到 2.6~7.0 rad/s（周期 0.9~2.4s），
 * 这种短周期的碎浪会把船按在水面上高频上下抖，看起来像电梯在跳。
 * 现在主涌浪周期 6.6s、次浪 4.6s，只剩很小的碎浪，船跟着长涌浪缓缓起伏，
 * 表现出来就是「左右摇晃」而不是「上下跳」。
 */
function waveStorm(x, z, t) {
  return (
    Math.sin(x * 0.11 + z * 0.07 - t * 0.95) * 4.15 +   // λ≈57m  T≈6.6s 主涌浪
    Math.sin(x * 0.23 - z * 0.31 + t * 1.35) * 2.35 +   // λ≈27m  T≈4.6s
    Math.sin(x * 0.55 + z * 0.49 - t * 2.05) * 1.85 +   // λ≈11m  T≈3.1s 陡浪（看得出「浪头」）
    Math.sin(z * 0.62 - t * 1.75 + 0.8) * 1.25 +        // 横向短浪：船被从侧面顶
    Math.sin((x - z) * 0.87 + t * 2.9) * 0.45           // 碎浪
  )
}

function waveSum(x, z, t) {
  return waveBase(x, z, t) * (1 + stormK * 0.45) + waveStorm(x, z, t) * stormK
}

/* ------------------------------------------------------------
 *  近岸压浪（shoreGate）
 *  岛上的沙滩圆盘只比海面高 0.14m（见 ocean.js 的 beach 网格），
 *  而浪只要抬起 0.2m 就能漫过沙滩。
 *  以前海面顶点根本没被抬起来（旧的 pos.y 无效位移 bug），
 *  所以「浪会漫上岛」这件事一直没暴露；顶点位移修好之后浪有了
 *  真实的 0.68m（平日）～3.9m（海啸）高度，海水就流到岛上了。
 *
 *  解法：岛的半径以内把浪高压到 0（水面回到 seaLevel，低于沙滩），
 *  再由 1.0R 到 1.9R 平滑恢复 —— 这一圈本来就是浅滩碎浪带，
 *  浪从外海涌进来逐渐碎掉，反而比「一堵水墙顶到岸边」更合理。
 *
 *  JS 与 GLSL 必须用同一套公式：顶点抬多高、船就浮多高，
 *  否则船贴着岛停泊时会浮在空中或者陷进水里。
 * ---------------------------------------------------------- */
let shoreIslands = [{ x: ISLAND.x, z: ISLAND.z, r: ISLAND.beachRadius }, null]

function smoothstepJS(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** 0 = 岛内（水面压平）/ 1 = 外海（浪高全额） */
function shoreGate(x, z) {
  let g = 1
  for (let i = 0; i < shoreIslands.length; i++) {
    const s = shoreIslands[i]
    if (!s) continue
    const d = Math.hypot(x - s.x, z - s.z)
    g *= smoothstepJS(s.r, s.r * 1.9, d)
  }
  return g
}

/** 查询海面高度（船体浮沉 / 尾迹判定共用）；风暴时浪更高 */
export function getWaveHeight(x, z, t) {
  return waveSum(x, z, t) * OCEAN.waveAmp * shoreGate(x, z)
}

/* ------------------------------------------------------------
 *  船体剪裁：海面 / 尾迹泡沫都要在「船壳投影」范围内挖掉，
 *  否则浪和尾迹会直接画在船舱里。轮廓公式与 boat.js 的
 *  halfWidthAt 完全一致（尖船头 + 方船尾），改船型时要一起改。
 *  uniforms 由 setBoatState 喂（尾迹材质共享同一组对象）。
 * ---------------------------------------------------------- */
export const BOAT_CUT_GLSL = /* glsl */ `
  uniform vec2 uBoatPos;
  uniform vec2 uBoatRot;
  uniform vec2 uBoatHalf;
  uniform float uBoatProfile;

  /** 世界坐标 xz 是否落在船体投影内 */
  bool inBoatFootprint(vec2 wxz) {
    vec2 bq = wxz - uBoatPos;
    vec2 bl = vec2(
      bq.x * uBoatRot.y - bq.y * uBoatRot.x,
      bq.x * uBoatRot.x + bq.y * uBoatRot.y
    );
    if (abs(bl.y) >= uBoatHalf.y) return false;
    // t：0 = 船头（细长尖梢），1 = 船尾（方尾）
    float ct = clamp(0.5 - bl.y / (uBoatHalf.y * 2.0), 0.0, 1.0);
    float bowF = pow(sin(min(1.0, ct * 2.15) * 1.5707963), 1.18);
    float sternF = 1.0 - 0.32 * pow(max(0.0, (ct - 0.60) / 0.40), 1.55);
    return abs(bl.x) < uBoatHalf.x * bowF * sternF * uBoatProfile;
  }
`

const GLSL_NOISE = /* glsl */ `
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float fbm2(vec2 p) {
    return vnoise(p) * 0.65 + vnoise(p * 2.03 + 11.7) * 0.35;
  }
`

/* ============================================================
 *  海面
 * ========================================================== */
export function createSea(scene) {
  const uniforms = {
    uTime: { value: 0 },
    uAmp: { value: OCEAN.waveAmp },
    uDeep: { value: new THREE.Color(SEA.deep) },
    uMid: { value: new THREE.Color(SEA.mid) },
    uShallow: { value: new THREE.Color(SEA.shallow) },
    uFoam: { value: new THREE.Color(SEA.foam) },
    uSky: { value: new THREE.Color('#1d7ba8') },
    uHorizon: { value: new THREE.Color(SEA.horizon) },
    uSunDir: { value: new THREE.Vector3(0.1, 1, 0.25).normalize() },
    uSunColor: { value: new THREE.Color('#fff6dd') },
    uLight: { value: 1 },
    uCamPos: { value: new THREE.Vector3(0, 8, 0) },
    uIsland: { value: new THREE.Vector3(ISLAND.x, ISLAND.z, ISLAND.beachRadius) },
    uIsland2: { value: new THREE.Vector3(99999, 99999, 36) },
    // 船体剪裁：海面是一整块平面，不做剪裁的话浪会“灌进”船舱
    // uBoatHalf = (半宽, 半长)，按船体真实尺寸传，剪裁形状与船壳轮廓一致
    uBoatPos: { value: new THREE.Vector2(0, 0) },
    uBoatRot: { value: new THREE.Vector2(0, 1) },   // (sin yaw, cos yaw)
    uBoatHalf: { value: new THREE.Vector2(0.70, 2.60) },
    uBoatProfile: { value: 0.95 },                  // 剪裁宽度系数（贴船壳内壁）
    // 风暴（海啸）：0 晴 / 1 末日级风暴
    uStorm: { value: 0 },
  }

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uAmp;
      uniform float uStorm;
      uniform vec3 uIsland;
      uniform vec3 uIsland2;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      varying float vWave;

      /* 近岸压浪：与 JS 的 shoreGate 完全一致（1.0R → 1.9R 平滑恢复）。
       * 不做的话，浪峰直接从比海面只高 0.14m 的沙滩上漫过去。 */
      float shoreGate(vec2 p) {
        float g = smoothstep(uIsland.z, uIsland.z * 1.9, length(p - uIsland.xy));
        if (uIsland2.x < 90000.0) {
          g *= smoothstep(uIsland2.z, uIsland2.z * 1.9, length(p - uIsland2.xy));
        }
        return g;
      }

      float waveBase(vec2 p, float t) {
        float h = 0.0;
        h += sin(p.x * 0.30 + t * 1.15) * 0.55;
        h += sin(p.y * 0.24 - t * 0.95 + 1.7) * 0.42;
        h += sin((p.x + p.y) * 0.42 + t * 1.5) * 0.26;
        h += sin(p.x * 0.66 - p.y * 0.48 + t * 2.0) * 0.16;
        h += sin(p.x * 0.14 + p.y * 0.17 + t * 0.55) * 0.35;
        return h;
      }

      // 风暴浪（与 JS waveStorm 保持一致）：长周期涌浪，船才会「摇」而不是「跳」
      float waveStorm(vec2 p, float t) {
        return sin(p.x * 0.11 + p.y * 0.07 - t * 0.95) * 4.15
             + sin(p.x * 0.23 - p.y * 0.31 + t * 1.35) * 2.35
             + sin(p.x * 0.55 + p.y * 0.49 - t * 2.05) * 1.85
             + sin(p.y * 0.62 - t * 1.75 + 0.8) * 1.25
             + sin((p.x - p.y) * 0.87 + t * 2.9) * 0.45;
      }

      float wave(vec2 p, float t) {
        return waveBase(p, t) * (1.0 + uStorm * 0.45) + waveStorm(p, t) * uStorm;
      }

      void main() {
        /* 海面是一张绕 X 轴 -90° 铺开的平面：局部 +y 其实是世界的 -z。
         * 旧写法 pos.y += h 等于把浪「横着推」，水面永远是一张平板，
         * 只有法线在假装起伏——船在浪上浮沉，水却纹丝不动，
         * 海啸时看起来就像船在原地抽风。
         * 改成在世界空间直接把顶点抬起来（wp.y += h），
         * 浪才是真的有高度，船也才是真的被水托着走。 */
        vec4 wp = modelMatrix * vec4(position, 1.0);
        // gate：岛的半径内浪高压到 0，浅滩外平滑恢复
        float gate = shoreGate(wp.xz);
        float h = wave(wp.xz, uTime) * gate;
        vWave = h;
        wp.y += h * uAmp;

        /* 法线用「同一份 wave 差分 × 同一个 gate」：
         * 相当于把整片水按 gate 垂直压扁，坡度等比缩小。
         * 千万别在差分里再调 4 次 shoreGate —— 48 万顶点 × 5 次 sqrt 是
         * 顶点着色器里最贵的一行，画面完全看不出区别，帧率却要掉一截。 */
        float eps = 0.75;
        float hx = (wave(wp.xz + vec2(eps, 0.0), uTime) - wave(wp.xz - vec2(eps, 0.0), uTime)) * gate / (2.0 * eps);
        float hz = (wave(wp.xz + vec2(0.0, eps), uTime) - wave(wp.xz - vec2(0.0, eps), uTime)) * gate / (2.0 * eps);
        // hx/hz 已经是世界坐标下的坡度，法线直接在世界空间里给，不要再乘 modelMatrix
        vNormalW = normalize(vec3(-hx * uAmp, 1.0, -hz * uAmp));
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uLight;
      uniform vec3 uDeep;
      uniform vec3 uMid;
      uniform vec3 uShallow;
      uniform vec3 uFoam;
      uniform vec3 uSky;
      uniform vec3 uHorizon;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uCamPos;
      uniform vec3 uIsland;
      uniform vec3 uIsland2;
      uniform float uStorm;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      varying float vWave;

      ${GLSL_NOISE}
      ${BOAT_CUT_GLSL}

      void main() {
        // ---- 船舱位置直接 discard，避免海浪穿进船体内部 ----
        // 挖洞形状必须贴着船壳轮廓：做成椭圆的话，船头船尾（超出半长的地方）
        // 会漏出一片水面；把椭圆放大又会在船侧露出一圈黑环（水面被挖空，
        // 直接看到海底）。轮廓公式见 BOAT_CUT_GLSL。
        if (inBoatFootprint(vWorldPos.xz)) discard;

        vec3 N = normalize(vNormalW);
        vec3 dv = uCamPos - vWorldPos;
        vec3 V = dv / max(length(dv), 1e-4);

        /* ---- 细碎涟漪：两层滚动噪声扰动法线 ---- */
        vec2 p1 = vWorldPos.xz * 0.42 + vec2(uTime * 0.32, uTime * 0.18);
        vec2 p2 = vWorldPos.xz * 1.15 - vec2(uTime * 0.26, uTime * 0.37);
        float e = 0.28;
        float n1 = fbm2(p1);
        float n1x = fbm2(p1 + vec2(e, 0.0)) - n1;
        float n1z = fbm2(p1 + vec2(0.0, e)) - n1;
        float n2 = fbm2(p2);
        float n2x = fbm2(p2 + vec2(e, 0.0)) - n2;
        float n2z = fbm2(p2 + vec2(0.0, e)) - n2;
        N = normalize(vec3(
          N.x + (n1x * 1.35 + n2x * 0.85) * 2.2,
          N.y,
          N.z + (n1z * 1.35 + n2z * 0.85) * 2.2
        ));

        /* ---- 水深：岛周浅滩 → 外海深水 ---- */
        float dCam = length(uCamPos.xz - vWorldPos.xz);
        float dIslA = length(vWorldPos.xz - uIsland.xy);
        float dIslB = length(vWorldPos.xz - uIsland2.xy);
        float dIsl = min(dIslA, dIslB);
        float islR = dIslA < dIslB ? uIsland.z : uIsland2.z;
        float shoal = 1.0 - smoothstep(islR * 0.55, islR * 2.7, dIsl);
        float depthVar = fbm2(vWorldPos.xz * 0.0035 + vec2(uTime * 0.008, 0.0));
        float shallowK = clamp(shoal * 1.12 + depthVar * 0.16 - 0.05, 0.0, 1.0);

        /* 水体三段色。
         * 真实热带海的颜色主要由「看穿多厚的水」决定：
         * 近处俯视 → 薄 → 翡翠青绿；远处掠射 → 厚 → 深藏青。
         * 因此用 距离 + 掠射角 合成 deepK，而不是只按离岛远近。 */
        float farK = smoothstep(10.0, 125.0, dCam);
        float deepK = clamp(farK * 1.10 + (1.0 - shallowK) * 0.26, 0.0, 1.0);
        vec3 body = mix(uShallow, uMid, smoothstep(0.02, 0.60, deepK));
        body = mix(body, uDeep, smoothstep(0.52, 1.0, deepK));
        // 风暴：海水变成铅灰墨绿，泥沙翻起，天光反射被乌云吃掉
        body = mix(body, uDeep * 0.46, uStorm * 0.62);

        // 波谷压暗：让水面有体积起伏，而不是一张均匀色纸
        float trough = smoothstep(0.55, -1.10, vWave);
        body = mix(body, uDeep * 0.74, trough * 0.30);
        // 细碎明暗：俯视时也看得出水在动（否则整片海就是一层渐变色）
        float rippleShade = fbm2(vWorldPos.xz * 0.85 + vec2(uTime * 0.22, -uTime * 0.18));
        body *= 0.93 + 0.15 * rippleShade;

        /* ---- 天空反射 + 菲涅尔 ---- */
        vec3 R = reflect(-V, N);
        float ry = clamp(R.y, 0.0, 1.0);
        // 反射取「海水的蓝」而不是地平线的白：否则整片远海会被洗成奶白色
        vec3 skyRefl = mix(uMid, uSky, pow(ry, 0.45)) * (1.0 - uStorm * 0.55);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 4.0);
        vec3 col = mix(body, skyRefl, clamp(fres * 0.26, 0.0, 0.32));

        /* ---- 浪峰透光（次表面散射感） ---- */
        col += uShallow * 0.10 * smoothstep(0.75, 1.6, vWave);

        /* ---- 阳光碎钻高光 + 阳光带 ---- */
        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 300.0);
        // 太阳在水面的「金光带」：视线与太阳方位越对齐越亮
        vec2 vh = normalize(vec2(V.x, V.z) + vec2(1e-5));
        vec2 lh = normalize(vec2(-L.x, -L.z) + vec2(1e-5));
        float sunPath = pow(max(dot(vh, lh), 0.0), 6.0);
        float glint = pow(fbm2(vWorldPos.xz * 1.6 + vec2(uTime * 0.55, -uTime * 0.42)), 6.0);
        // 窄高光外再铺一层随波面起伏的柔光，远处渐渐合成光带。
        float shimmer = pow(clamp(dot(N, H), 0.0, 1.0), 42.0);
        float farBlend = smoothstep(16.0, 110.0, dCam);
        float sunSheen = mix(spec * 1.18, shimmer * 0.32, farBlend);
        col += uSunColor * (sunSheen + shimmer * (0.09 + 0.18 * rippleShade)) * uLight * (1.0 - 0.78 * uStorm);
        col += vec3(0.006, 0.065, 0.045) * shallowK * (1.0 - fres) * uLight;
        col += uSunColor * glint * (0.05 + 0.42 * sunPath) * uLight;

        /* ---- 风暴终极压色：铅灰墨绿盖掉一切浅水亮色 ----
         * 必须放在泡沫之前。旧版放在最后，等于往刚画好的白沫上
         * 又糊了一层 78% 的墨绿 → 海啸时岸边那条拍岸浪线直接消失，
         * 只剩一片死灰的水面。 */
        col = mix(col, uDeep * 0.40 + uFoam * 0.12, uStorm * 0.78);

        /* ---- 泡沫：浪峰 + 岸边拍浪 ----
         * 旧版 crest 阈值太低，vWave 一动就整片刷白沫，
         * 那层「奶白色雾」其实是泡沫而不是水色，也是画面发灰的主因。 */
        float crestNoise = fbm2(vWorldPos.xz * 1.55 + vec2(uTime * 0.33, -uTime * 0.27));
        // 风暴时白沫阈值大幅降低：浪尖到处炸白花
        //（浪幅调高后阈值同步上调，否则整片海面会糊成一片白）
        float crest = smoothstep(1.78 - uStorm * 1.12, 2.12, vWave)
                    * smoothstep(0.42, 0.92, crestNoise);

        /* ---- 拍岸浪：一条条白浪线从外海推向沙滩 ----
         * 旧参数是「空间 1.45/m、时间 5.5rad/s」——3.6m 宽的窄带里塞进
         * 1.6 个波长，还每 1.1 秒闪一次，岸边就变成一圈白沫在高频抽搐，
         * 既卡顿又夸张。而且相位是 -uTime，浪线其实在往海里退。
         * 现在：波长约 18m、周期 5~9s、相位 +uTime（向岸推进），
         * 并且不限在一条窄带里——从岸边到 1.9R 能看到 3 条左右的白浪线，
         * 越靠岸越密，才像真的拍岸浪而不是一条发光的白边。 */
        float nearShore = 1.0 - smoothstep(islR * 0.88, islR * 1.65, dIsl);
        float phase = dIsl * 0.80 + uTime * (0.85 + uStorm * 0.45)
                    + fbm2(vWorldPos.xz * 0.30) * 0.6;
        float surge = sin(phase) * 0.5 + 0.5;
        /* 只保留峰值附近的一小段：smoothstep 比 pow 更好控宽度，
         * 波峰两侧 1~2m 之外直接归零，浪线才不会糊成一条几米宽的白带。 */
        surge = smoothstep(0.60, 0.97, surge);
        float shore = nearShore * surge;
        // 白沫要有断续的纹理，否则就是一条刷白的塑料带
        shore *= 0.30 + 0.70 * fbm2(vWorldPos.xz * 0.55 + uTime * 0.10);
        // 风暴只是让浪线快一点、亮一点，不该变成一条全白的荧光带
        float foam = clamp(crest * (0.42 + uStorm * 0.36) + shore * (1.05 + uStorm * 0.25), 0.0, 1.0);
        col = mix(col, uFoam, foam * (0.42 + uStorm * 0.12));

        /* ---- 远处融入天际 ---- */
        // 空气透视：用「视线仰角」而不是距离来决定远处水色
        // —— 在平面海面上，视线越接近水平 → 越远 → 越该被海面水汽吞掉。
        // 这样海天交界处水色一定会收敛到 uHorizon，不会留一条深藏青硬边。
        float haze = pow(1.0 - clamp(V.y, 0.0, 1.0), 22.0);
        haze = clamp(haze * 1.05 + smoothstep(340.0, 900.0, dCam) * 0.45, 0.0, 0.70);
        col = mix(col, uHorizon, haze);

        /* ---- 风暴压暗 ----
         * 乌云把太阳遮掉了大半，海面不该还是一片亮青色。
         * 压 38% 足够让它「阴沉」，又不至于看不清船和浪。 */
        col *= 1.0 - uStorm * 0.38;

        /* ---- 透明度 ----
         * 只在船周围留一圈「清水窗」，玩家的鱼群看得见；
         * 往外 40 米左右迅速收敛成不透明的真正海面。
         * 这样既有捕捞所需的可见度，又不会让海底一直透到海平线。
         *
         * 例外：岛周浅滩水本来就薄（0.5~3m），即使离镜头很远
         * 也应该看得见底下的彩色礁盘 —— 否则水下花园等于白种。 */
        float nearA = mix(0.56, 0.72, smoothstep(0.0, 0.85, shallowK));
        // 风暴：近岸清水窗也被翻起的泥沙填满，整片海浑浊化。
        // 0.42 是「看得出来是水」的上限：再透就会把海底珊瑚画出来，
        // 狂风巨浪里还能一眼看穿水底，观感立刻就散了。
        nearA = clamp(nearA + uStorm * 0.42, 0.0, 0.96);
        float alpha = mix(nearA, 0.99, smoothstep(10.0, 90.0, dCam));
        // 岛周 ~90m 的浅水台地：把距离带来的不透明拉回到半透（风暴时失效：泥沙翻起全浑浊）
        float shelf = 1.0 - smoothstep(islR * 2.1, islR * 3.15, dIsl);
        alpha = mix(alpha, 0.50, shelf * 0.88 * (1.0 - uStorm * 0.85));
        alpha = max(alpha, fres * 0.58);
        alpha = clamp(alpha + foam * 0.6, 0.05, 1.0);

        gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(3.0)), clamp(alpha, 0.0, 1.0));
      }
    `,
  })

  /* 网格密度很关键：1900m 的海面用 240 段 → 每格 7.9m，
   * 11m 的陡浪连两个格子都占不到，顶点根本抬不起来，
   * 画面里就只剩法线噪声在「假装有浪」。加到 480 段（3.9m/格）
   * 之后近处的浪头才有真正的高度，海啸时才能看到浪从船边滚过去。 */
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(OCEAN.seaSize, OCEAN.seaSize, 480, 480), material)
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = OCEAN.seaLevel
  mesh.renderOrder = 10
  mesh.frustumCulled = false
  scene.add(mesh)

  return {
    mesh,
    material,
    uniforms,
    /** 船体剪裁用的同一组 uniform（尾迹泡沫等透明贴片共享，自动跟随船位） */
    boatCut: {
      uBoatPos: uniforms.uBoatPos,
      uBoatRot: uniforms.uBoatRot,
      uBoatHalf: uniforms.uBoatHalf,
      uBoatProfile: uniforms.uBoatProfile,
    },
    setCameraPos(p) {
      uniforms.uCamPos.value.copy(p)
    },
    setBoatState(x, z, yaw, halfW = 0.70, halfL = 2.60) {
      uniforms.uBoatPos.value.set(x, z)
      uniforms.uBoatRot.value.set(Math.sin(yaw), Math.cos(yaw))
      uniforms.uBoatHalf.value.set(halfW, halfL)
    },
    update(t, sunDir, sunColor, light) {
      uniforms.uTime.value = t
      if (sunDir) uniforms.uSunDir.value.copy(sunDir)
      if (sunColor) uniforms.uSunColor.value.copy(sunColor)
      if (light !== undefined) uniforms.uLight.value = light
    },
    /** 第二座岛（家）的位置，让岛周也有浅滩与拍岸浪 */
    setIsland2(x, z, r) {
      uniforms.uIsland2.value.set(x, z, r)
      shoreIslands[1] = { x, z, r }
    },
    /**
     * 昼夜：k = 0 白天 → 1 深夜
     * 水体整体压暗、加深，但保持可辨识的蓝绿层次（夜里也要能看清海面）
     */
    setNight(k) {
      const t = Math.max(0, Math.min(1, k))
      const nightDeep = new THREE.Color('#061a2c')
      const nightMid = new THREE.Color('#0a3048')
      const nightShallow = new THREE.Color('#12505e')
      const nightSky = new THREE.Color('#0d2340')
      const nightHorizon = new THREE.Color('#28425f')
      uniforms.uDeep.value.set(SEA.deep).lerp(nightDeep, t)
      uniforms.uMid.value.set(SEA.mid).lerp(nightMid, t)
      uniforms.uShallow.value.set(SEA.shallow).lerp(nightShallow, t)
      uniforms.uSky.value.set('#1d7ba8').lerp(nightSky, t)
      uniforms.uHorizon.value.set(SEA.horizon).lerp(nightHorizon, t)
      uniforms.uFoam.value.set(SEA.foam).lerp(new THREE.Color('#3d5a68'), t)
    },
  }
}

/* ============================================================
 *  海底沙地材质（沙纹 + 水下焦散 + 远处沉入深水）
 * ========================================================== */
export function createSeabedMaterial() {
  const sandTex = makeSandTexture(1, 512)
  sandTex.wrapS = sandTex.wrapT = THREE.RepeatWrapping

  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSand: { value: sandTex },
      uCamPos: { value: new THREE.Vector3() },
      uLight: { value: 1 },
      uCaustic: { value: new THREE.Color(SEA.caustic) },
      uDeep: { value: new THREE.Color(SEA.deep) },
      uIsland: { value: new THREE.Vector3(ISLAND.x, ISLAND.z, ISLAND.beachRadius) },
    uIsland2: { value: new THREE.Vector3(99999, 99999, 36) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uLight;
      uniform sampler2D uSand;
      uniform vec3 uCamPos;
      uniform vec3 uCaustic;
      uniform vec3 uDeep;
      uniform vec3 uIsland;
      uniform vec3 uIsland2;
      varying vec3 vWorldPos;

      ${GLSL_NOISE}

      // 水下焦散：两层扭曲正弦网格 → 细窄的亮光带（严格输出 0..1）
      // 旧版用 1/length() 的经典写法，分母趋近 0 时会产生数百倍的极值，
      // 被 clamp 到 8 之后整片沙底变成纯白 —— 这才是画面「奶白/发灰」的真正来源。
      float caustics(vec2 p, float time) {
        float t = time * 0.45;
        vec2 q = p + vec2(
          sin(p.y * 1.60 + t * 1.10) * 0.62,
          cos(p.x * 1.45 - t * 0.90) * 0.62
        );
        float a = sin(q.x * 2.35 + t * 0.70) * sin(q.y * 2.15 - t * 0.60);
        a = pow(clamp(abs(a), 0.0, 1.0), 6.0);

        vec2 r = q * 1.85 + vec2(cos(t * 0.8), sin(t * 0.7));
        float b = sin(r.y * 2.60 - t * 1.30) * sin(r.x * 2.40 + t * 1.00);
        b = pow(clamp(abs(b), 0.0, 1.0), 8.0);

        return clamp(a * 0.85 + b * 0.5, 0.0, 1.0);
      }

      void main() {
        // 沙底：世界坐标平铺，避免出现拉伸
        vec3 sand = texture2D(uSand, vWorldPos.xz * 0.028).rgb;
        sand *= 0.96 + 0.10 * texture2D(uSand, vWorldPos.xz * 0.11).r;

        // 水流沙纹
        float ripple = sin(vWorldPos.x * 0.9 + sin(vWorldPos.z * 0.22) * 2.2);
        sand *= 0.92 + 0.16 * (ripple * 0.5 + 0.5);

        // 水下吸收：红光最先被海水吃掉，沙底自然偏青绿；越深越明显
        float dIslA2 = length(vWorldPos.xz - uIsland.xy);
        float dIslB2 = length(vWorldPos.xz - uIsland2.xy);
        float dIsl = min(dIslA2, dIslB2);
        float islR2 = dIslA2 < dIslB2 ? uIsland.z : uIsland2.z;
        float shallowK = 1.0 - smoothstep(islR2 * 0.55, islR2 * 2.9, dIsl);
        // 浅滩仍保留明亮的沙色，外海要明显压深，否则整片水下发白发灰、鱼群看不清
        vec3 absorb = mix(vec3(0.10, 0.34, 0.44), vec3(0.74, 0.90, 0.90), shallowK);
        sand *= absorb;
        sand *= mix(0.24, 0.70, shallowK);   // 整体压暗：水下应是有颜色的，不是白沙滩

        // 焦散光带（浅水更亮；远处淡出，避免摩尔纹闪烁）
        float dCam = length(uCamPos.xz - vWorldPos.xz);
        float causFade = 1.0 - smoothstep(30.0, 120.0, dCam);
        float caus = caustics(vWorldPos.xz * 0.5, uTime) * causFade;
        vec3 col = sand;
        col += uCaustic * caus * (0.055 + 0.13 * shallowK) * uLight;
        col += uCaustic * caus * caus * 0.03 * uLight;   // 亮带核心更锐一点

        // 贝壳反光点（只在近处）
        float sparkle = pow(vnoise(vWorldPos.xz * 6.0 + uTime * 0.05), 24.0) * causFade;
        col += vec3(1.0, 0.98, 0.90) * sparkle * 0.10;

        // 远处沉入深水（水下能见度衰减）
        vec3 abyss = uDeep * 0.42;
        col = mix(col, abyss, smoothstep(38.0, 210.0, dCam) * 0.97);

        // 限幅：杜绝 Inf/NaN 流入后期（Bloom 会把单个坏像素扩散成整屏白）
        gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(2.0)), 1.0);
      }
    `,
  })
}

/* ============================================================
 *  浅滩沙洲（岛周水下斜坡，让近岸海水呈现透亮青绿）
 * ========================================================== */
export function createShoal(material, coastScale = null) {
  /* 从海底缓缓升到沙滩边缘的圆台，形成自然的水下浅滩。
   *
   * 两个关键点（之前踩过的坑）：
   * 1) 顶面必须沉到水线以下。旧版顶部在 y=+0.05，比海面还高 5cm，
   *    等于在岛外面套了一圈露出水面的沙色环 —— 就是玩家看到的「黄边」。
   * 2) 顶部半径要略小于沙滩，并且按同一条海岸线曲线变形（coastScale）。
   *    沙滩边缘的扰动幅度有 ±17%，而圆台是标准圆，
   *    两者错开的地方就会漏出深水，看起来像「黄边和小岛之间夹着一圈海水」。
   *    跟着海岸线一起扭，浅滩就完全藏在沙滩底下，只剩水下那层浅水色。 */
  const topY = -0.32
  const topR = ISLAND.beachRadius * 0.97
  const geo = new THREE.CylinderGeometry(
    topR,
    ISLAND.shoalRadius,
    topY - OCEAN.floorDepth,
    96, 3,
    false                       // 带顶盖：否则俯视会顺着开口看穿到海底
  )
  if (coastScale) {
    const pos = geo.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i)
      const r = Math.sqrt(x * x + z * z)
      if (r < 1e-4) continue
      const k = coastScale(Math.atan2(z, x))
      pos.setX(i, x * k)
      pos.setZ(i, z * k)
    }
    pos.needsUpdate = true
    geo.computeVertexNormals()
  }
  const mesh = new THREE.Mesh(geo, material)
  mesh.position.set(ISLAND.x, (topY + OCEAN.floorDepth) / 2, ISLAND.z)
  return mesh
}
