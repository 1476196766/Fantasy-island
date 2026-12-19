<script setup>
/**
 * ============================================================
 *  联机大厅弹窗
 *  入口：房间号（6 位数字）创建 / 加入 → 输入 ID → 选模式 → 开始
 *  所有网络动作交给 App.vue；这里只负责界面与输入校验
 * ============================================================
 */
import { ref, computed } from 'vue'

const props = defineProps({
  mp: { type: Object, required: true },
})
const emit = defineEmits(['close', 'host', 'join', 'mode', 'start', 'leave', 'clear-error'])

function randomCode() {
  return String(Math.floor(100000 + Math.random() * 900000))
}
const createCode = ref(randomCode())
const joinCode = ref('')
const tab = ref('create') // 小屏上用标签切换；宽屏两栏同时显示

const idOk = computed(() => props.mp.id.trim().length > 0)
const createOk = computed(() => /^\d{6}$/.test(createCode.value))
const joinOk = computed(() => /^\d{6}$/.test(joinCode.value))

function onIdInput(e) {
  props.mp.id = String(e.target.value || '').slice(0, 10)
  emit('clear-error')
}
function onCodeInput(which, e) {
  const v = String(e.target.value || '').replace(/\D/g, '').slice(0, 6)
  if (which === 'create') createCode.value = v
  else joinCode.value = v
  e.target.value = v
  emit('clear-error')
}
function shuffleCode() {
  createCode.value = randomCode()
  emit('clear-error')
}
function doHost() {
  if (!createOk.value || props.mp.busy) return
  emit('host', { code: createCode.value, id: props.mp.id.trim() })
}
function doJoin() {
  if (!joinOk.value || props.mp.busy) return
  emit('join', { code: joinCode.value, id: props.mp.id.trim() })
}
function closeOrLeave() {
  if (props.mp.busy) return
  if (props.mp.role) emit('leave')
  else emit('close')
}
function pickMode(mode) {
  if (props.mp.role !== 'host' || props.mp.busy) return
  emit('mode', mode)
}
const isHost = computed(() => props.mp.role === 'host')
const isGuest = computed(() => props.mp.role === 'guest')
</script>

<template>
  <transition name="mpfade">
    <div v-if="mp.open" class="mp-overlay" role="dialog" aria-modal="true" aria-label="好友联机" data-testid="mp-lobby">
      <div class="mp-card">
        <button class="mp-close" title="关闭" data-testid="mp-close-btn" @click="closeOrLeave">✕</button>

        <!-- ==================== 第一步：起 ID + 创建 / 加入 ==================== -->
        <template v-if="!mp.role">
          <div class="mp-head">
            <div class="mp-ico">👥</div>
            <div>
              <h2>好友联机</h2>
              <p>两台电脑一起出海：创建房间，把 6 位房间号告诉好友，好友加入即可同游。</p>
            </div>
          </div>

          <label class="mp-field">
            <span class="mp-label">我的 ID <em>（好友会看到这个名字）</em></span>
            <input
              class="mp-input"
              data-testid="mp-id-input"
              type="text"
              maxlength="10"
              autocomplete="off"
              spellcheck="false"
              placeholder="先给自己起个 ID，例如：小海獭"
              :value="mp.id"
              @input="onIdInput"
            />
          </label>
          <p v-if="!idOk" class="mp-warn">先起一个 ID，才能创建或加入房间</p>

          <div class="mp-tabs" role="tablist">
            <button role="tab" :aria-selected="tab === 'create'" :class="{ on: tab === 'create' }" @click="tab = 'create'">创建房间</button>
            <button role="tab" :aria-selected="tab === 'join'" :class="{ on: tab === 'join' }" @click="tab = 'join'">加入房间</button>
          </div>

          <div class="mp-panels" :class="tab">
            <!-- 创建房间 -->
            <section class="mp-panel create">
              <h3><span>①</span> 创建房间<em>（我来当房主）</em></h3>
              <p class="mp-desc">自己定一个 6 位数字房间号，创建后把号码告诉好友，等好友加入。</p>
              <div class="mp-code-row">
                <input
                  class="mp-input mp-code"
                  data-testid="mp-create-code"
                  type="text"
                  inputmode="numeric"
                  autocomplete="off"
                  maxlength="6"
                  placeholder="6 位数字"
                  :value="createCode"
                  @input="onCodeInput('create', $event)"
                />
                <button class="mp-ghost" title="换一个随机号码" @click="shuffleCode">🎲 换一个</button>
              </div>
              <p class="mp-hint" :class="{ bad: createCode.length > 0 && !createOk }">
                {{ createOk ? `房间号：${createCode}` : '房间号必须是 6 位数字（0–9）' }}
              </p>
              <button class="mp-go host" data-testid="mp-host-btn" :disabled="mp.busy || !createOk" @click="doHost">
                {{ mp.busy ? '正在连接联机服务…' : '🏠 创建房间' }}
              </button>
            </section>

            <!-- 加入房间 -->
            <section class="mp-panel join">
              <h3><span>②</span> 加入房间<em>（好友已经建好房间）</em></h3>
              <p class="mp-desc">输入好友告诉你的 6 位房间号，直接进他的房间。</p>
              <div class="mp-code-row">
                <input
                  class="mp-input mp-code"
                  data-testid="mp-join-code"
                  type="text"
                  inputmode="numeric"
                  autocomplete="off"
                  maxlength="6"
                  placeholder="输入 6 位房间号"
                  :value="joinCode"
                  @input="onCodeInput('join', $event)"
                />
              </div>
              <p class="mp-hint" :class="{ bad: joinCode.length > 0 && !joinOk }">
                {{ joinOk ? '将加入房间：' + joinCode : '房间号是好友创建房间时填的 6 位数字' }}
              </p>
              <button class="mp-go join" data-testid="mp-join-btn" :disabled="mp.busy || !joinOk" @click="doJoin">
                {{ mp.busy ? '正在查找房间…' : '🔑 加入房间' }}
              </button>
            </section>
          </div>

          <p v-if="mp.error" class="mp-error" data-testid="mp-error">⚠️ {{ mp.error }}</p>

          <div class="mp-foot">
            <span>两台电脑都联网即可联机（云端房间中继，无需同一 WiFi）</span>
          </div>
        </template>

        <!-- ==================== 第二步：房间大厅 ==================== -->
        <template v-else>
          <div class="mp-head">
            <div class="mp-ico">{{ isHost ? '🏠' : '🔑' }}</div>
            <div>
              <h2>{{ isHost ? '房间已创建' : '已加入房间' }}</h2>
              <p v-if="isHost">把下面的 6 位房间号告诉好友，让他在自己的电脑上点“加入房间”输入同样的号码。</p>
              <p v-else>已连上房主的房间，等房主选择模式并开始游戏。</p>
            </div>
          </div>

          <div class="mp-room-code">
            <span>房间号</span>
            <b data-testid="mp-room-code">{{ mp.code }}</b>
            <button
              class="mp-ghost"
              title="复制房间号"
              @click="navigator.clipboard?.writeText(mp.code).catch(() => {})"
            >📋 复制</button>
          </div>

          <div class="mp-players">
            <div class="mp-player me">
              <span class="mp-avatar">{{ isHost ? '👑' : '⛵' }}</span>
              <div>
                <b>{{ mp.id }}</b>
                <em>我 · {{ isHost ? '房主' : '好友' }}</em>
              </div>
            </div>
            <div class="mp-vs">＋</div>
            <div class="mp-player friend" :class="{ on: !!mp.partner }" data-testid="mp-partner">
              <span class="mp-avatar">{{ mp.partner ? '⛵' : '⏳' }}</span>
              <div v-if="mp.partner">
                <b>{{ mp.partner.name || mp.partner.id }}</b>
                <em>好友 · {{ isHost ? '已加入' : '房主' }}</em>
              </div>
              <div v-else class="waiting">
                <b>等待好友加入…</b>
                <em>好友在自己的电脑上输入房间号 {{ mp.code }}</em>
              </div>
            </div>
          </div>

          <div class="mp-modes">
            <div class="mp-modes-head">
              <h3>选择玩法</h3>
              <span v-if="isGuest">由房主选择</span>
              <span v-else>点击切换</span>
            </div>
            <div class="mp-mode-grid" role="radiogroup" aria-label="联机玩法">
              <button
                class="mp-mode coop"
                role="radio"
                data-testid="mp-mode-coop"
                :aria-checked="mp.mode === 'coop'"
                :class="{ on: mp.mode === 'coop', locked: isGuest }"
                :disabled="isGuest"
                @click="pickMode('coop')"
              >
                <span class="mm-ico">🤝</span>
                <b>互助模式</b>
                <p>两个人一起捕鱼，<strong>金币共同拥有</strong>；谁在渔具摊都能用共享金币升级全队渔具。集齐渔具后，<strong>两人一起把船开到时空漩涡旁</strong>，一起进入人鱼王国。</p>
              </button>
              <button
                class="mp-mode race"
                role="radio"
                data-testid="mp-mode-race"
                :aria-checked="mp.mode === 'race'"
                :class="{ on: mp.mode === 'race', locked: isGuest }"
                :disabled="isGuest"
                @click="pickMode('race')"
              >
                <span class="mm-ico">🏁</span>
                <b>竞争模式</b>
                <p>各自捕鱼、各自攒金币升级渔具。谁先捕到足够的鱼、<strong>换齐全部渔具</strong>（Lv5 黄金渔网），谁就获胜，并能打开时空漩涡进入人鱼王国。</p>
              </button>
            </div>
          </div>

          <p v-if="mp.error" class="mp-error" data-testid="mp-error">⚠️ {{ mp.error }}</p>

          <div class="mp-room-actions">
            <button v-if="isHost" class="mp-go host" data-testid="mp-start-btn" :disabled="!mp.partner || mp.busy" @click="emit('start')">
              {{ mp.partner ? `▶ 开始游戏（${mp.mode === 'coop' ? '互助模式' : '竞争模式'}）` : '等待好友加入后可开始' }}
            </button>
            <div v-else class="mp-wait-start" data-testid="mp-wait-start">
              <span class="dot"></span> 等待房主开始游戏…
            </div>
            <button class="mp-ghost leave" data-testid="mp-leave-btn" @click="emit('leave')">离开房间</button>
          </div>
        </template>
      </div>
    </div>
  </transition>
</template>

<style scoped>
.mpfade-enter-active, .mpfade-leave-active { transition: opacity 0.22s ease; }
.mpfade-enter-from, .mpfade-leave-to { opacity: 0; }

.mp-overlay {
  position: absolute;
  inset: 0;
  z-index: 80;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(2, 16, 36, 0.62);
  backdrop-filter: blur(6px);
  box-sizing: border-box;
}
.mp-card {
  position: relative;
  width: min(760px, 96vw);
  max-height: 94vh;
  overflow: auto;
  box-sizing: border-box;
  padding: 26px 28px 20px;
  border-radius: 22px;
  color: #eaf6ff;
  background:
    radial-gradient(120% 90% at 10% 0%, rgba(46, 140, 205, 0.35), transparent 55%),
    linear-gradient(160deg, rgba(10, 46, 84, 0.97), rgba(4, 22, 46, 0.98));
  border: 1px solid rgba(140, 205, 255, 0.4);
  box-shadow: 0 26px 80px rgba(0, 12, 30, 0.7), inset 0 1px 0 rgba(255, 255, 255, 0.12);
  scrollbar-width: thin;
}
.mp-close {
  position: absolute;
  top: 14px;
  right: 16px;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 1px solid rgba(140, 205, 255, 0.35);
  background: rgba(255, 255, 255, 0.08);
  color: #cfe8fa;
  font-size: 15px;
  cursor: pointer;
}
.mp-close:hover { background: rgba(255, 255, 255, 0.18); }

.mp-head { display: flex; gap: 14px; align-items: flex-start; padding-right: 34px; }
.mp-ico {
  flex: none;
  width: 52px;
  height: 52px;
  display: grid;
  place-items: center;
  font-size: 28px;
  border-radius: 16px;
  background: linear-gradient(160deg, rgba(90, 190, 255, 0.35), rgba(30, 100, 170, 0.25));
  border: 1px solid rgba(140, 205, 255, 0.4);
}
.mp-head h2 { margin: 2px 0 4px; font-size: 24px; letter-spacing: 2px; color: #fff; }
.mp-head p { margin: 0; font-size: 13px; line-height: 1.65; color: #b7d8ef; }

.mp-field { display: block; margin-top: 18px; }
.mp-label { display: block; margin-bottom: 7px; font-size: 13.5px; font-weight: 700; color: #d8efff; letter-spacing: 1px; }
.mp-label em { font-style: normal; font-weight: 400; color: #8fb8d6; font-size: 12px; }
.mp-input {
  width: 100%;
  box-sizing: border-box;
  padding: 12px 15px;
  border-radius: 13px;
  border: 1.5px solid rgba(140, 205, 255, 0.38);
  background: rgba(3, 20, 42, 0.72);
  color: #fff;
  font-size: 16px;
  outline: none;
  transition: border-color 0.15s, box-shadow 0.15s;
}
.mp-input::placeholder { color: #6f95b3; }
.mp-input:focus { border-color: #7fdcff; box-shadow: 0 0 0 3px rgba(90, 190, 255, 0.22); }
.mp-warn { margin: 7px 0 0; font-size: 12px; color: #ffd48a; }

.mp-tabs { display: none; gap: 8px; margin-top: 16px; }
.mp-tabs button {
  flex: 1;
  padding: 9px 0;
  border-radius: 11px;
  border: 1px solid rgba(140, 205, 255, 0.3);
  background: rgba(255, 255, 255, 0.06);
  color: #b7d8ef;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
}
.mp-tabs button.on { background: linear-gradient(180deg, #7fd2ff, #2f8fe0); color: #04223d; border-color: rgba(255, 255, 255, 0.6); }

.mp-panels { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 16px; }
.mp-panel {
  display: flex;
  flex-direction: column;
  padding: 16px 16px 15px;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.055);
  border: 1px solid rgba(140, 205, 255, 0.22);
}
.mp-panel.create { border-color: rgba(255, 205, 110, 0.32); background: rgba(255, 196, 92, 0.06); }
.mp-panel.join { border-color: rgba(110, 225, 255, 0.3); background: rgba(80, 190, 255, 0.06); }
.mp-panel h3 { margin: 0 0 6px; font-size: 16px; color: #fff; letter-spacing: 1px; }
.mp-panel h3 span { display: inline-grid; place-items: center; width: 22px; height: 22px; margin-right: 6px; border-radius: 50%; background: rgba(140, 205, 255, 0.25); font-size: 12px; color: #bfe9ff; vertical-align: 1px; }
.mp-panel h3 em { font-style: normal; font-weight: 400; font-size: 12px; color: #90b8d6; margin-left: 4px; }
.mp-desc { margin: 0 0 11px; font-size: 12.5px; line-height: 1.6; color: #a9cde6; min-height: 40px; }
.mp-code-row { display: flex; gap: 8px; }
.mp-code {
  font-family: 'Consolas', 'SF Mono', 'Menlo', monospace;
  font-size: 24px;
  font-weight: 800;
  letter-spacing: 0.32em;
  text-align: center;
  padding: 10px 8px 10px 16px;
  color: #ffe9b0;
}
.mp-panel.join .mp-code { color: #c8f2ff; }
.mp-hint { margin: 8px 0 12px; font-size: 12px; color: #8fb8d6; min-height: 17px; }
.mp-hint.bad { color: #ffb38a; }
.mp-ghost {
  flex: none;
  padding: 0 12px;
  border-radius: 11px;
  border: 1px solid rgba(140, 205, 255, 0.32);
  background: rgba(255, 255, 255, 0.07);
  color: #cfe8fa;
  font-size: 12.5px;
  cursor: pointer;
  white-space: nowrap;
}
.mp-ghost:hover { background: rgba(255, 255, 255, 0.16); }
.mp-go {
  width: 100%;
  margin-top: auto;
  padding: 12px 10px;
  border-radius: 26px;
  border: 2px solid rgba(255, 255, 255, 0.5);
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 1.5px;
  cursor: pointer;
  transition: transform 0.15s, box-shadow 0.15s, filter 0.15s;
}
.mp-go.host { color: #3a2400; background: linear-gradient(180deg, #fff0be, #ffc94d 45%, #f29d21); box-shadow: 0 8px 26px rgba(255, 180, 50, 0.35); }
.mp-go.join { color: #032238; background: linear-gradient(180deg, #c9f1ff, #55bdf7 50%, #2a8ad8); box-shadow: 0 8px 26px rgba(60, 170, 255, 0.35); }
.mp-go:hover:not(:disabled) { transform: translateY(-2px); filter: brightness(1.06); }
.mp-go:disabled { opacity: 0.5; cursor: not-allowed; filter: grayscale(0.25); }

.mp-error {
  margin: 12px 0 0;
  padding: 10px 14px;
  border-radius: 12px;
  background: rgba(255, 90, 80, 0.14);
  border: 1px solid rgba(255, 130, 110, 0.45);
  color: #ffd9d3;
  font-size: 13px;
  line-height: 1.55;
}
.mp-foot { margin-top: 12px; text-align: center; font-size: 11.5px; color: #7fa5c2; }

/* ---------- 房间大厅 ---------- */
.mp-room-code {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 16px;
  padding: 10px 14px;
  border-radius: 15px;
  background: rgba(3, 20, 42, 0.66);
  border: 1px dashed rgba(255, 210, 120, 0.5);
}
.mp-room-code span { font-size: 12.5px; color: #9fc3dd; letter-spacing: 1px; }
.mp-room-code b {
  font-family: 'Consolas', 'SF Mono', 'Menlo', monospace;
  font-size: 30px;
  letter-spacing: 0.3em;
  color: #ffe08a;
  text-shadow: 0 0 18px rgba(255, 200, 90, 0.45);
  padding-left: 0.1em;
}
.mp-room-code .mp-ghost { margin-left: auto; padding: 7px 12px; }

.mp-players { display: flex; align-items: stretch; gap: 10px; margin-top: 14px; }
.mp-player {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 12px 14px;
  border-radius: 15px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(140, 205, 255, 0.25);
  min-width: 0;
}
.mp-player.friend.on { border-color: rgba(130, 235, 190, 0.55); background: rgba(80, 210, 160, 0.1); }
.mp-avatar { flex: none; width: 40px; height: 40px; display: grid; place-items: center; font-size: 23px; border-radius: 12px; background: rgba(140, 205, 255, 0.16); }
.mp-player b { display: block; font-size: 15.5px; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 18vw; }
.mp-player em { display: block; margin-top: 2px; font-style: normal; font-size: 11.5px; color: #93bad7; }
.mp-player .waiting b { color: #ffe2a6; font-weight: 700; }
.mp-vs { align-self: center; font-size: 22px; color: #7fc7ef; font-weight: 300; }

.mp-modes { margin-top: 14px; }
.mp-modes-head { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 8px; }
.mp-modes-head h3 { margin: 0; font-size: 15px; letter-spacing: 1px; color: #e6f4ff; }
.mp-modes-head span { font-size: 12px; color: #8fb8d6; }
.mp-mode-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.mp-mode {
  position: relative;
  display: block;
  text-align: left;
  padding: 13px 14px 12px 52px;
  border-radius: 16px;
  border: 1.5px solid rgba(140, 205, 255, 0.25);
  background: rgba(255, 255, 255, 0.045);
  color: #eaf6ff;
  cursor: pointer;
  font-family: inherit;
  transition: border-color 0.16s, background 0.16s, transform 0.16s, box-shadow 0.16s;
}
.mp-mode .mm-ico { position: absolute; left: 13px; top: 12px; font-size: 26px; line-height: 1; }
.mp-mode b { display: block; font-size: 16px; letter-spacing: 1px; margin-bottom: 4px; }
.mp-mode p { margin: 0; font-size: 12px; line-height: 1.62; color: #a9cde6; }
.mp-mode p strong { color: #ffe2a6; font-weight: 700; }
.mp-mode:hover:not(:disabled) { transform: translateY(-1px); border-color: rgba(140, 215, 255, 0.55); }
.mp-mode.coop.on { border-color: #7fe6c0; background: rgba(70, 200, 155, 0.16); box-shadow: 0 0 0 2px rgba(110, 230, 185, 0.28), 0 10px 28px rgba(20, 120, 90, 0.3); }
.mp-mode.race.on { border-color: #ffcf6b; background: rgba(255, 180, 60, 0.14); box-shadow: 0 0 0 2px rgba(255, 200, 100, 0.3), 0 10px 28px rgba(160, 100, 10, 0.3); }
.mp-mode.locked { cursor: default; }
.mp-mode.locked:not(.on) { opacity: 0.55; }
.mp-mode.on::after { content: '✓'; position: absolute; top: 10px; right: 12px; font-size: 13px; font-weight: 900; width: 20px; height: 20px; line-height: 20px; text-align: center; border-radius: 50%; }
.mp-mode.coop.on::after { content: '已选'; width: auto; height: auto; border-radius: 8px; padding: 1px 6px; font-size: 11px; background: #6fe2bb; color: #04281c; }
.mp-mode.race.on::after { content: '已选'; width: auto; height: auto; border-radius: 8px; padding: 1px 6px; font-size: 11px; background: #ffce6a; color: #3a2400; }

.mp-room-actions { display: flex; align-items: center; gap: 12px; margin-top: 16px; }
.mp-room-actions .mp-go { margin-top: 0; flex: 1; padding: 13px 10px; font-size: 17px; }
.mp-ghost.leave { padding: 12px 16px; border-radius: 24px; font-size: 14px; color: #ffd2cc; border-color: rgba(255, 140, 130, 0.45); background: rgba(255, 90, 80, 0.12); }
.mp-ghost.leave:hover { background: rgba(255, 90, 80, 0.24); }
.mp-wait-start {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  padding: 13px 10px;
  border-radius: 26px;
  background: rgba(255, 255, 255, 0.07);
  border: 1px solid rgba(140, 205, 255, 0.3);
  font-size: 15px;
  color: #cfe8fa;
  letter-spacing: 1px;
}
.mp-wait-start .dot { width: 9px; height: 9px; border-radius: 50%; background: #7fdcff; animation: mpPulse 1.1s ease-in-out infinite; }
@keyframes mpPulse { 0%, 100% { opacity: 0.3; transform: scale(0.8); } 50% { opacity: 1; transform: scale(1.15); } }

@media (max-width: 700px) {
  .mp-card { padding: 20px 16px 16px; }
  .mp-tabs { display: flex; }
  .mp-panels { grid-template-columns: 1fr; }
  .mp-panels.create .mp-panel.join, .mp-panels.join .mp-panel.create { display: none; }
  .mp-mode-grid { grid-template-columns: 1fr; }
  .mp-mode p { min-height: 0; }
  .mp-player b { max-width: 30vw; }
  .mp-room-code b { font-size: 24px; }
  .mp-desc { min-height: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .mp-wait-start .dot { animation: none; }
}
</style>
