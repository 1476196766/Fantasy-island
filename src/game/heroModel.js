/**
 * ============================================================
 *  玩家角色的外部模型（GLB + 外置贴图，FBX 备用）
 *  - 载入后返回 { root, mixer, action, size, box }
 *  - 由 boat.js 负责缩放、对齐脚底、挂到角色容器上
 *  - 动画只在岛上移动时播放；在船上保持静止姿态
 * ============================================================
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

/* 用 BASE_URL 拼接，避免作品被托管在子路径时 404 */
const MODEL_BASE = `${import.meta.env?.BASE_URL ?? './'}models/`

export const HERO_URL = `${MODEL_BASE}Running.glb`
export const HERO_FBX_URL = `${MODEL_BASE}Running.fbx`
/** 模型内嵌贴图的备份（内嵌解析失败时用），与 FBX 里的 BaseColor 同一张 */
export const HERO_TEX = `${MODEL_BASE}Textures/hero_basecolor.jpg`

/**
 * 人物贴图的渲染参数。
 * 原贴图是纯 albedo（浅蓝+白+肤色），直接丢进 ACES tone mapping 的场景里会掉饱和、
 * 暗部发灰，看起来「颜色太暗、不够鲜亮」。这里在材质里做一次提亮 + 提饱和。
 */
const LOOK = {
  lift: 0.23,     // 保留浅色头发和衣料的层次
  sat: 1.13,
  gain: 1.0,      // 整体增益
  contrast: 1.24, // 对比：藏青配饰压回深蓝，白布不糊成一片
  auLift: 0.08,   // 自发光垫底（用同一张贴图，避免背光面发黑）
  rim: 0.15,      // 边缘光强度（补一点体积感）
  rimTint: [0.55, 0.72, 1.0],
}

/** 站立姿势：上臂/前臂往外张多少（避免手插进蓬蓬裙） */
const IDLE = {
  armOut: 0.75,   // 上臂外张
  armFwd: 0.10,   // 上臂略微向前
  foreOut: 0.58,  // 前臂外张（手要落到裙摆最宽处之外）
  foreFwd: 0.12,  // 前臂略向前
}

/** 平躺姿势：手臂更贴近身体 */
const LIE = {
  armOut: 0.5,
  armFwd: 0.0,
  foreOut: 0.3,
  foreFwd: 0.05,
}

/**
 * 坐姿：大腿向前放平、小腿向下微收，双手自然放回身前。
 * 方向为模型自身坐标系（面向 +z，+y 向上，+x 为模型左侧）。
 */
const SIT_SPECS = [
  ['mixamorigLeftUpLeg', [0.22, -0.12, 1]],
  ['mixamorigLeftLeg', [0.02, -1, 0.16]],
  ['mixamorigLeftFoot', [0.02, -0.42, 1]],
  ['mixamorigRightUpLeg', [-0.22, -0.12, 1]],
  ['mixamorigRightLeg', [-0.02, -1, 0.16]],
  ['mixamorigRightFoot', [-0.02, -0.42, 1]],
  ['mixamorigLeftArm', [0.4, -0.88, 0.3]],
  ['mixamorigLeftForeArm', [-0.06, -0.38, 1]],
  ['mixamorigRightArm', [-0.4, -0.88, 0.3]],
  ['mixamorigRightForeArm', [0.06, -0.38, 1]],
]

/**
 * 按方向表摆姿势（与 buildIdlePose 同一套 aimBone 思路）：
 * 每根骨骼先把本地四元数恢复成绑定姿态，再让骨骼 +Y 指向目标方向。
 * 按父→子顺序处理，父骨骼转完后子骨骼再瞄准世界方向。
 */
function buildLimbPose(root, specs, resetAll) {
  root.updateMatrixWorld(true)
  const find = (n) => {
    let b = null
    root.traverse((o) => { if (o.isBone && o.name === n) b = o })
    return b
  }
  const items = []
  for (const [name, dir] of specs) {
    const b = find(name)
    if (b) items.push({ bone: b, bind: b.quaternion.clone(), dir: new THREE.Vector3(...dir).normalize() })
  }
  const apply = () => {
    resetAll()
    root.updateMatrixWorld(true)
    const qw = root.getWorldQuaternion(new THREE.Quaternion())
    for (const it of items) {
      it.bone.quaternion.copy(it.bind)
      root.updateMatrixWorld(true)
      aimBone(it.bone, it.dir.clone().applyQuaternion(qw))
      root.updateMatrixWorld(true)
    }
    root.updateMatrixWorld(true)
  }
  return { apply }
}

/** 所有人物材质共享的 look uniform，方便运行时调参 */
const lookUniforms = []
const rimUniforms = []
const heroMaterials = []

/** 把 bind pose 之外的骨骼轨道理一遍：去掉髋部位移的前进分量，避免人物自己跑出船 */
function stripRootMotion(clip) {
  if (!clip) return clip
  for (const track of clip.tracks) {
    if (!/\.position$/.test(track.name)) continue
    // 只处理骨架根部（Mixamo 的 Hips）：把 XZ 固定为首帧，Y 保留起伏
    const v = track.values
    if (v.length < 6) continue
    const x0 = v[0]
    const z0 = v[2]
    for (let i = 0; i < v.length; i += 3) {
      v[i] = x0
      v[i + 2] = z0
    }
  }
  return clip
}

/**
 * 让某根骨骼（+Y 为骨骼朝向）在世界空间里指向 targetDir。
 * 返回写回后的局部四元数。
 */
function aimBone(bone, targetDir) {
  if (!bone || !bone.parent) return null
  bone.updateWorldMatrix(true, false)
  const wq = bone.getWorldQuaternion(new THREE.Quaternion())
  const cur = new THREE.Vector3(0, 1, 0).applyQuaternion(wq).normalize()
  const tgt = targetDir.clone().normalize()
  const dq = new THREE.Quaternion().setFromUnitVectors(cur, tgt)
  const newWorld = dq.multiply(wq)
  const pq = bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert()
  bone.quaternion.copy(pq.multiply(newWorld))
  bone.updateMatrixWorld(true)
  return bone.quaternion.clone()
}

/**
 * 从 bind pose 做一个「站立」姿势：手臂从 A 字放下，但**往外撑开**。
 * bind 姿势手臂抬得很高；直接垂到身侧手会插进蓬蓬裙里（裙摆比胯宽），
 * 所以上臂/前臂都要往外带一点，让手掌落在裙子外侧。
 */
function buildIdlePose(root, cfg = IDLE) {
  root.updateMatrixWorld(true)
  const find = (n) => {
    let b = null
    root.traverse((o) => { if (o.isBone && o.name === n) b = o })
    return b
  }
  const specs = [
    ['mixamorigLeftArm', (c) => [c.armOut, -1, c.armFwd]],
    ['mixamorigRightArm', (c) => [-c.armOut, -1, c.armFwd]],
    ['mixamorigLeftForeArm', (c) => [c.foreOut, -1, c.foreFwd]],
    ['mixamorigRightForeArm', (c) => [-c.foreOut, -1, c.foreFwd]],
  ]
  const bones = []
  for (const [name, dirFn] of specs) {
    const b = find(name)
    if (b) bones.push({ name, bone: b, bind: b.quaternion.clone(), dirFn })
  }
  const apply = (c = cfg) => {
    // 先回到 bind，再按参数重新瞄准（瞄准结果依赖父骨当时的世界朝向）
    for (const it of bones) it.bone.quaternion.copy(it.bind)
    root.updateMatrixWorld(true)
    // 朝向按「模型自身坐标系」定义，再转到世界：否则船一转向，左右手张开的方向就歪了
    const qw = root.getWorldQuaternion(new THREE.Quaternion())
    for (const it of bones) {
      const d = new THREE.Vector3(...it.dirFn(c)).applyQuaternion(qw)
      aimBone(it.bone, d)
    }
    root.updateMatrixWorld(true)
    return c
  }
  apply(cfg)
  return { apply, bones }
}

/**
 * 量出跑步循环里身体比绑定姿势抬高了多高（模型单位）。
 * Mixamo 的髋部位移是按骨架空间烘的，直接播放会比绑定姿势高出一大截。
 */
function measureRunLift(root, mixer, action, clip) {
  if (!action || !clip) return 0
  const toes = []
  root.traverse((o) => { if (o.isBone && /ToeBase$/.test(o.name)) toes.push(o) })
  if (!toes.length) return 0
  const tmp = new THREE.Vector3()
  const lowest = () => {
    root.updateMatrixWorld(true)
    let m = Infinity
    for (const b of toes) {
      b.getWorldPosition(tmp)
      if (tmp.y < m) m = tmp.y
    }
    return m
  }
  action.stop()
  root.updateMatrixWorld(true)
  const bind = lowest()

  action.reset()
  action.play()
  action.paused = true
  let run = Infinity
  const N = 32
  for (let i = 0; i <= N; i++) {
    action.time = (clip.duration * i) / N
    mixer.update(1 / 1000)
    const m = lowest()
    if (m < run) run = m
  }
  action.stop()
  root.updateMatrixWorld(true)
  return run - bind
}

/**
 * 在 albedo 采样之后做一次「提亮 + 对比 + 提饱和」。
 * 挂在 map_fragment 之后，此时 diffuseColor 里已经是贴图颜色（含 color 系数）。
 * uHeroLook = (lift, sat, gain, contrast)
 */
function patchVivid(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uHeroLook = {
      value: new THREE.Vector4(LOOK.lift, LOOK.sat, LOOK.gain, LOOK.contrast),
    }
    shader.uniforms.uHeroEdge = { value: new THREE.Vector4(LOOK.rim, LOOK.rimTint[0], LOOK.rimTint[1], LOOK.rimTint[2]) }
    lookUniforms.push(shader.uniforms.uHeroLook)
    rimUniforms.push(shader.uniforms.uHeroEdge)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec4 uHeroLook;\nuniform vec4 uHeroEdge;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          vec3 c = clamp(diffuseColor.rgb, 0.0, 1.0);
          // 提亮中间调：0 和 1 端点不动，白布不过曝、发丝的浅蓝还在
          c = c * (1.0 + uHeroLook.x * (1.0 - c));
          // 以中灰为轴加一点对比，藏青配饰不会被人为抬成亮蓝
          c = clamp((c - 0.5) * uHeroLook.w + 0.5, 0.0, 1.0);
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = mix(vec3(l), c, uHeroLook.y);
          diffuseColor.rgb = clamp(c * uHeroLook.z, 0.0, 1.0);
        }`
      )
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
        // 边缘光：给平面化的烘焙贴图补一点体积感（uHeroEdge.x 为强度）
        {
          vec3 vDir = normalize(vViewPosition);
          float rim = pow(1.0 - clamp(dot(normal, vDir), 0.0, 1.0), 3.0);
          gl_FragColor.rgb += rim * uHeroEdge.x * uHeroEdge.yzw;
        }`
      )
  }
  mat.customProgramCacheKey = () => 'hero-vivid-v4'
}

/** 运行时调整人物 look（调参口，调试用） */
export function setHeroLook(next = {}) {
  Object.assign(LOOK, next)
  const v = new THREE.Vector4(LOOK.lift, LOOK.sat, LOOK.gain, LOOK.contrast)
  for (const u of lookUniforms) u.value.copy(v)
  if (LOOK.rim !== undefined) {
    const e = new THREE.Vector4(LOOK.rim, LOOK.rimTint[0], LOOK.rimTint[1], LOOK.rimTint[2])
    for (const u of rimUniforms) u.value.copy(e)
  }
  for (const m of heroMaterials) if (m.emissiveMap) m.emissiveIntensity = LOOK.auLift
}

/**
 * 把 FBX 自带的 Phong 材质换成 Standard：
 * - color 由 #cccccc 改成纯白（原来被乘了 0.8，整只人暗一档）
 * - 用贴图做 emissiveMap 垫底，背光面不至于发黑
 * - shader 里再提亮提饱和
 */
function makeHeroMaterial(src, map) {
  const m = new THREE.MeshStandardMaterial({
    name: src?.name || 'hero',
    map: map || null,
    color: 0xffffff,
    roughness: 0.66,
    metalness: 0.0,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: map || null,
    emissiveIntensity: LOOK.auLift,
    transparent: !!src?.transparent,
    opacity: src?.opacity ?? 1,
    alphaTest: src?.alphaTest || 0,
    side: THREE.FrontSide,
  })
  patchVivid(m)
  heroMaterials.push(m)
  return m
}

function upgradeHeroMaterials(obj, legacy) {
  let hasMap = false
  obj.traverse((o) => {
    if (!o.isMesh) return
    o.castShadow = true
    // 低分辨率 shadow map 的自阴影会把脸和裙摆压灰，人物只投影、不接收投影
    o.receiveShadow = false
    o.frustumCulled = false
    // 新 GLB 直接保留 GLTFLoader 解析的材质、UV 通道和纹理方向。
    if (!legacy) return
    const srcList = Array.isArray(o.material) ? o.material : [o.material]
    const made = srcList.map((s) => {
      const map = s?.map || null
      if (map) {
        map.colorSpace = THREE.SRGBColorSpace
        map.anisotropy = 4
        hasMap = true
      }
      return makeHeroMaterial(s, map)
    })
    o.material = Array.isArray(o.material) ? made : made[0]
  })
  return hasMap
}

/** 内嵌贴图没解析出来时，退回 public 里的同一张 BaseColor */
function applyFallbackMap(obj) {
  new THREE.TextureLoader().load(HERO_TEX, (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    obj.traverse((o) => {
      if (!o.isMesh) return
      const mats = Array.isArray(o.material) ? o.material : [o.material]
      for (const m of mats) {
        if (!m || m.map) continue
        m.map = tex
        m.emissiveMap = tex
        m.needsUpdate = true
      }
    })
  }, undefined, () => {})
}

export function loadHero(url = HERO_URL) {
  const t0 = performance.now()
  return new Promise((resolve, reject) => {
    /* 线上先取 4MB 的 GLB；万一没转成功或加载失败，退回原来的 20MB FBX。
       FBX 里内嵌着一堆原始贴图，20MB 基本全是它们 —— 线上首屏要等好几分钟，
       人物一直不出现，所以默认走 GLB。 */
    const build = (obj, animations, legacy = true) => {
        const box = new THREE.Box3().setFromObject(obj)
        const size = new THREE.Vector3()
        box.getSize(size)

        const clip = animations?.[0] || null
        if (clip) stripRootMotion(clip)

        const mixer = new THREE.AnimationMixer(obj)
        const action = clip ? mixer.clipAction(clip) : null
        if (action) {
          action.setLoop(THREE.LoopRepeat, Infinity)
          action.clampWhenFinished = false
          action.enabled = true
          action.setEffectiveWeight(1)
        }

        const hasMap = upgradeHeroMaterials(obj, legacy)
        if (legacy && !hasMap) applyFallbackMap(obj)

        // 记录绑定姿态：程序化站/坐/躺姿势前先把整套骨骼恢复原样，
        // 避免跑步循环停在中途时把腿或脊柱留在奇怪的弯折上。
        const bindBones = []
        obj.traverse((o) => {
          if (o.isBone) bindBones.push({ bone: o, q: o.quaternion.clone(), p: o.position.clone() })
        })
        const resetToBind = () => {
          for (const b of bindBones) {
            b.bone.quaternion.copy(b.q)
            b.bone.position.copy(b.p)
          }
          obj.updateMatrixWorld(true)
        }

        // 站立姿势：从 bind pose 把手臂放下并往外撑开（Mixamo 的 bind 是 A 字手）
        const idlePose = buildIdlePose(obj)
        // 坐姿 / 躺下姿势（在绑定姿态上重新摆四肢）
        const sitPose = buildLimbPose(obj, SIT_SPECS, resetToBind)

        // 跑步动画里髋骨比绑定姿势高了一截（Mixamo 的位移是按骨架空间烘的），
        // 直接播放人会悬空 1m 左右。量出这个落差，播放时整体压回去。
        const runLift = measureRunLift(obj, mixer, action, clip)

        let curBaseY = obj.position.y

        function setIdle() {
          if (action) action.stop()
          resetToBind()
          idlePose.apply(IDLE)
          obj.position.y = curBaseY
        }

        /** 由 boat.js 在挂好模型后同步脚底对齐高度 */
        function setBaseY(y) {
          curBaseY = y
          if (!action || !action.isRunning()) obj.position.y = y
        }

        /** 家具互动姿势：'idle' 站立 | 'sit' 坐 | 'lie' 平躺（整体旋转由外层角色容器负责） */
        function setPose(name = 'idle') {
          if (name === 'sit') {
            if (action) action.stop()
            sitPose.apply()
            obj.position.y = curBaseY
          } else if (name === 'lie') {
            if (action) action.stop()
            resetToBind()
            idlePose.apply(LIE)
            obj.position.y = curBaseY
          } else {
            setIdle()
          }
        }

        /** 运行时改站立姿势（调试用：找手臂不穿裙子的角度） */
        function setIdleCfg(cfg = {}) {
          Object.assign(IDLE, cfg)
          idlePose.apply(IDLE)
          return { ...IDLE }
        }

        function setRun(on, rate = 1, baseY = 0) {
          if (!action) return
          curBaseY = baseY
          if (on) {
            action.paused = false
            action.timeScale = rate
            action.play()
            // 压回跑步动画自带的抬升量（换算到模型根的缩放）
            obj.position.y = baseY - Math.max(0, runLift) * obj.scale.y
          } else {
            setIdle()
            obj.position.y = baseY
          }
        }

        // 初始为站立（在船上）
        setIdle()

        if (typeof window !== 'undefined') {
          window.__setHeroLook = setHeroLook
          window.__heroLook = LOOK
        }

        resolve({ root: obj, mixer, action, clip, size, box, setIdle, setIdleCfg, setRun, setPose, setBaseY, idlePose, runLift, loadMs: Math.round(performance.now() - t0) })
    }

    // GLB 沿用 FBX 的原始 UV 与外置贴图，几何和纹理并行下载。
    const textureReady = url === HERO_URL ? new THREE.TextureLoader().loadAsync(HERO_TEX).catch(() => null) : null
    const loadFbxFallback = () => {
      console.warn('[hero] GLB 载入失败，回退 FBX（体积大，首次加载会慢）')
      import('three/addons/loaders/FBXLoader.js')
        .then(({ FBXLoader }) => new FBXLoader().loadAsync(HERO_FBX_URL))
        .then(obj => build(obj, obj.animations))
        .catch(reject)
    }
    // 网络抖动时先原地重试 GLB（失败会退回体积大得多的 FBX，甚至只剩程序化占位）
    let glbAttempts = 0
    const retryOrFbx = (reason) => {
      glbAttempts++
      if (glbAttempts < 3) {
        console.warn(`[hero] GLB 载入失败，第 ${glbAttempts} 次重试`, reason)
        setTimeout(loadGlb, 650 * glbAttempts)
      } else {
        console.warn('[hero] GLB 多次载入失败，回退 FBX', reason)
        loadFbxFallback()
      }
    }
    const loadGlb = () => {
      new GLTFLoader().load(
        url,
        async (gltf) => {
          try {
            const data = gltf.parser.json
            // 新版压缩过的 GLB（glTF-Transform 生成）与旧版 Three 导出的结构一致：
            // 单材质、无内嵌贴图，UV 仍沿用 FBX 的原始 UV，因此同样使用外置贴图。
            const legacy = url === HERO_URL && !data.textures?.length && data.materials?.length === 1 &&
              data.materials[0].name === 'tripo_mat_a4b0caa1'
            if (legacy) {
              const map = await textureReady
              if (!map) throw new Error('角色贴图加载失败')
              gltf.scene.traverse(o => {
                if (o.isMesh) for (const material of [].concat(o.material)) material.map = map
              })
            }
            build(gltf.scene, gltf.animations, !!legacy)
          } catch (e) {
            retryOrFbx(e)
          }
        },
        undefined,
        retryOrFbx
      )
    }
    loadGlb()
  })
}
