/**
 * ============================================================
 *  人鱼王国 · 专属物体着色器（kingdomShaders.js）
 * ------------------------------------------------------------
 *  和主世界的 objectShaders.js 同一套思路：不换材质、不改配色，
 *  用 onBeforeCompile 往 MeshStandardMaterial 里注入 GLSL，
 *  保留 PBR 光照 / 阴影 / 色调映射，只叠加「材质语义」的细节。
 *
 *  用到的图形学公式：
 *    1. 薄膜干涉近似：I = 0.5 + 0.5·cos(φ0 + k·F)，用菲涅尔项当相位
 *       → 珍珠、贝壳的虹彩（物理上就是薄膜厚度差带来的波长相关干涉）
 *    2. Schlick 菲涅尔：F = F0 + (1-F0)(1-N·V)^5
 *    3. 世界空间哈希噪声：做颗粒 / 孔隙 / 金饰的磨砂起伏
 *    4. 各向异性高光：沿切线方向拉长的高光带（金饰、鳞片）
 *    5. 焦散：两组不同速度的 fbm 相乘再做 smoothstep → 网状光斑，
 *       叠在建筑与沙床上，水下才有「光在水里折」的感觉
 *    6. 基于实例矩阵的相位哈希：每颗珠宝的闪烁相位不同，不会整片同步
 * ============================================================
 */
import * as THREE from 'three'

/** 所有王国材质共享同一个时间 uniform，每帧只改一次 */
const U = { uKTime: { value: 0 } }
const patched = new Set()

const COMMON = /* glsl */ `
uniform float uKTime;
varying vec3 vKW;
varying vec3 vKWN;

float kHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float kNoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(kHash(i), kHash(i + vec2(1,0)), f.x),
             mix(kHash(i + vec2(0,1)), kHash(i + vec2(1,1)), f.x), f.y);
}
float kFbm(vec2 p){
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++){ v += a * kNoise(p); p *= 2.03; a *= 0.5; }
  return v;
}
/* 水下焦散：两张不同速度的噪声相乘，边缘用 smoothstep 提亮成网 */
float kCaustic(vec2 p, float t){
  float a = kFbm(p * 0.10 + vec2(t * 0.045, t * 0.031));
  float b = kFbm(p * 0.13 - vec2(t * 0.034, t * 0.041));
  return smoothstep(0.10, 0.30, a * b);
}
`

/** 每种材质的片元片段（都围绕 1.0 摆动，不改变整体色调） */
const KIND_FRAG = {
  /* 珍珠 / 贝壳白墙：虹彩 + 珍珠层颗粒 + 菲涅尔亮边 */
  pearl: /* glsl */ `
    {
      vec3 N = normalize(vKWN);
      vec3 V = normalize(cameraPosition - vKW);
      float ndv = clamp(dot(N, V), 0.0, 1.0);
      float fres = pow(1.0 - ndv, 2.2);
      // 薄膜干涉：相位随视角推进，产生「一转就变色」的珠光
      vec3 film = 0.5 + 0.5 * cos(vec3(0.0, 2.094, 4.188) + fres * 7.5 + vKW.y * 0.25);
      diffuseColor.rgb *= mix(vec3(1.0), film * 1.45, 0.16 + 0.26 * fres);
      // 珍珠层的细密颗粒
      float g = kNoise(vKW.xz * 13.0 + vKW.y * 9.0);
      diffuseColor.rgb *= 0.93 + 0.12 * g;
      // 边缘提亮：水下物体边缘被水「包」住的那圈光
      diffuseColor.rgb += diffuseColor.rgb * 0.22 * fres;
    }
  `,
  /* 黄金 / 金饰：各向异性高光带 + 磨砂闪点 */
  gold: /* glsl */ `
    {
      vec3 N = normalize(vKWN);
      vec3 V = normalize(cameraPosition - vKW);
      float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
      // 沿世界竖直方向拉长的镜面带（金饰是拉丝/錾刻的，高光不是圆点）
      float band = pow(max(0.0, dot(N, normalize(vec3(0.0, 1.0, 0.25)))), 3.0);
      diffuseColor.rgb *= 0.94 + 0.18 * band;
      // 磨砂闪点
      float sp = kNoise(vKW.xz * 28.0 + vKW.y * 20.0 + uKTime * 0.3);
      diffuseColor.rgb += diffuseColor.rgb * smoothstep(0.86, 0.98, sp) * 0.5;
      diffuseColor.rgb += vec3(0.35, 0.26, 0.10) * fres * 0.35;
    }
  `,
  /* 珊瑚 / 海葵：孔隙 + 边缘透光 */
  coral: /* glsl */ `
    {
      vec3 N = normalize(vKWN);
      vec3 V = normalize(cameraPosition - vKW);
      float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.4);
      float pore = kFbm(vKW.xz * 6.0 + vKW.y * 5.0);
      diffuseColor.rgb *= 0.92 + 0.14 * pore;
      // 珊瑚是半透的：边缘像被光从里面顶出来
      diffuseColor.rgb += diffuseColor.rgb * 0.30 * fres;
      float breath = 0.5 + 0.5 * sin(uKTime * 1.1 + vKW.x * 0.7 + vKW.z * 0.9);
      diffuseColor.rgb *= 0.97 + 0.06 * breath;
    }
  `,
  /* 石材 / 台基：水渍 + 细裂纹 */
  stone: /* glsl */ `
    {
      float n = kFbm(vKW.xz * 3.2 + vKW.y * 2.1);
      diffuseColor.rgb *= 0.90 + 0.18 * n;
      float crack = smoothstep(0.42, 0.48, abs(kNoise(vKW.xz * 1.4 + vKW.y * 3.0) - 0.5));
      diffuseColor.rgb *= 1.0 - 0.14 * crack;
    }
  `,
  /* 鱼：鳞片 + 虹彩 + 菲涅尔 */
  fish: /* glsl */ `
    {
      vec3 N = normalize(vKWN);
      vec3 V = normalize(cameraPosition - vKW);
      float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.2);
      vec2 g = vec2(vKW.x * 9.0 + vKW.z * 9.0, vKW.y * 16.0);
      vec2 f = fract(g) - 0.5;
      float d = abs(f.x) + abs(f.y) * 0.7;
      float scale = smoothstep(0.48, 0.34, d);
      diffuseColor.rgb *= 0.90 + 0.20 * scale;
      float iris = 0.5 + 0.5 * sin(vKW.y * 8.0 - uKTime * 2.0);
      diffuseColor.rgb += diffuseColor.rgb * 0.10 * iris * scale;
      diffuseColor.rgb += diffuseColor.rgb * 0.32 * fres;
    }
  `,
  /* 发光窗 / 宝珠：保持发光，叠一点呼吸 */
  glow: /* glsl */ `
    {
      float pulse = 0.88 + 0.12 * sin(uKTime * 1.7 + vKW.y * 0.6);
      totalEmissiveRadiance *= pulse;
    }
  `,
  /* 沙滩：沙纹 + 湿痕 */
  sand: /* glsl */ `
    {
      float ripple = sin(vKW.x * 2.2 + sin(vKW.z * 1.3) * 1.6) * 0.5 + 0.5;
      float grain = kFbm(vKW.xz * 4.0);
      diffuseColor.rgb *= 0.94 + 0.10 * ripple + 0.08 * grain;
      // 靠近水线（y 接近 0）压暗，做出湿润的沙
      float wet = smoothstep(0.9, 0.05, vKW.y);
      diffuseColor.rgb *= 1.0 - 0.22 * wet;
    }
  `,
}

/**
 * 给一个 MeshStandardMaterial 装上某类着色器
 * @param {THREE.MeshStandardMaterial} mat
 * @param {string} kind pearl | gold | coral | stone | fish | glow | sand | jewel
 */
export function patchKingdomMaterial(mat, kind) {
  if (!mat || patched.has(mat)) return mat
  patched.add(mat)
  const frag = KIND_FRAG[kind]
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uKTime = U.uKTime
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vKW;\nvarying vec3 vKWN;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        mat4 kModel = modelMatrix;
        #ifdef USE_INSTANCING
          kModel = modelMatrix * instanceMatrix;
        #endif
        vKW = (kModel * vec4(transformed, 1.0)).xyz;
        vKWN = normalize(mat3(kModel) * objectNormal);`
      )
    if (kind === 'fish') {
      shader.vertexShader = 'uniform float uKTime;\n' + shader.vertexShader.replace('mat4 kModel = modelMatrix;', `
        #ifdef USE_INSTANCING
          float tail = 1.0 - smoothstep(-0.56, 0.04, position.z);
          transformed.x += 0.095 * tail * sin(uKTime * 7.0 + position.z * 5.0 + instanceMatrix[3].y);
        #endif
        mat4 kModel = modelMatrix;`)
    }
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + COMMON)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + (frag || ''))

    // 焦散：建筑和礁石上叠一层缓慢游动的光斑（水下最重要的氛围之一）
    if (kind === 'pearl' || kind === 'stone' || kind === 'coral' || kind === 'sand') {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          float c = kCaustic(vKW.xz, uKTime);
          float up = clamp(normalize(vKWN).y, 0.0, 1.0);
          totalEmissiveRadiance += vec3(0.42, 0.86, 0.92) * c * up * 0.22;
        }`
      )
    }
  }
  mat.customProgramCacheKey = () => 'kingdom-' + kind
  mat.needsUpdate = true
  return mat
}

/**
 * 珠宝专用：实例化的每颗宝石相位不同 → 不会整片一起闪
 * 叠了菲涅尔边缘、色散边、闪光尖峰
 */
export function patchJewelMaterial(mat) {
  if (!mat || patched.has(mat)) return mat
  patched.add(mat)
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uKTime = U.uKTime
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vKW;\nvarying vec3 vKWN;\nvarying float vKSeed;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        mat4 kModel = modelMatrix;
        #ifdef USE_INSTANCING
          kModel = modelMatrix * instanceMatrix;
        #endif
        vKW = (kModel * vec4(transformed, 1.0)).xyz;
        vKWN = normalize(mat3(kModel) * objectNormal);
        #ifdef USE_INSTANCING
          vKSeed = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.71 + instanceMatrix[3].y * 0.13;
        #else
          vKSeed = 0.0;
        #endif`
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + COMMON + '\nvarying float vKSeed;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          // 刻面：用世界坐标的菱形网格做出「切面」的明暗跳变
          vec3 N = normalize(vKWN);
          vec3 V = normalize(cameraPosition - vKW);
          float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.0);
          vec2 g = vec2(vKW.x * 7.0, vKW.y * 7.0);
          vec2 f = abs(fract(g) - 0.5);
          float facet = smoothstep(0.46, 0.30, f.x + f.y);
          diffuseColor.rgb *= 0.82 + 0.36 * facet;
          // 色散边：边缘偏冷蓝，宝石才有「折光」感
          diffuseColor.rgb += vec3(0.25, 0.45, 0.75) * fres * 0.30;
        }`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          // 每颗宝石的闪烁相位由它的世界位置决定
          float tw = pow(0.5 + 0.5 * sin(uKTime * 2.6 + vKSeed * 11.0), 10.0);
          totalEmissiveRadiance *= 0.75 + 1.35 * tw;
        }`
      )
  }
  mat.customProgramCacheKey = () => 'kingdom-jewel'
  mat.needsUpdate = true
  return mat
}

/** 每帧推进时间 */
export function updateKingdomShaders(t) {
  U.uKTime.value = t
}
