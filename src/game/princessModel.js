/**
 * ============================================================
 *  人鱼公主的外部模型（Tripo FBX → GLB，无骨骼、无动画）
 *  - 贴图不在 GLB 里，由 models/Textures/princess_basecolor.jpg / princess_normal.jpg 提供
 *  - 返回的对象接口与 createMermaid 对齐：{ root, update(dt, t, { moving }), dispose() }
 *  - 模型没有骨骼，用整体上下小幅漂动 + 轻微俯仰/侧摆模拟水中悬浮与游动
 * ============================================================
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const MODEL_BASE = `${import.meta.env?.BASE_URL ?? './'}models/`
export const PRINCESS_URL = `${MODEL_BASE}princess.glb`
export const PRINCESS_TEX = `${MODEL_BASE}Textures/princess_basecolor.jpg`
export const PRINCESS_NORMAL_TEX = `${MODEL_BASE}Textures/princess_normal.jpg`

/** 模型原始朝向是 +X（实测），程序化人鱼 root 的正面是 -Z：绕 Y 转 90° 对齐 */
const MODEL_YAW = Math.PI / 2

let templatePromise = null

async function loadTemplate() {
  const [gltf, map, normalMap] = await Promise.all([
    new GLTFLoader().loadAsync(PRINCESS_URL),
    new THREE.TextureLoader().loadAsync(PRINCESS_TEX),
    new THREE.TextureLoader().loadAsync(PRINCESS_NORMAL_TEX).catch(() => null),
  ])
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  if (normalMap) normalMap.anisotropy = 4
  const scene = gltf.scene
  let hasMesh = false
  scene.traverse((o) => { if (o.isMesh) hasMesh = true })
  if (!hasMesh) throw new Error('人鱼公主模型里没有网格')
  return { scene, map, normalMap }
}

/** 启动时预载（engine.loadAssets 调用），失败时下次调用会重试 */
export function preloadPrincess() {
  if (!templatePromise) {
    templatePromise = loadTemplate().catch((err) => {
      templatePromise = null
      throw err
    })
  }
  return templatePromise
}

/**
 * 创建一个公主模型实例。
 * 局部坐标：底部（尾尖）在 y=0，身高 = height，面朝 -Z，与程序化人鱼 root 一致。
 * 模型异步就绪前 root 为空，就绪后自动挂上；onReady 回调在模型真正显示时触发一次。
 */
export function createPrincessModel({ height = 1.35 } = {}) {
  const root = new THREE.Group()
  const visual = new THREE.Group()
  root.add(visual)

  let ready = false
  let disposed = false
  let materials = []
  let moveK = 0

  const state = {
    root,
    visual,
    isExternal: true,
    get ready() { return ready },
    onReady: null,
    /**
     * @param {number} dt
     * @param {number} t
     * @param {{moving?: boolean, speed?: number}} s
     */
    update(dt, t, s = {}) {
      if (!ready) return
      const moving = !!s.moving
      moveK += ((moving ? 1 : 0) - moveK) * Math.min(1, dt * 2.2)
      // 上下小幅漂动：待机约 ±3cm，游动时幅度略大、节奏更快
      const bobAmp = 0.028 + 0.014 * moveK
      const bobFreq = 1.55 + 0.55 * moveK
      visual.position.y = Math.sin(t * bobFreq) * bobAmp
      // 游动时身体略向前倾（面朝 -Z，所以是负的 x 旋转），待机几乎直立
      visual.rotation.x = -(0.02 + 0.20 * moveK) + Math.sin(t * 1.15) * 0.028
      // 没有尾巴可摆：用轻微的左右侧倾和转动代替尾摆的节奏
      visual.rotation.z = Math.sin(t * 0.95) * (0.032 + 0.045 * moveK)
      visual.rotation.y = Math.sin(t * 0.62) * (0.045 + 0.085 * moveK)
    },
    dispose() {
      disposed = true
      for (const m of materials) m.dispose()
      materials = []
      root.removeFromParent()
    },
  }

  preloadPrincess().then(({ scene, map, normalMap }) => {
    if (disposed) return
    const mat = new THREE.MeshStandardMaterial({
      map,
      normalMap: normalMap || null,
      color: 0xffffff,
      roughness: 0.58,
      metalness: 0.03,
      // 贴图同时垫一层自发光：海底背光面不会发黑，珍珠与鱼尾仍保留颜色层次
      emissive: new THREE.Color(0x35505c),
      emissiveMap: map,
      emissiveIntensity: 0.42,
      normalScale: new THREE.Vector2(0.85, 0.85),
    })
    materials.push(mat)

    const model = scene.clone(true)
    model.traverse((o) => {
      if (!o.isMesh) return
      o.material = mat
      o.frustumCulled = false
      o.castShadow = false
      o.receiveShadow = false
    })

    // 缩放到目标身高，水平居中、底部贴 y=0
    const pivot = new THREE.Group()
    pivot.rotation.y = MODEL_YAW
    pivot.add(model)
    const box = new THREE.Box3().setFromObject(pivot)
    const size = box.getSize(new THREE.Vector3())
    const s = height / Math.max(0.001, size.y)
    pivot.scale.setScalar(s)
    const box2 = new THREE.Box3().setFromObject(pivot)
    pivot.position.set(
      -(box2.min.x + box2.max.x) / 2,
      -box2.min.y,
      -(box2.min.z + box2.max.z) / 2
    )
    visual.add(pivot)

    ready = true
    state.onReady?.()
  }).catch((err) => {
    console.warn('[princess] 外部模型加载失败，保留程序化人鱼公主:', err)
  })

  return state
}
