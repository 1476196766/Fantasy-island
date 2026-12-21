<script setup>
/**
 * ============================================================
 *  人鱼王国 · 界面层
 * ------------------------------------------------------------
 *  · 下方字幕框：浪花虚线边框 + 珍珠 + 贝壳，逐字显示，左键翻页
 *  · 中央技能卡：对白说完后亮起，点击收下
 *  · 右上角钥匙碎片进度、拾取提示、钥匙合成、救出公主结算
 *  所有点击都落到底层 canvas 上（本组件整体 pointer-events:none），
 *  由引擎统一转发给水下场景，避免两套输入打架。
 * ============================================================
 */
import { ref, watch, computed, onUnmounted } from 'vue'

const props = defineProps({
  dialogue: { type: Object, default: () => ({ active: false, lines: [], index: 0, kind: '' }) },
  card: { type: Boolean, default: false },
  hint: { type: String, default: '' },
  fragments: { type: Number, default: 0 },
  target: { type: Number, default: 20000 },
  hasKey: { type: Boolean, default: false },
  pickup: { type: Object, default: null },
  missionDone: { type: Boolean, default: false },
  phase: { type: String, default: '' },
})
const emit = defineEmits(['leave', 'finish', 'replay', 'accept-gift'])

const END_PHASES = ['rescue', 'rescueDialogue', 'gift', 'outro', 'choice', 'victory']
const shown = ref('')
let typer = 0
watch(
  () => [props.dialogue.active, props.dialogue.index, props.dialogue.kind],
  () => {
    clearInterval(typer)
    shown.value = ''
    const line = props.dialogue.lines?.[props.dialogue.index] || ''
    if (!props.dialogue.active || !line) return
    let i = 0
    typer = setInterval(() => {
      i += 2
      shown.value = line.slice(0, i)
      if (i >= line.length) clearInterval(typer)
    }, 34)
  },
  { immediate: true }
)
onUnmounted(() => clearInterval(typer))

const page = computed(() => `${Math.min(props.dialogue.index + 1, props.dialogue.lines?.length || 1)} / ${props.dialogue.lines?.length || 1}`)
const pct = computed(() => Math.min(100, (props.fragments / props.target) * 100))
const showHud = computed(() => props.phase && props.phase !== 'intro' && props.phase !== 'card' && !END_PHASES.includes(props.phase) && !props.missionDone)
const showCtrl = computed(() => !props.card && !END_PHASES.includes(props.phase))
const showGift = computed(() => props.phase === 'gift')
const showOutro = computed(() => !props.missionDone && (props.phase === 'outro' || props.phase === 'choice'))
const showChoice = computed(() => !props.missionDone && props.phase === 'choice')
const showVictory = computed(() => props.missionDone || props.phase === 'victory')
const showLeave = computed(() => !props.missionDone && !END_PHASES.includes(props.phase))
const nextLabel = computed(() => {
  const d = props.dialogue
  if (d.kind === 'rescue' && d.index >= (d.lines?.length || 0) - 1) return '点击鼠标左键 · 看看礼物'
  return '点击鼠标左键 · 继续'
})
const fmt = (n) => n.toLocaleString('en-US')
const pearls = [8, 22, 38, 50, 62, 78, 92]

/* 庆祝彩带：固定生成一组，避免每次重渲染跳动；颜色与海蓝、珍珠金呼应 */
const CONFETTI_COLORS = ['#ffd76a', '#ffe9a8', '#ff9ec4', '#ffb37a', '#8ff2e8', '#9fd0ff', '#c9a6ff', '#fff6e0']
const confetti = Array.from({ length: 76 }, (_, i) => {
  const round = i % 3 === 0
  const longRibbon = i % 5 === 0
  const size = 6 + (i % 7)
  const left = (i * 37.7 + i * i * 1.9) % 100
  const sway = ((i % 2 ? 1 : -1) * (18 + (i * 11) % 52)).toFixed(0)
  return {
    id: i,
    style: {
      left: left.toFixed(2) + '%',
      width: (round ? size : longRibbon ? 5 : size) + 'px',
      height: (round ? size : longRibbon ? 20 + (i % 9) : size * 0.42) + 'px',
      background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      borderRadius: round ? '50%' : '2px',
      animationDelay: ((i * 0.173) % 2.8).toFixed(2) + 's',
      animationDuration: (2.7 + ((i * 0.37) % 2.5)).toFixed(2) + 's',
      '--sway': sway + 'px',
      '--rot': (i * 47) % 360 + 'deg',
    },
  }
})
</script>

<template>
  <div class="realm-ui">
    <!-- ==================== 字幕 ==================== -->
    <transition name="sub">
      <div v-if="dialogue.active" class="sub-wrap">
        <div class="sub-frame">
          <span class="foam" aria-hidden="true"></span>
          <span v-for="p in pearls" :key="p" class="pearl" :style="{ left: p + '%' }" aria-hidden="true"></span>
          <svg class="shell shell-l" viewBox="0 0 40 34" aria-hidden="true">
            <defs><linearGradient id="shg1" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stop-color="#ffe9f3" /><stop offset="1" stop-color="#ffb9d4" />
            </linearGradient></defs>
            <path d="M20 32C8 26 2 18 2 10 2 4 8 1 20 1s18 3 18 9c0 8-6 16-18 22Z" fill="url(#shg1)" stroke="#fff6fb" stroke-width="1.4" />
            <path d="M20 30V4M11 27 14 5M29 27 26 5M5 18 12 12M35 18 28 12" stroke="#fff" stroke-width="1" opacity=".8" fill="none" />
          </svg>
          <svg class="shell shell-r" viewBox="0 0 40 34" aria-hidden="true">
            <path d="M20 32C8 26 2 18 2 10 2 4 8 1 20 1s18 3 18 9c0 8-6 16-18 22Z" fill="url(#shg1)" stroke="#fff6fb" stroke-width="1.4" />
            <path d="M20 30V4M11 27 14 5M29 27 26 5M5 18 12 12M35 18 28 12" stroke="#fff" stroke-width="1" opacity=".8" fill="none" />
          </svg>
          <p class="sub-text">{{ shown }}<span class="caret">▍</span></p>
          <div class="sub-foot">
            <span class="page">{{ page }}</span>
            <span class="next">{{ nextLabel }}</span>
          </div>
        </div>
      </div>
    </transition>

    <!-- ==================== 收下礼物：超级万年珍珠固定在屏幕正中央 ==================== -->
    <transition name="gift">
      <div
        v-if="showGift"
        class="gift-wrap"
        role="button"
        tabindex="0"
        aria-label="点击屏幕收下超级万年珍珠"
        @click="emit('accept-gift')"
        @keydown.enter.prevent="emit('accept-gift')"
        @keydown.space.prevent="emit('accept-gift')"
      >
        <div class="gift-rays" aria-hidden="true"></div>
        <div class="gift-halo" aria-hidden="true"></div>
        <div class="gift-pearl" aria-hidden="true">
          <span class="gp-orbit"></span>
          <span class="gp-glint"></span>
          <span class="gp-glint g2"></span>
          <span class="gp-glint g3"></span>
        </div>
        <div class="gift-label">
          <div class="gift-title">超级万年珍珠</div>
          <div class="gift-sub">人鱼王国的宝藏 · 神秘礼物</div>
          <div class="gift-tip">点击屏幕收下礼物</div>
        </div>
      </div>
    </transition>

    <!-- ==================== 技能卡 ==================== -->
    <transition name="card">
      <div v-if="card" class="card-wrap">
        <div class="card-glow"></div>
        <div class="skill-card">
          <div class="sc-shine"></div>
          <div class="sc-badge">SKILL</div>
          <svg class="sc-icon" viewBox="0 0 120 120" aria-hidden="true">
            <defs>
              <linearGradient id="tailg" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stop-color="#b8fff2" /><stop offset="0.55" stop-color="#7fe6ff" /><stop offset="1" stop-color="#ff9ed6" />
              </linearGradient>
            </defs>
            <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.2" stroke-dasharray="3 5" />
            <path d="M60 22c-9 0-16 7-16 16 0 8 5 13 9 17 4 4 5 8 5 12v14" fill="none" stroke="url(#tailg)" stroke-width="9" stroke-linecap="round" />
            <path d="M60 81c-14 3-26 13-30 25 10-4 20-6 30-4 10-2 20 0 30 4-4-12-16-22-30-25Z" fill="url(#tailg)" opacity=".92" />
            <circle cx="57" cy="34" r="2.2" fill="#0b3550" />
          </svg>
          <h3 class="sc-name">潜水技能</h3>
          <div class="sc-sub">MERMAID&nbsp;DIVE</div>
          <p class="sc-desc">化为人鱼之身，自由潜入深海</p>
          <div class="sc-tip">点击收下</div>
        </div>
      </div>
    </transition>

    <!-- ==================== 操作提示 ==================== -->
    <transition name="sub">
      <div v-if="showCtrl" class="ctrl-hint">
        <strong>WASD 游动 · Shift 加速</strong>
        <span>按住鼠标中键转视角 · 滚轮缩放 · Q/E 升降</span>
      </div>
    </transition>

    <!-- ==================== 任务提示 ==================== -->
    <transition name="sub">
      <div v-if="hint && !card" class="hint">{{ hint }}</div>
    </transition>

    <!-- ==================== 碎片进度 ==================== -->
    <transition name="fade">
      <div v-if="showHud" class="frag-hud">
        <div class="fh-top">
          <svg class="fh-gem" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 2 21 9l-9 13L3 9Z" fill="#8fe8ff" stroke="#eafcff" stroke-width="1.2" />
            <path d="M3 9h18M12 2v20" stroke="rgba(255,255,255,.65)" stroke-width="0.9" />
          </svg>
          <span class="fh-label">钥匙碎片</span>
          <span class="fh-num">{{ fmt(fragments) }}<i>/{{ fmt(target) }}</i></span>
        </div>
        <div class="fh-bar"><div class="fh-fill" :style="{ width: pct + '%' }"></div></div>
        <div v-if="hasKey" class="fh-key">🗝 钥匙已合成 · 前往宫殿正门开门</div>
      </div>
    </transition>

    <!-- ==================== 拾取提示 ==================== -->
    <transition name="pick">
      <div v-if="pickup" :key="pickup.stamp" class="pickup">
        <span class="pk-dot" :style="{ background: pickup.color, boxShadow: '0 0 14px ' + pickup.color }"></span>
        拾取 {{ pickup.name }}
        <b>+{{ pickup.value }}</b>
        <em>碎片</em>
      </div>
    </transition>

    <!-- ==================== 敬请期待字幕 ==================== -->
    <transition name="outro">
      <div v-if="showOutro" class="outro-wrap">
        <span class="outro-orn left">✦</span>
        <p class="outro-text">游戏还在探索中……，请敬请期待。</p>
        <span class="outro-orn right">✦</span>
      </div>
    </transition>

    <!-- ==================== 结局分支：游戏结束 / 再来一局 ==================== -->
    <transition name="choice">
      <div v-if="showChoice" class="choice-wrap">
        <button class="choice-btn finish" @click="emit('finish')">
          <span class="cb-icon">✦</span>
          <span class="cb-main">游戏结束</span>
          <span class="cb-sub">查看通关卡片</span>
        </button>
        <button class="choice-btn replay" @click="emit('replay')">
          <span class="cb-icon">↻</span>
          <span class="cb-main">再来一局</span>
          <span class="cb-sub">工具与金币清零重开</span>
        </button>
      </div>
    </transition>

    <!-- ==================== 顺利通关卡片 + 庆祝彩带 ==================== -->
    <transition name="fade">
      <div v-if="showVictory" class="victory-wrap">
        <div class="confetti" aria-hidden="true">
          <i v-for="c in confetti" :key="c.id" :style="c.style"></i>
        </div>
        <div class="victory-card">
          <div class="vc-halo"></div>
          <div class="vc-top">✦ 人鱼王国 ✦</div>
          <div class="vc-pearl" aria-hidden="true"><span></span></div>
          <h2>顺利通关</h2>
          <p class="vc-sub">多亏有你，人鱼公主重获自由<br />人鱼王国重归安宁，神秘海域的故事仍在继续</p>
          <div class="vc-actions">
            <button class="done-btn" @click="emit('replay')">再来一局</button>
            <button class="done-btn ghost" @click="emit('leave')">返回海面</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- ==================== 常驻退出 ==================== -->
    <button v-if="showLeave" class="leave-btn" @click="emit('leave')">离开人鱼王国</button>
  </div>
</template>

<style scoped>
.realm-ui {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 44;
  font-family: "Microsoft YaHei", "PingFang SC", system-ui, sans-serif;
}

/* ---------------- 字幕 ---------------- */
.sub-wrap {
  position: absolute;
  left: 50%;
  bottom: 46px;
  transform: translateX(-50%);
  width: min(860px, 86vw);
}
.sub-frame {
  position: relative;
  padding: 26px 42px 18px;
  border-radius: 26px;
  background: linear-gradient(180deg, rgba(9, 46, 78, 0.82), rgba(5, 24, 44, 0.92));
  border: 2px solid rgba(226, 248, 255, 0.55);
  box-shadow:
    0 0 0 6px rgba(160, 232, 255, 0.10),
    0 0 34px rgba(96, 214, 255, 0.28),
    inset 0 0 30px rgba(120, 220, 255, 0.10);
  backdrop-filter: blur(6px);
}
/* 泡沫/浪花：虚线圆点绕一圈，读起来就是一串气泡 */
.foam {
  position: absolute;
  inset: -9px;
  border-radius: 32px;
  border: 4px dotted rgba(232, 250, 255, 0.55);
  pointer-events: none;
}
.pearl {
  position: absolute;
  top: -10px;
  width: 9px;
  height: 9px;
  margin-left: -4px;
  border-radius: 50%;
  background: radial-gradient(circle at 34% 30%, #fff, #d8f4ff 55%, #8fd6f0);
  box-shadow: 0 0 8px rgba(180, 240, 255, 0.9);
}
.pearl:nth-child(even) { top: auto; bottom: -10px; background: radial-gradient(circle at 34% 30%, #fff, #ffe8f2 55%, #f0a8c8); }
/* 珍珠一颗一颗地亮，像自己会呼吸：错开延迟，避免整排同时闪 */
.pearl { animation: pearlGlow 3.2s ease-in-out infinite; }
.pearl:nth-child(2n) { animation-delay: .7s; }
.pearl:nth-child(3n) { animation-delay: 1.5s; }
.pearl:nth-child(5n) { animation-delay: 2.2s; }
@keyframes pearlGlow {
  0%, 100% { box-shadow: 0 0 8px rgba(180, 240, 255, 0.85); }
  50% { box-shadow: 0 0 16px rgba(220, 250, 255, 1), 0 0 4px rgba(255, 255, 255, 0.9); }
}
.shell {
  position: absolute;
  width: 34px;
  height: 30px;
  top: -17px;
  filter: drop-shadow(0 2px 6px rgba(0, 0, 0, 0.35));
}
.shell-l { left: 14px; transform: rotate(-14deg); }
.shell-r { right: 14px; transform: rotate(14deg) scaleX(-1); }

.sub-text {
  margin: 0;
  min-height: 3.4em;
  font-size: 19px;
  line-height: 1.75;
  color: #eafaff;
  text-shadow: 0 0 12px rgba(120, 220, 255, 0.45), 0 1px 2px rgba(0, 0, 0, 0.6);
  letter-spacing: 0.6px;
}
.caret {
  color: #9fe8ff;
  animation: blink 0.9s steps(1) infinite;
  margin-left: 2px;
}
@keyframes blink { 50% { opacity: 0; } }
.sub-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 10px;
  font-size: 12px;
  color: #9ec8dd;
}
.next { opacity: 0.85; animation: breathe 2.4s ease-in-out infinite; }
@keyframes breathe { 50% { opacity: 0.45; } }

.sub-enter-active, .sub-leave-active { transition: opacity .35s, transform .35s; }
.sub-enter-from, .sub-leave-to { opacity: 0; transform: translateX(-50%) translateY(16px); }
.sub-leave-active { position: absolute; left: 50%; transform: translateX(-50%); }
.sub-enter-from, .sub-leave-to { transform: translateX(-50%) translateY(16px); }

/* ---------------- 收下礼物：珍珠固定在屏幕正中央 ---------------- */
.gift-wrap {
  position: absolute;
  inset: 0;
  z-index: 8;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: auto;
  cursor: pointer;
  outline: none;
  -webkit-tap-highlight-color: transparent;
  background: radial-gradient(circle at 50% 50%, rgba(10, 58, 92, 0.30), rgba(2, 10, 24, 0.66));
}
.gift-rays {
  position: absolute;
  left: 50%;
  top: 50%;
  width: min(680px, 150vmin);
  height: min(680px, 150vmin);
  border-radius: 50%;
  background: repeating-conic-gradient(from 0deg, rgba(255, 238, 178, 0.22) 0deg 5deg, transparent 5deg 18deg);
  -webkit-mask-image: radial-gradient(circle, rgba(0, 0, 0, 0.95) 0%, rgba(0, 0, 0, 0.5) 34%, transparent 68%);
  mask-image: radial-gradient(circle, rgba(0, 0, 0, 0.95) 0%, rgba(0, 0, 0, 0.5) 34%, transparent 68%);
  pointer-events: none;
  animation: giftSpin 28s linear infinite;
}
@keyframes giftSpin {
  from { transform: translate(-50%, -50%) rotate(0deg); }
  to { transform: translate(-50%, -50%) rotate(360deg); }
}
.gift-halo {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 340px;
  height: 340px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(196, 246, 255, 0.58), rgba(120, 220, 255, 0.18) 42%, transparent 68%);
  filter: blur(4px);
  pointer-events: none;
  animation: giftPulse 2.8s ease-in-out infinite;
}
@keyframes giftPulse {
  0%, 100% { opacity: 0.85; transform: translate(-50%, -50%) scale(1); }
  50% { opacity: 0.55; transform: translate(-50%, -50%) scale(1.12); }
}
/* 珍珠本体：正好落在屏幕正中，只做光晕呼吸、不上下漂移 */
.gift-pearl {
  position: relative;
  width: 152px;
  height: 152px;
  border-radius: 50%;
  background: radial-gradient(circle at 34% 27%, #fff 0 9%, #e9ffff 20%, #a7edf6 44%, #6b83cc 68%, #2b3a74 100%);
  box-shadow:
    0 0 44px rgba(150, 235, 255, 0.85),
    0 0 120px rgba(255, 224, 150, 0.45),
    inset -16px -18px 32px rgba(28, 32, 84, 0.5),
    inset 10px 12px 22px rgba(255, 255, 255, 0.45);
  animation: giftPop 0.7s cubic-bezier(0.2, 1.35, 0.35, 1) both;
}
@keyframes giftPop {
  0% { opacity: 0; transform: scale(0.35); }
  100% { opacity: 1; transform: scale(1); }
}
/* 一圈细细的金色星环，斜着套在珍珠外 */
.gp-orbit {
  position: absolute;
  left: -34px;
  top: 50%;
  width: 220px;
  height: 220px;
  margin-top: -110px;
  border-radius: 50%;
  border: 2px solid rgba(255, 231, 160, 0.75);
  box-shadow: 0 0 14px rgba(255, 224, 150, 0.6);
  transform: rotate(-20deg) scaleY(0.36);
  animation: orbitTurn 12s linear infinite;
  pointer-events: none;
}
@keyframes orbitTurn {
  from { transform: rotate(-20deg) scaleY(0.36); }
  to { transform: rotate(340deg) scaleY(0.36); }
}
.gp-glint {
  position: absolute;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.95);
  filter: blur(1px);
  pointer-events: none;
}
.gp-glint { width: 18px; height: 18px; left: 34px; top: 18px; filter: blur(3px); }
.gp-glint.g2 { width: 7px; height: 7px; left: auto; right: 28px; top: 48px; opacity: 0.85; }
.gp-glint.g3 { width: 5px; height: 5px; left: 52px; top: auto; bottom: 34px; opacity: 0.7; }
.gift-label {
  position: absolute;
  left: 50%;
  top: calc(50% + 118px);
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  width: min(90vw, 560px);
  text-align: center;
  pointer-events: none;
}
.gift-title {
  font-size: clamp(24px, 3.2vw, 36px);
  font-weight: 700;
  letter-spacing: 6px;
  color: #fff4cc;
  text-shadow: 0 0 24px rgba(255, 205, 100, 0.85), 0 0 46px rgba(120, 224, 255, 0.55), 0 2px 4px rgba(0, 0, 0, 0.6);
}
.gift-sub { font-size: 13px; letter-spacing: 2px; color: #c9e8f6; }
.gift-tip {
  margin-top: 10px;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 2px;
  color: #08324a;
  padding: 8px 26px;
  border-radius: 999px;
  background: linear-gradient(90deg, #ffe29a, #fff0c2);
  box-shadow: 0 8px 26px rgba(255, 210, 120, 0.4);
  animation: breathe 1.8s ease-in-out infinite;
}
.gift-enter-active { transition: opacity 0.45s ease; }
.gift-leave-active { transition: opacity 0.35s ease; }
.gift-enter-from, .gift-leave-to { opacity: 0; }
@media (max-width: 640px) {
  .gift-pearl { width: 116px; height: 116px; }
  .gp-orbit { left: -26px; width: 168px; height: 168px; margin-top: -84px; }
  .gift-label { top: calc(50% + 92px); }
  .gift-title { letter-spacing: 4px; }
}

/* ---------------- 技能卡 ---------------- */
.card-wrap {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -54%);
  pointer-events: none;
  animation: cardIn 0.75s cubic-bezier(0.16, 1, 0.3, 1) both;
}
/* 卡片从水面浮上来：先缩放极小、再弹回，像被光托起来 */
@keyframes cardIn {
  0% { opacity: 0; transform: translate(-50%, -40%) scale(0.72); filter: brightness(2.2); }
  60% { opacity: 1; transform: translate(-50%, -56%) scale(1.04); filter: brightness(1.15); }
  100% { opacity: 1; transform: translate(-50%, -54%) scale(1); filter: brightness(1); }
}
.card-glow {
  position: absolute;
  inset: -120px;
  background: radial-gradient(circle, rgba(120, 226, 255, 0.32), transparent 62%);
  filter: blur(10px);
  animation: pulseGlow 2.6s ease-in-out infinite;
}
@keyframes pulseGlow { 50% { opacity: 0.55; transform: scale(1.08); } }
.skill-card {
  position: relative;
  width: 268px;
  padding: 26px 22px 20px;
  border-radius: 20px;
  text-align: center;
  color: #06364f;
  background: linear-gradient(165deg, #ffffff 0%, #e8fbff 42%, #ffe9f4 100%);
  border: 2px solid rgba(255, 255, 255, 0.95);
  box-shadow:
    0 0 0 1px rgba(120, 220, 255, 0.5),
    0 18px 50px rgba(0, 30, 60, 0.55),
    0 0 60px rgba(120, 226, 255, 0.45);
  overflow: hidden;
}
.sc-shine {
  position: absolute;
  top: -60%;
  left: -30%;
  width: 60%;
  height: 220%;
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.85), transparent);
  transform: rotate(18deg);
  animation: shine 3.2s ease-in-out infinite;
}
@keyframes shine {
  0% { left: -40%; }
  60%, 100% { left: 120%; }
}
.sc-badge {
  position: absolute;
  top: 10px;
  right: 12px;
  font-size: 10px;
  letter-spacing: 2px;
  color: #2a89b8;
  border: 1px solid rgba(60, 170, 210, 0.4);
  border-radius: 999px;
  padding: 2px 8px;
  background: rgba(255, 255, 255, 0.7);
}
.sc-icon { width: 108px; height: 108px; display: block; margin: 2px auto 6px; }
.sc-name { margin: 0; font-size: 24px; letter-spacing: 3px; color: #0a4767; }
.sc-sub {
  font-size: 10px;
  letter-spacing: 3px;
  color: #5aa8c8;
  margin-top: 4px;
}
.sc-desc { margin: 12px 0 14px; font-size: 13px; color: #2a6b88; line-height: 1.6; }
.sc-tip {
  display: inline-block;
  font-size: 12px;
  color: #fff;
  padding: 5px 16px;
  border-radius: 999px;
  background: linear-gradient(90deg, #4ec8ec, #77e0d0);
  box-shadow: 0 4px 14px rgba(78, 200, 236, 0.5);
  animation: breathe 1.8s ease-in-out infinite;
}
.card-enter-active { transition: opacity .45s, transform .45s cubic-bezier(.2, 1.4, .4, 1); }
.card-enter-from { opacity: 0; transform: translate(-50%, -54%) scale(0.72) rotate(-6deg); }
.card-leave-active { transition: opacity .3s; }
.card-leave-to { opacity: 0; }

/* ---------------- 操作提示 ---------------- */
.ctrl-hint {
  position: absolute;
  top: 22px;
  left: 24px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-width: min(560px, calc(100vw - 330px));
  padding: 7px 14px;
  border-radius: 14px;
  font-size: 12px;
  line-height: 1.6;
  color: #cfe8fa;
  background: rgba(8, 34, 64, 0.55);
  border: 1px solid rgba(150, 226, 255, 0.22);
  box-shadow: 0 4px 16px rgba(0, 20, 40, 0.35);
  backdrop-filter: blur(4px);
}
.ctrl-hint strong { color: #ffe0a0; font-weight: 600; }
.ctrl-hint span { color: #cfe8fa; }
@media (max-width: 760px) {
  .ctrl-hint { top: 12px; left: 12px; max-width: calc(100vw - 24px); font-size: 11px; }
}

/* ---------------- 提示 ---------------- */
.hint {
  position: absolute;
  left: 50%;
  bottom: 170px;
  transform: translateX(-50%);
  padding: 8px 20px;
  border-radius: 999px;
  font-size: 13px;
  color: #dff8ff;
  background: rgba(6, 38, 62, 0.66);
  border: 1px solid rgba(150, 226, 255, 0.35);
  box-shadow: 0 0 18px rgba(90, 200, 255, 0.25);
  transition: opacity .3s;
}

/* ---------------- 碎片 ---------------- */
.frag-hud {
  position: absolute;
  top: 22px;
  right: 24px;
  width: 264px;
  padding: 12px 14px 11px;
  border-radius: 14px;
  background: linear-gradient(180deg, rgba(8, 44, 72, 0.78), rgba(5, 26, 46, 0.86));
  border: 1px solid rgba(160, 230, 255, 0.3);
  box-shadow: 0 8px 26px rgba(0, 20, 40, 0.45);
  backdrop-filter: blur(4px);
}
.fh-top { display: flex; align-items: center; gap: 7px; }
.fh-gem { width: 16px; height: 16px; }
.fh-label { font-size: 12px; color: #a9d6e8; letter-spacing: 1px; }
.fh-num {
  margin-left: auto;
  font-size: 15px;
  font-weight: 600;
  color: #eafaff;
  font-family: Consolas, monospace;
}
.fh-num i { font-style: normal; font-size: 11px; color: #7fa9bd; }
.fh-bar {
  margin-top: 8px;
  height: 5px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.12);
  overflow: hidden;
}
.fh-fill {
  position: relative;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #4ec8ec, #8ff2e8 60%, #ffd27a);
  box-shadow: 0 0 10px rgba(110, 226, 255, 0.8);
  transition: width .3s ease;
  overflow: hidden;
}
/* 一道高光顺着进度条扫过去：碎片涨得快的时候能一眼看出变化 */
.fh-fill::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.85), transparent);
  transform: translateX(-100%);
  animation: barSweep 2.2s linear infinite;
}
@keyframes barSweep { to { transform: translateX(100%); } }
.fh-key {
  margin-top: 8px;
  font-size: 12px;
  color: #ffe4a3;
  text-shadow: 0 0 10px rgba(255, 200, 90, 0.5);
}

/* ---------------- 拾取 ---------------- */
.pickup {
  position: absolute;
  left: 50%;
  bottom: 150px;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 20px;
  border-radius: 999px;
  font-size: 15px;
  color: #f2feff;
  background: rgba(6, 40, 66, 0.8);
  border: 1px solid rgba(180, 240, 255, 0.4);
  box-shadow: 0 0 24px rgba(110, 220, 255, 0.35);
}
.pickup b { color: #ffe08a; font-size: 17px; }
.pickup em { font-style: normal; font-size: 11px; color: #9fd0e4; }
.pk-dot { width: 10px; height: 10px; border-radius: 50%; }
.pick-enter-active { transition: opacity .2s, transform .25s; }
.pick-leave-active { transition: opacity .5s, transform .5s; }
.pick-enter-from { opacity: 0; transform: translateX(-50%) translateY(10px); }
.pick-leave-to { opacity: 0; transform: translateX(-50%) translateY(-18px); }

/* ---------------- 敬请期待字幕 ---------------- */
.outro-wrap {
  position: absolute;
  left: 50%;
  top: 15%;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 16px;
  width: min(760px, 90vw);
  padding: 15px 24px;
  border-radius: 999px;
  background: linear-gradient(90deg, rgba(6, 30, 56, 0), rgba(8, 42, 74, 0.84) 16%, rgba(8, 42, 74, 0.84) 84%, rgba(6, 30, 56, 0));
  border-top: 1px solid rgba(255, 236, 180, 0.45);
  border-bottom: 1px solid rgba(255, 236, 180, 0.45);
  text-align: center;
}
.outro-text {
  margin: 0;
  font-size: clamp(17px, 2.1vw, 25px);
  font-weight: 600;
  letter-spacing: 3px;
  color: #fff4d6;
  text-shadow: 0 0 18px rgba(255, 214, 120, 0.75), 0 0 36px rgba(120, 224, 255, 0.5), 0 2px 4px rgba(0, 0, 0, 0.6);
  animation: outroGlow 2.4s ease-in-out infinite;
}
.outro-orn { color: #ffe29a; font-size: 18px; opacity: 0.85; animation: breathe 2.2s ease-in-out infinite; }
@keyframes outroGlow {
  50% { text-shadow: 0 0 26px rgba(255, 224, 150, 0.95), 0 0 48px rgba(130, 230, 255, 0.65), 0 2px 4px rgba(0, 0, 0, 0.6); }
}
.outro-enter-active { transition: opacity 0.6s ease, transform 0.6s cubic-bezier(0.2, 0.8, 0.2, 1); }
.outro-leave-active { transition: opacity 0.35s ease; }
.outro-enter-from { opacity: 0; transform: translate(-50%, -42%) scale(0.94); }
.outro-leave-to { opacity: 0; }

/* ---------------- 结局选择 ---------------- */
.choice-wrap {
  position: absolute;
  left: 50%;
  bottom: 11%;
  transform: translateX(-50%);
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 18px;
  width: min(520px, 92vw);
  pointer-events: none;
  z-index: 5;
}
.choice-btn {
  pointer-events: auto;
  cursor: pointer;
  flex: 1 1 170px;
  min-width: 160px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 12px 22px 10px;
  border-radius: 18px;
  border: 1px solid transparent;
  font-family: inherit;
  transition: transform 0.18s ease, filter 0.18s ease, box-shadow 0.18s ease;
}
.choice-btn:hover { transform: translateY(-2px) scale(1.03); filter: brightness(1.08); }
.choice-btn:active { transform: translateY(0) scale(0.99); }
.cb-icon { font-size: 15px; line-height: 1; }
.cb-main { font-size: 17px; font-weight: 700; letter-spacing: 3px; }
.cb-sub { font-size: 10px; letter-spacing: 1px; opacity: 0.78; }
.choice-btn.finish {
  color: #082f49;
  background: linear-gradient(160deg, #fff7d8 0%, #ffe29a 48%, #ffc76e 100%);
  border-color: rgba(255, 255, 255, 0.85);
  box-shadow: 0 10px 26px rgba(255, 190, 80, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.85);
}
.choice-btn.replay {
  color: #eafcff;
  background: linear-gradient(160deg, rgba(32, 120, 160, 0.92), rgba(10, 52, 88, 0.94));
  border-color: rgba(150, 236, 255, 0.65);
  box-shadow: 0 10px 26px rgba(40, 170, 220, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.25);
}
.choice-enter-active { transition: opacity 0.5s ease, transform 0.5s cubic-bezier(0.2, 1.2, 0.3, 1); }
.choice-leave-active { transition: opacity 0.3s ease; }
.choice-enter-from { opacity: 0; transform: translateX(-50%) translateY(16px) scale(0.94); }
.choice-leave-to { opacity: 0; }

/* ---------------- 顺利通关 + 彩带 ---------------- */
.victory-wrap {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: radial-gradient(ellipse at 50% 44%, rgba(12, 54, 94, 0.42), rgba(2, 10, 24, 0.68));
  pointer-events: auto;
  overflow: hidden;
}
.victory-card {
  position: relative;
  z-index: 4;
  width: min(460px, 88vw);
  padding: 32px 38px 30px;
  text-align: center;
  border-radius: 28px;
  color: #eafaff;
  background: linear-gradient(165deg, rgba(18, 74, 108, 0.94), rgba(6, 26, 50, 0.97));
  border: 2px solid rgba(255, 224, 150, 0.62);
  box-shadow:
    0 0 0 1px rgba(140, 236, 255, 0.28),
    0 24px 70px rgba(0, 12, 30, 0.62),
    0 0 70px rgba(90, 205, 255, 0.35),
    inset 0 1px 0 rgba(255, 255, 255, 0.25);
  animation: victoryPop 0.7s cubic-bezier(0.2, 1.3, 0.35, 1) both;
}
@keyframes victoryPop {
  0% { opacity: 0; transform: scale(0.82) translateY(18px); }
  100% { opacity: 1; transform: scale(1) translateY(0); }
}
.vc-halo { position: absolute; inset: -2px; border-radius: inherit; pointer-events: none; box-shadow: inset 0 0 42px rgba(255, 221, 140, 0.16); }
.vc-top { font-size: 12px; letter-spacing: 6px; color: #ffe4a6; opacity: 0.9; }
.vc-pearl {
  width: 84px;
  height: 84px;
  margin: 12px auto 10px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: radial-gradient(circle at 34% 27%, #fff 0 8%, #e8ffff 19%, #9de9f4 43%, #6379c4 68%, #26356c 100%);
  box-shadow: 0 0 30px rgba(145, 231, 255, 0.75), inset -9px -10px 18px rgba(29, 34, 88, 0.48);
  animation: pearlFloat 2.6s ease-in-out infinite;
}
.vc-pearl span { width: 22px; height: 22px; border-radius: 50%; background: rgba(255, 255, 255, 0.9); filter: blur(7px); }
@keyframes pearlFloat { 50% { transform: translateY(-5px) scale(1.04); } }
.victory-card h2 {
  margin: 4px 0 10px;
  font-size: 34px;
  letter-spacing: 8px;
  color: #fff4cc;
  text-shadow: 0 0 22px rgba(255, 210, 110, 0.72), 0 2px 4px rgba(0, 0, 0, 0.45);
}
.vc-sub { margin: 0 0 22px; font-size: 14px; line-height: 1.9; color: #c3e2f0; letter-spacing: 0.6px; }
.vc-actions { display: flex; justify-content: center; gap: 14px; flex-wrap: wrap; }
.done-btn {
  pointer-events: auto;
  cursor: pointer;
  border: none;
  padding: 10px 30px;
  border-radius: 999px;
  font-family: inherit;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 2px;
  color: #053248;
  background: linear-gradient(90deg, #ffe29a, #fff0c2);
  box-shadow: 0 8px 24px rgba(255, 210, 120, 0.38);
  transition: transform 0.16s ease, filter 0.16s ease;
}
.done-btn:hover { filter: brightness(1.06); transform: translateY(-1px); }
.done-btn.ghost {
  color: #d8f4ff;
  background: rgba(10, 54, 84, 0.7);
  border: 1px solid rgba(160, 232, 255, 0.5);
  box-shadow: none;
}
.confetti { position: absolute; inset: 0; overflow: hidden; pointer-events: none; z-index: 6; }
.confetti i {
  position: absolute;
  top: -10vh;
  display: block;
  opacity: 0;
  animation-name: confettiFall;
  animation-timing-function: linear;
  animation-iteration-count: infinite;
  will-change: transform, opacity;
}
@keyframes confettiFall {
  0% { opacity: 0; transform: translate3d(0, -12vh, 0) rotate(0deg) rotateY(0deg); }
  6% { opacity: 1; }
  35% { transform: translate3d(var(--sway), 30vh, 0) rotate(calc(var(--rot) + 200deg)) rotateY(360deg); }
  70% { transform: translate3d(calc(var(--sway) * -0.7), 74vh, 0) rotate(calc(var(--rot) + 520deg)) rotateY(720deg); }
  100% { opacity: 0.95; transform: translate3d(calc(var(--sway) * 0.35), 116vh, 0) rotate(calc(var(--rot) + 880deg)) rotateY(1080deg); }
}
@media (max-width: 640px) {
  .choice-wrap { bottom: 8%; gap: 12px; }
  .choice-btn { min-width: 140px; padding: 10px 14px 9px; }
  .victory-card { padding: 26px 22px 24px; }
  .victory-card h2 { font-size: 28px; letter-spacing: 6px; }
}

.leave-btn {
  pointer-events: auto;
  position: absolute;
  right: 24px;
  bottom: 24px;
  cursor: pointer;
  border: 1px solid rgba(180, 230, 255, 0.4);
  background: rgba(6, 34, 56, 0.66);
  color: #cfeaf5;
  font-size: 12px;
  padding: 8px 16px;
  border-radius: 999px;
  backdrop-filter: blur(4px);
}
.leave-btn:hover { background: rgba(10, 50, 80, 0.85); }

.fade-enter-active, .fade-leave-active { transition: opacity .4s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
</style>
