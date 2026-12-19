<script setup>
import bgUrl from '../assets/menu-bg.jpg'

defineProps({ resume: Boolean, loading: Boolean, waitSec: { type: Number, default: 0 }, done: { type: Number, default: 0 }, total: { type: Number, default: 0 } })
defineEmits(['start', 'invite'])
</script>

<template>
  <div class="start-scene">
    <!-- 主视觉 -->
    <div class="scene-bg" :style="{ backgroundImage: `url(${bgUrl})` }"></div>

    <!-- 压光：保证标题与按钮可读 -->
    <div class="scene-tint" aria-hidden="true"></div>
    <div class="scene-spot" aria-hidden="true"></div>

    <!-- 漂浮光点 -->
    <div class="motes" aria-hidden="true">
      <span v-for="n in 16" :key="n" :class="'mote m' + n"></span>
    </div>

    <!-- 标题与按钮 -->
    <div class="start-content">
      <div class="title-box">
        <span class="title-echo" aria-hidden="true">奇幻岛屿</span>
        <span class="title-rim" aria-hidden="true">奇幻岛屿</span>
        <span class="title-edge" aria-hidden="true">奇幻岛屿</span>
        <h1 class="game-title">奇幻岛屿</h1>
      </div>
      <p class="title-sub">扬 帆 出 海 · 捕 鱼 为 生 · 探 寻 深 海 的 秘 密</p>
      <button class="btn-start" :class="{ 'is-loading': loading }" :disabled="loading" @click="$emit('start')">
        <span class="btn-glow" aria-hidden="true"></span>
        <span class="btn-txt">{{ loading ? `模型载入中…${total ? ` ${done}/${total}` : ''}${waitSec > 2 ? ` · ${waitSec}s` : ''}` : resume ? '继续冒险' : '开始冒险' }}</span>
      </button>
      <button class="btn-invite" data-testid="btn-invite" @click="$emit('invite')">
        <span class="btn-invite-ico" aria-hidden="true">👥</span>
        <span>邀请好友联机</span>
      </button>
      <p class="start-tip">{{ loading ? (waitSec > 15 ? '正在载入全部模型（角色、鱼群、木船与海岛环境），网络较慢，请再稍候片刻…' : '正在载入全部模型（角色、鱼群、木船与海岛环境），请稍候…') : 'WASD 航行 · 空格捕鱼 · 升级渔具可解锁神秘海域 · 支持双人联机' }}</p>
    </div>
  </div>
</template>

<style scoped>
/* 标题美术字（方正舒体子集，仅含标题与按钮用字） */
@font-face {
  font-family: 'DeepSeaBrush';
  src: url('../assets/fonts/deepsea-brush.woff2') format('woff2');
  font-display: swap;
  font-weight: 400;
}

.start-scene {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: #0a5c8f;
}

/* ---------- 背景主视觉 ---------- */
.scene-bg {
  position: absolute;
  inset: -2%;
  background-size: cover;
  background-position: 50% 46%;
  background-repeat: no-repeat;
  transform-origin: 52% 44%;
  animation: kenBurns 34s ease-in-out infinite alternate;
  will-change: transform;
}
@keyframes kenBurns {
  0% { transform: scale(1.02) translate3d(0, 0, 0); }
  100% { transform: scale(1.09) translate3d(-1.2%, -1%, 0); }
}

/* 整体压暗 + 底部渐深，让文字有托底 */
.scene-tint {
  position: absolute;
  inset: 0;
  background:
    linear-gradient(180deg, rgba(2, 26, 48, 0.34) 0%, rgba(2, 26, 48, 0) 22%, rgba(2, 26, 48, 0.06) 52%, rgba(2, 26, 48, 0.5) 100%),
    radial-gradient(ellipse 78% 62% at 50% 50%, rgba(2, 24, 46, 0.06), rgba(2, 24, 46, 0.42) 100%);
  pointer-events: none;
}
/* 标题背后的一块柔光暗影 */
.scene-spot {
  position: absolute;
  left: 50%;
  top: 46%;
  width: 74%;
  height: 56%;
  transform: translate(-50%, -50%);
  background: radial-gradient(ellipse at center, rgba(1, 20, 40, 0.46), rgba(1, 20, 40, 0.14) 52%, rgba(1, 20, 40, 0) 74%);
  pointer-events: none;
}

/* ---------- 内容 ---------- */
.start-content {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding-bottom: 26px;
  text-align: center;
}

.title-box {
  position: relative;
  display: inline-block;
  animation: titleIn 1.1s cubic-bezier(0.2, 1.1, 0.3, 1) both, titleFloat 5s ease-in-out 1.1s infinite;
}
.game-title,
.title-edge,
.title-rim,
.title-echo {
  display: block;
  margin: 0;
  font-family: 'DeepSeaBrush', 'FZShuTi', '方正舒体', 'STXingkai', '华文行楷', 'PingFang SC', sans-serif;
  font-size: clamp(62px, 9.6vw, 138px);
  line-height: 1.16;
  letter-spacing: 0.025em;
  padding-left: 0.025em;
  font-weight: 400;
  white-space: nowrap;
  user-select: none;
  -webkit-font-smoothing: antialiased;
}
.title-edge,
.title-rim,
.title-echo {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
/* 字面：深蓝渐变（顶部水感高光，底部沉入墨蓝） */
.game-title {
  position: relative;
  z-index: 3;
  background: linear-gradient(
    178deg,
    #8fc9ee 0%,
    #4a8ecb 8%,
    #2a6cae 18%,
    #1a5289 30%,
    #16457f 44%,
    #0b2c5b 64%,
    #061c3f 86%,
    #020c22 100%
  );
  background-size: 100% 260%;
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  animation: titleShimmer 9s ease-in-out infinite;
}
/* 浅蓝色描边 */
.title-edge {
  z-index: 2;
  color: #baf1ff;
  -webkit-text-stroke: 0.086em #b7f0ff;
  filter:
    drop-shadow(0 0 3px rgba(178, 242, 255, 0.7))
    drop-shadow(0 0 20px rgba(88, 198, 255, 0.42));
}
/* 最外层深藏青细边 + 立体投影（在最短面，不会糊住浅蓝边） */
.title-rim {
  z-index: 1;
  color: #051b36;
  -webkit-text-stroke: 0.112em #061e3a;
  filter:
    drop-shadow(0 6px 0 rgba(3, 16, 34, 0.55))
    drop-shadow(0 16px 26px rgba(2, 12, 28, 0.55))
    drop-shadow(0 30px 54px rgba(1, 8, 22, 0.42));
}
.title-echo {
  z-index: 0;
  color: #79e4ff;
  opacity: 0.42;
  filter: blur(34px);
  transform: translateY(6px);
}
@keyframes titleShimmer {
  0%, 100% { background-position: 50% 0%; }
  50% { background-position: 50% 22%; }
}
@keyframes titleIn {
  0% { opacity: 0; transform: translateY(30px) scale(0.9); }
  100% { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes titleFloat {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-9px); }
}

.title-sub {
  margin: 4px 0 0;
  font-size: clamp(12px, 1.3vw, 17px);
  letter-spacing: 0.3em;
  color: #eafcff;
  text-shadow: 0 2px 14px rgba(1, 24, 44, 1), 0 0 26px rgba(90, 220, 255, 0.45);
  animation: subIn 1s ease-out 0.35s both;
}
@keyframes subIn {
  from { opacity: 0; transform: translateY(10px); }
  to { opacity: 1; transform: translateY(0); }
}

/* ---------- 开始按钮 ---------- */
.btn-start {
  position: relative;
  margin-top: 44px;
  padding: 0;
  width: clamp(232px, 20vw, 296px);
  height: clamp(58px, 6.2vw, 74px);
  border: none;
  border-radius: 999px;
  background: linear-gradient(180deg, #fff9e2 0%, #ffd873 38%, #f7a93b 72%, #df7a11 100%);
  cursor: pointer;
  overflow: hidden;
  box-shadow:
    0 0 0 3px rgba(255, 255, 255, 0.9),
    0 0 0 7px rgba(8, 52, 88, 0.32),
    0 18px 46px rgba(0, 26, 52, 0.55),
    0 0 58px rgba(255, 196, 92, 0.45);
  transition: transform 0.2s cubic-bezier(0.2, 1.4, 0.4, 1), box-shadow 0.24s;
  animation: btnIn 0.9s cubic-bezier(0.2, 1.2, 0.3, 1) 0.55s both, btnBreath 3s ease-in-out 1.4s infinite;
}
.btn-start:disabled { cursor: progress; filter: saturate(0.72) brightness(0.96); animation: none; }
.btn-txt {
  position: relative;
  z-index: 2;
  display: block;
  font-size: clamp(19px, 1.95vw, 26px);
  font-weight: 900;
  letter-spacing: 0.24em;
  padding-left: 0.24em;
  color: #06304f;
  text-shadow: 0 1px 0 rgba(255, 255, 255, 0.75);
}
.btn-glow {
  position: absolute;
  top: 0;
  left: -60%;
  width: 45%;
  height: 100%;
  background: linear-gradient(100deg, transparent, rgba(255, 255, 255, 0.9), transparent);
  transform: skewX(-18deg);
  animation: btnSweep 3.6s ease-in-out 1.6s infinite;
}
@keyframes btnSweep {
  0% { left: -60%; }
  55%, 100% { left: 130%; }
}
.btn-start:hover {
  transform: translateY(-5px) scale(1.045);
  box-shadow:
    0 0 0 3px rgba(255, 255, 255, 1),
    0 0 0 7px rgba(8, 52, 88, 0.32),
    0 24px 60px rgba(0, 26, 52, 0.6),
    0 0 92px rgba(255, 210, 120, 0.85);
}
.btn-start:active {
  transform: translateY(-1px) scale(0.99);
}
@keyframes btnIn {
  0% { opacity: 0; transform: translateY(18px) scale(0.92); }
  100% { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes btnBreath {
  0%, 100% {
    box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.9), 0 0 0 7px rgba(8, 52, 88, 0.32),
      0 18px 46px rgba(0, 26, 52, 0.55), 0 0 46px rgba(255, 196, 92, 0.35);
  }
  50% {
    box-shadow: 0 0 0 3px rgba(255, 255, 255, 1), 0 0 0 7px rgba(8, 52, 88, 0.32),
      0 20px 52px rgba(0, 26, 52, 0.6), 0 0 80px rgba(255, 214, 130, 0.72);
  }
}

/* ---------- 邀请好友联机按钮：比主按钮小一号的玻璃拟态胶囊 ---------- */
.btn-invite {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  margin-top: 16px;
  padding: 10px 26px;
  border-radius: 999px;
  border: 1.5px solid rgba(160, 232, 255, 0.72);
  background: linear-gradient(180deg, rgba(24, 104, 164, 0.82), rgba(8, 52, 98, 0.88));
  color: #e8fbff;
  font-size: clamp(14px, 1.3vw, 17px);
  font-weight: 800;
  letter-spacing: 0.16em;
  cursor: pointer;
  box-shadow: 0 10px 30px rgba(0, 22, 50, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.28), 0 0 26px rgba(90, 205, 255, 0.28);
  text-shadow: 0 1px 8px rgba(0, 30, 60, 0.8);
  transition: transform 0.18s cubic-bezier(0.2, 1.4, 0.4, 1), box-shadow 0.2s, background 0.2s;
  animation: subIn 1s ease-out 0.8s both;
}
.btn-invite-ico { font-size: 1.1em; filter: drop-shadow(0 2px 6px rgba(0, 20, 40, 0.6)); }
.btn-invite:hover {
  transform: translateY(-3px) scale(1.035);
  background: linear-gradient(180deg, rgba(40, 136, 200, 0.92), rgba(12, 70, 124, 0.94));
  box-shadow: 0 16px 38px rgba(0, 22, 50, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.35), 0 0 40px rgba(110, 220, 255, 0.5);
}
.btn-invite:active { transform: translateY(-1px) scale(0.99); }

.start-tip {
  margin: 20px 0 0;
  font-size: 12.5px;
  letter-spacing: 0.12em;
  color: rgba(228, 247, 255, 0.78);
  text-shadow: 0 2px 12px rgba(1, 20, 40, 0.95);
  animation: subIn 1s ease-out 0.9s both;
}

/* ---------- 漂浮光点 ---------- */
.motes {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.mote {
  position: absolute;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: radial-gradient(circle, #ffffff, rgba(200, 240, 255, 0.5) 55%, rgba(180, 230, 255, 0));
  animation: moteRise linear infinite;
  opacity: 0;
}
@keyframes moteRise {
  0% { transform: translateY(0) scale(0.7); opacity: 0; }
  15% { opacity: 0.85; }
  80% { opacity: 0.55; }
  100% { transform: translateY(-160px) scale(1.15); opacity: 0; }
}
.m1  { left: 12%; top: 62%; animation-duration: 9s;  animation-delay: 0.2s; }
.m2  { left: 20%; top: 78%; animation-duration: 12s; animation-delay: 1.6s; width: 4px; height: 4px; }
.m3  { left: 28%; top: 48%; animation-duration: 10s; animation-delay: 3.1s; }
.m4  { left: 35%; top: 72%; animation-duration: 13s; animation-delay: 0.9s; width: 3px; height: 3px; }
.m5  { left: 44%; top: 58%; animation-duration: 11s; animation-delay: 4.4s; }
.m6  { left: 52%; top: 80%; animation-duration: 14s; animation-delay: 2.2s; width: 4px; height: 4px; }
.m7  { left: 60%; top: 52%; animation-duration: 9.5s; animation-delay: 5.1s; }
.m8  { left: 68%; top: 74%; animation-duration: 12.5s; animation-delay: 3.6s; width: 3px; height: 3px; }
.m9  { left: 74%; top: 44%; animation-duration: 10.5s; animation-delay: 1.2s; }
.m10 { left: 82%; top: 66%; animation-duration: 13.5s; animation-delay: 4.8s; width: 4px; height: 4px; }
.m11 { left: 88%; top: 38%; animation-duration: 11.5s; animation-delay: 2.7s; }
.m12 { left: 16%; top: 36%; animation-duration: 12s; animation-delay: 5.6s; width: 3px; height: 3px; }
.m13 { left: 40%; top: 28%; animation-duration: 10s; animation-delay: 0.6s; }
.m14 { left: 64%; top: 26%; animation-duration: 13s; animation-delay: 3.9s; width: 4px; height: 4px; }
.m15 { left: 6%;  top: 50%; animation-duration: 11s; animation-delay: 6.2s; }
.m16 { left: 94%; top: 56%; animation-duration: 12s; animation-delay: 1.9s; width: 3px; height: 3px; }

@media (prefers-reduced-motion: reduce) {
  .scene-bg, .title-box, .btn-start, .btn-glow, .btn-invite, .mote { animation: none; }
  .mote { display: none; }
}
</style>
