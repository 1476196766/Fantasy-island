<script setup>
/**
 * ============================================================
 *  时光胶囊拼图（5 片）
 *  胶囊形玻璃瓶 = 5 条带咬合的拼图，每升级一次渔具点亮一片。
 *  未收集的碎片是暗色虚线轮廓，收集后填充深海渐变 + 徽记。
 * ============================================================
 */
import { computed } from 'vue'

const props = defineProps({
  collected: { type: Number, default: 0 },
  total: { type: Number, default: 5 },
  highlight: { type: Number, default: -1 },   // 刚获得的那一片（0 基），-1 无
  glow: { type: Boolean, default: false },    // 集齐后整体发光
  width: { type: Number, default: 220 },
})

// ---------- 拼图几何 ----------
const PAD_X = 44
const PAD_Y = 96
const W = 132
const H = 208
const R = 20      // 咬合凸起半宽
const K = 11      // 咬合凸起高度

/** 生成单个咬合凸起的 3 段三次贝塞尔（左→右） */
function knob(x0, y, dy) {
  const x1 = x0 + R * 2
  const cx = x0 + R
  return [
    [x0, y],
    [x0 + 0.34 * R, y], [x0 + 0.18 * R, y + dy * 0.42], [x0 + 0.40 * R, y + dy * 0.80],
    [cx - 0.20 * R, y + dy * 1.18], [cx + 0.20 * R, y + dy * 1.18], [x1 - 0.40 * R, y + dy * 0.80],
    [x1 - 0.18 * R, y + dy * 0.42], [x1 - 0.34 * R, y], [x1, y],
  ]
}

/** 把控制点数组转成 path 片段；reverse=true 时反向遍历 */
function segs(pts, reverse = false) {
  const p = reverse ? [...pts].reverse() : pts
  let d = ''
  for (let i = 1; i < p.length; i += 3) {
    d += ` C ${p[i][0].toFixed(2)} ${p[i][1].toFixed(2)} ${p[i + 1][0].toFixed(2)} ${p[i + 1][1].toFixed(2)} ${p[i + 2][0].toFixed(2)} ${p[i + 2][1].toFixed(2)}`
  }
  return d
}

const bandH = H / props.total
// 每条内部分界的凸起方向交替（+1 向上凸 / -1 向下凸）
const tabDir = (b) => (b % 2 === 1 ? -1 : 1)

const pieces = computed(() => {
  const n = props.total
  const out = []
  for (let i = 0; i < n; i++) {
    const y0 = PAD_Y + i * bandH
    const y1 = y0 + bandH
    const cx = PAD_X + W / 2
    let d = `M ${PAD_X} ${y0.toFixed(2)}`
    // 上边
    if (i > 0) {
      const dy = tabDir(i) > 0 ? -K : K
      d += ` L ${(cx - R).toFixed(2)} ${y0.toFixed(2)}`
      d += segs(knob(cx - R, y0, dy))
      d += ` L ${PAD_X + W} ${y0.toFixed(2)}`
    } else {
      d += ` L ${PAD_X + W} ${y0.toFixed(2)}`
    }
    // 右边
    d += ` L ${PAD_X + W} ${y1.toFixed(2)}`
    // 下边（从右往左）
    if (i < n - 1) {
      const dy = tabDir(i + 1) > 0 ? -K : K
      d += ` L ${(cx + R).toFixed(2)} ${y1.toFixed(2)}`
      d += segs(knob(cx - R, y1, dy), true)
      d += ` L ${PAD_X} ${y1.toFixed(2)}`
    } else {
      d += ` L ${PAD_X} ${y1.toFixed(2)}`
    }
    d += ' Z'
    out.push({
      d,
      index: i,
      cy: y0 + bandH / 2,
      cx,
      collected: i < props.collected,
    })
  }
  return out
})

const outerPath = computed(() => {
  // 胶囊外形（上下圆头的长条形）
  const x0 = PAD_X - 12
  const x1 = PAD_X + W + 12
  const y0 = 40
  const y1 = 360
  const r = (x1 - x0) / 2
  return `M ${x0} ${y0 + r}
          A ${r} ${r} 0 0 1 ${x1} ${y0 + r}
          L ${x1} ${y1 - r}
          A ${r} ${r} 0 0 1 ${x0} ${y1 - r} Z`
})

// 每片碎片的徽记（海里的小生命）
const MOTIFS = ['fish', 'coral', 'shell', 'star', 'tail']

const sparkles = Array.from({ length: 12 }, (_, i) => ({
  x: 30 + ((i * 37) % 160),
  y: 60 + ((i * 53) % 280),
  r: 1.2 + (i % 3) * 0.7,
  delay: (i * 0.35) % 3,
}))
</script>

<template>
  <svg
    class="capsule"
    :viewBox="`0 0 220 400`"
    :width="width"
    :height="(width / 220) * 400"
    :class="{ completed: glow }"
  >
    <defs>
      <linearGradient id="cap-glass" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#eaf7ff" stop-opacity="0.30" />
        <stop offset="45%" stop-color="#9fd8ff" stop-opacity="0.10" />
        <stop offset="100%" stop-color="#dff3ff" stop-opacity="0.26" />
      </linearGradient>
      <linearGradient id="cap-metal" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#f6e7bd" />
        <stop offset="35%" stop-color="#d9b877" />
        <stop offset="55%" stop-color="#b8913f" />
        <stop offset="100%" stop-color="#7c5c22" />
      </linearGradient>
      <linearGradient id="cap-metal2" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#8a6a2c" />
        <stop offset="40%" stop-color="#c9a45f" />
        <stop offset="70%" stop-color="#e8cf95" />
        <stop offset="100%" stop-color="#a37f38" />
      </linearGradient>
      <linearGradient id="pc0" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0e5e7a" /><stop offset="60%" stop-color="#18a3b8" /><stop offset="100%" stop-color="#5ee0e0" />
      </linearGradient>
      <linearGradient id="pc1" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0b4f86" /><stop offset="60%" stop-color="#1f8ed6" /><stop offset="100%" stop-color="#67d3f5" />
      </linearGradient>
      <linearGradient id="pc2" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#123c7d" /><stop offset="60%" stop-color="#3a6fd8" /><stop offset="100%" stop-color="#8fb8ff" />
      </linearGradient>
      <linearGradient id="pc3" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#2a2a7a" /><stop offset="60%" stop-color="#5b5bd6" /><stop offset="100%" stop-color="#b3b3ff" />
      </linearGradient>
      <linearGradient id="pc4" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0b6b62" /><stop offset="55%" stop-color="#28c0a0" /><stop offset="100%" stop-color="#9df7d2" />
      </linearGradient>
      <radialGradient id="cap-core" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.95" />
        <stop offset="55%" stop-color="#a8f0ff" stop-opacity="0.35" />
        <stop offset="100%" stop-color="#5fd0ff" stop-opacity="0" />
      </radialGradient>
      <linearGradient id="cap-shine" x1="0" y1="0" x2="0.75" y2="1">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.55" />
        <stop offset="38%" stop-color="#ffffff" stop-opacity="0.05" />
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0" />
      </linearGradient>
      <filter id="cap-glow" x="-60%" y="-60%" width="220%" height="220%">
        <feGaussianBlur stdDeviation="5" result="b" />
        <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
      </filter>
      <clipPath id="cap-clip">
        <path :d="outerPath" />
      </clipPath>
      <clipPath v-for="p in pieces" :key="'cp' + p.index" :id="'pm' + p.index">
        <path :d="p.d" />
      </clipPath>
      <linearGradient id="piece-sheen" x1="0" y1="0" x2="0.85" y2="1">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.42" />
        <stop offset="38%" stop-color="#ffffff" stop-opacity="0.06" />
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0" />
      </linearGradient>
    </defs>

    <!-- 集齐后的外层光晕 -->
    <ellipse
      v-if="glow"
      class="halo"
      cx="110" cy="200" rx="86" ry="150"
      fill="url(#cap-core)"
    />

    <!-- 玻璃瓶身 -->
    <path :d="outerPath" fill="url(#cap-glass)" stroke="rgba(210,240,255,0.55)" stroke-width="1.6" />
    <path :d="outerPath" fill="none" stroke="rgba(140,215,255,0.20)" stroke-width="6" filter="url(#cap-glow)" />

    <!-- 拼图碎片 -->
    <g clip-path="url(#cap-clip)">
      <path
        v-for="p in pieces"
        :key="p.index"
        :d="p.d"
        :fill="p.collected ? `url(#pc${p.index})` : 'rgba(255,255,255,0.045)'"
        :stroke="p.collected ? 'rgba(226,250,255,0.55)' : 'rgba(200,230,255,0.26)'"
        :stroke-width="p.collected ? 1.1 : 1"
        :stroke-dasharray="p.collected ? 'none' : '4 4'"
        class="piece"
        :class="{ on: p.collected, fresh: p.index === highlight }"
      />
      <!-- 点亮的碎片叠一层玻璃高光 -->
      <path
        v-for="p in pieces.filter(x => x.collected)"
        :key="'s' + p.index"
        :d="p.d"
        fill="url(#piece-sheen)"
        opacity="0.32"
      />
      <!-- 徽记 -->
      <g
        v-for="p in pieces"
        :key="'m' + p.index"
        :clip-path="`url(#pm${p.index})`"
        class="motif"
        :class="{ on: p.collected, fresh: p.index === highlight }"
        :opacity="p.collected ? 0.92 : 0.14"
      >
        <g :transform="`translate(${p.cx + (p.index % 2 === 0 ? -27 : 27)} ${p.cy}) scale(0.78)`">
        <template v-if="MOTIFS[p.index] === 'fish'">
          <ellipse cx="0" cy="0" rx="11" ry="7" fill="none" stroke="#fff" stroke-width="2" />
          <path d="M11 0 l8 -6 v12 z" fill="#fff" />
        </template>
        <template v-else-if="MOTIFS[p.index] === 'coral'">
          <path d="M0 12 v-9 M0 3 c-7 0 -9 -5 -9 -10 M0 3 c7 0 9 -5 9 -10 M-4 12 v-4 M4 12 v-4"
                fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" />
        </template>
        <template v-else-if="MOTIFS[p.index] === 'shell'">
          <path d="M-11 6 a11 11 0 0 1 22 0 z" fill="none" stroke="#fff" stroke-width="2" />
          <path d="M0 6 v-10 M-6 6 l-3 -8 M6 6 l3 -8" fill="none" stroke="#fff" stroke-width="1.6" />
        </template>
        <template v-else-if="MOTIFS[p.index] === 'star'">
          <path d="M0 -11 l3.2 7 7.6 0.7 -5.8 5 1.7 7.4 -6.7 -3.9 -6.7 3.9 1.7 -7.4 -5.8 -5 7.6 -0.7 z"
                fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round" />
        </template>
        <template v-else>
          <path d="M0 -12 c6 4 8 9 8 12 c0 5 -4 8 -8 8 c-4 0 -8 -3 -8 -8 c0 -3 2 -8 8 -12 z"
                fill="none" stroke="#fff" stroke-width="2" />
          <path d="M0 8 c-6 0 -10 3 -10 6 c6 2 10 1 10 -2 c0 3 4 4 10 2 c0 -3 -4 -6 -10 -6 z"
                fill="#fff" opacity="0.75" />
        </template>
        </g>
      </g>

      <!-- 未收集碎片上的锁 -->
      <g
        v-for="p in pieces"
        :key="'l' + p.index"
        v-show="!p.collected"
        :transform="`translate(${p.cx + (p.index % 2 === 0 ? 27 : -27)} ${p.cy})`"
      >
        <rect x="-6" y="-1" width="12" height="9" rx="2.5" fill="rgba(190,225,255,0.28)" stroke="rgba(220,240,255,0.55)" stroke-width="1.2" />
        <path d="M-3.4 -1 v-3 a3.4 3.4 0 0 1 6.8 0 v3" fill="none" stroke="rgba(220,240,255,0.55)" stroke-width="1.2" />
      </g>
    </g>

    <!-- 玻璃高光 -->
    <path :d="outerPath" fill="url(#cap-shine)" opacity="0.55" clip-path="url(#cap-clip)" />
    <path d="M56 104 q54 -6 108 0" stroke="rgba(255,255,255,0.55)" stroke-width="3" fill="none" stroke-linecap="round" opacity="0.5" />

    <!-- 顶部 / 底部金属环 + 顶部小圆顶（裁进胶囊轮廓） -->
    <g clip-path="url(#cap-clip)">
      <rect x="20" y="86" width="180" height="7" fill="url(#cap-metal)" />
      <rect x="20" y="86" width="180" height="2" fill="rgba(255,255,255,0.6)" />
      <rect x="20" y="311" width="180" height="7" fill="url(#cap-metal2)" />
      <rect x="20" y="311" width="180" height="2" fill="rgba(0,0,0,0.3)" />
      <!-- 顶盖：占住圆头下半部，像胶囊的封口 -->
      <path d="M20 40 h180 v22 h-180 z" fill="url(#cap-metal)" opacity="0.95" />
      <path d="M20 62 h180 v3 h-180 z" fill="rgba(0,0,0,0.28)" />
    </g>

    <!-- 集齐后的闪烁 -->
    <g v-if="glow" class="sparks">
      <circle v-for="(s, i) in sparkles" :key="i" :cx="s.x" :cy="s.y" :r="s.r" fill="#eaffff"
              :style="{ animationDelay: s.delay + 's' }" />
    </g>

    <!-- 进度文字 -->
    <text x="110" y="388" text-anchor="middle" class="cap-label">
      {{ collected }} / {{ total }} 碎片
    </text>
  </svg>
</template>

<style scoped>
.capsule { display: block; overflow: visible; }
.piece { transition: fill .45s ease, stroke .45s ease; }
.piece.on { filter: drop-shadow(0 0 6px rgba(120, 225, 255, 0.55)); }
.piece.fresh { animation: pieceIn .85s cubic-bezier(.22,1.2,.36,1) both; transform-box: fill-box; transform-origin: center; }
.motif { transition: opacity .5s ease; }
.motif.fresh { animation: motifIn 1.1s ease .15s both; }
.halo { animation: haloPulse 3.2s ease-in-out infinite; }
.sparks circle { animation: twinkle 2.4s ease-in-out infinite; }
.cap-label {
  fill: rgba(212, 238, 255, 0.75);
  font-size: 13px;
  letter-spacing: 2px;
  font-family: 'Microsoft YaHei', system-ui, sans-serif;
}
.completed .cap-label { fill: #ffe9a8; }

@keyframes pieceIn {
  0%   { opacity: 0; transform: scale(.55) translateY(-6px); filter: brightness(3); }
  55%  { opacity: 1; transform: scale(1.12); filter: brightness(1.6); }
  100% { opacity: 1; transform: scale(1); filter: brightness(1); }
}
@keyframes motifIn {
  0% { opacity: 0; }
  100% { opacity: .9; }
}
@keyframes haloPulse {
  0%, 100% { opacity: .35; transform: scale(.97); transform-origin: 110px 200px; }
  50%      { opacity: .7;  transform: scale(1.03); transform-origin: 110px 200px; }
}
@keyframes twinkle {
  0%, 100% { opacity: 0; }
  50%      { opacity: .9; }
}
</style>
