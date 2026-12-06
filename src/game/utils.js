/**
 * ============================================================
 *  通用小工具
 * ============================================================
 */
import * as THREE from 'three'

/** 随机数：rand(a) → [0,a)，rand(a,b) → [a,b) */
export function rand(a = 1, b) {
  return b === undefined ? Math.random() * a : a + Math.random() * (b - a)
}

/** 随机整数 [a, b] */
export function randInt(a, b) {
  return Math.floor(rand(a, b + 1))
}

/** 随机取数组元素 */
export function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)]
}

export function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v))
}

export function lerp(a, b, t) {
  return a + (b - a) * t
}

/** 帧率无关平滑插值 */
export function smoothLerp(a, b, lambda, dt) {
  return lerp(a, b, 1 - Math.exp(-lambda * dt))
}

/** 用 Canvas 生成程序化纹理 */
export function makeCanvasTexture(draw, size = 256, repeat = 2) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d')
  draw(ctx, size)
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(repeat, repeat)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

/** 生成海底沙地纹理（细腻沙粒 + 水波状沙纹 + 贝壳亮点） */
export function makeSandTexture(repeat = 1, size = 512) {
  return makeCanvasTexture((ctx, s) => {
    // 基础沙色（暖金）
    const base = ctx.createLinearGradient(0, 0, s, s)
    base.addColorStop(0, '#e6d5a6')
    base.addColorStop(0.45, '#decb98')
    base.addColorStop(1, '#e9dbaf')
    ctx.fillStyle = base
    ctx.fillRect(0, 0, s, s)

    // 大块柔和色斑（沙地的深浅起伏）
    for (let i = 0; i < 26; i++) {
      const x = rand(s), y = rand(s), r = rand(s * 0.05, s * 0.22)
      const g = ctx.createRadialGradient(x, y, 0, x, y, r)
      const dark = Math.random() < 0.5
      g.addColorStop(0, dark ? `rgba(168,146,104,${rand(0.06, 0.14)})` : `rgba(255,246,214,${rand(0.06, 0.16)})`)
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }

    // 沙纹（平行柔和水波线，模拟水流冲刷）
    ctx.lineWidth = 1.6
    for (let k = 0; k < 34; k++) {
      const yBase = (k / 34) * s + rand(-6, 6)
      ctx.strokeStyle = `rgba(150,128,88,${rand(0.05, 0.12)})`
      ctx.beginPath()
      for (let x = 0; x <= s; x += 6) {
        const y = yBase + Math.sin((x / s) * Math.PI * 3 + k) * rand(2.2, 4.6)
        if (x === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.stroke()
    }

    // 细沙颗粒
    for (let i = 0; i < 5200; i++) {
      const x = Math.random() * s
      const y = Math.random() * s
      const r = rand(0.4, 1.5)
      const bright = Math.random() < 0.45
      ctx.fillStyle = bright
        ? `rgba(255,250,226,${rand(0.08, 0.3)})`
        : `rgba(146,124,86,${rand(0.06, 0.22)})`
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }

    // 贝壳 / 珊瑚碎屑亮点
    for (let i = 0; i < 90; i++) {
      const x = rand(s), y = rand(s)
      ctx.fillStyle = `rgba(255,255,248,${rand(0.35, 0.8)})`
      ctx.beginPath()
      ctx.ellipse(x, y, rand(0.7, 1.9), rand(0.5, 1.2), rand(Math.PI), 0, Math.PI * 2)
      ctx.fill()
    }
  }, size, repeat)
}

/**
 * 泡沫贴图（可平铺）：中心浓、边缘散开的白色泡沫团
 * 用于船尾浪、岸边浪花线、礁石浪花
 */
export function makeFoamTexture(size = 256) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d')
  ctx.clearRect(0, 0, size, size)
  // 中心主泡沫团
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.02, size / 2, size / 2, size * 0.48)
  g.addColorStop(0, 'rgba(255,255,255,0.95)')
  g.addColorStop(0.55, 'rgba(255,255,255,0.5)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(size / 2, size / 2, size * 0.48, 0, Math.PI * 2)
  ctx.fill()
  // 细碎气泡
  for (let i = 0; i < 220; i++) {
    const a = rand(Math.PI * 2)
    const r = Math.pow(Math.random(), 0.6) * size * 0.46
    const x = size / 2 + Math.cos(a) * r
    const y = size / 2 + Math.sin(a) * r
    const rad = rand(0.8, 3.4) * (1 - r / (size * 0.55))
    ctx.fillStyle = `rgba(255,255,255,${rand(0.15, 0.85)})`
    ctx.beginPath()
    ctx.arc(x, y, Math.max(0.4, rad), 0, Math.PI * 2)
    ctx.fill()
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
  tex.needsUpdate = true
  return tex
}

/**
 * 船行尾迹专用贴图：横轴为航行方向的长条泡沫带。
 * 与 makeFoamTexture 的「柔边圆团」不同，这里做出明显的气泡颗粒和毛边，
 * 拉长后才会像一条浪迹，而不是一坨白雾。
 */
export function makeWakeTexture(w = 256, h = 128) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')
  ctx.clearRect(0, 0, w, h)
  const cy = h / 2

  // 中轴core：亮而窄
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * w
    // 越靠近两端越稀（头尾自然淡出）
    const edge = Math.min(1, Math.min(x, w - x) / (w * 0.10))
    const spread = (h * 0.30) * (0.35 + Math.random() * 0.65)
    const y = cy + (Math.random() - 0.5) * 2 * spread
    const v = 1 - Math.abs(y - cy) / (h * 0.42)
    const r = (0.8 + Math.random() * 3.2) * (0.4 + v * 0.9)
    const a = (0.10 + Math.random() * 0.55) * edge * (0.35 + v * 0.65)
    ctx.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`
    ctx.beginPath()
    ctx.arc(x, y, Math.max(0.5, r), 0, Math.PI * 2)
    ctx.fill()
  }
  // 两侧亮边：V 形浪迹的“墙”，让浪迹有轮廓
  for (const sgn of [1, -1]) {
    for (let i = 0; i < 260; i++) {
      const x = Math.random() * w
      const edge = Math.min(1, Math.min(x, w - x) / (w * 0.12))
      const y = cy + sgn * h * (0.16 + Math.random() * 0.20)
      const r = 0.7 + Math.random() * 2.2
      const a = (0.12 + Math.random() * 0.45) * edge
      ctx.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
  tex.needsUpdate = true
  return tex
}
