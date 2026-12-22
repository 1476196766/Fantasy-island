<script setup>
/**
 * ============================================================
 *  奇幻岛屿 · 主界面
 *  开始界面（标题 + 进入按钮）/ HUD / 单线商店 / 暂停
 *  所有 3D 逻辑在 src/game/ 下
 * ============================================================
 */
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { FishingGame } from './game/engine.js'
import { pauseAudio, setGameVolume } from './game/audio.js'
import { TOOL_LEVELS, MYSTIC } from './game/config.js'
import CapsulePuzzle from './components/CapsulePuzzle.vue'
import BoutiqueShop from './components/BoutiqueShop.vue'
import { FURNITURE, shelfAt } from './game/market.js'
import StartScene from './components/StartScene.vue'
import MermaidRealm from './components/MermaidRealm.vue'
import MultiplayerLobby from './components/MultiplayerLobby.vue'
import { createMultiplayerClient } from './game/multiplayer.js'

const canvasRef = ref(null)
const phase = ref('menu') // menu=开始界面 playing=游戏中 paused=暂停
// 角色 GLB（含跑步动作）与鲨鱼 GLB 就绪前先停在开始界面，避免先看到程序化占位模型
const assetsLoading = ref(true)
const loadingWaitSec = ref(0)
const loadingDone = ref(0)
const loadingTotal = ref(0)
let modelWaitStart = 0
const shopOpen = ref(false)
const roomKind = ref('')
const interaction = ref('')
const useHint = ref('')      // 室内家具互动提示（按 E 坐下 / 躺下 / 起身）
const shelf = computed(() => ['gear', 'furniture'].includes(interaction.value) ? interaction.value : '')
const hints = { 'enter-shop':'进入蓝潮精品店', 'enter-home':'进入住宅', gear:'挑选渔具', furniture:'挑选家具', exit:'出门' }
const purchasePending = ref(0)
let orderSerial = 0
let partnerShelf = ''

// ---------- 联机（好友房间） ----------
const mp = reactive({
  open: false,        // 大厅弹窗是否打开
  id: '',             // 自己的 ID
  code: '',           // 6 位房间号
  role: '',           // '' | 'host' 房主 | 'guest' 好友
  mode: 'coop',       // 'coop' 互助 | 'race' 竞争
  partner: null,      // 好友 { id, name }
  connected: false,
  started: false,     // 联机对局进行中
  busy: false,
  error: '',
  raceLost: false,    // 竞争模式：已经输掉本局（关掉结算面板后仍记得，败者不能开漩涡）
})
const raceResult = ref(null)     // 竞争模式结算 { winner, winnerName, isWinner }
const racePending = ref(null)    // 等演出结束后再弹出的结算
const partnerEcon = reactive({ gold: 0, toolLevel: 0, alive: false }) // 竞争模式里好友的进度（HUD 展示）

// 游戏状态（engine 直接读写）
const state = reactive({
  furniture: [],
  gold: 0,
  fishCount: 0,
  toolLevel: 0, // 单线渔具等级（已解锁到第几级）：0徒手 1鱼竿 2鱼饵 3鱼枪 4渔网 5黄金渔网
  activeTool: 0, // 当前拿在手上的渔具（只能是已解锁的等级）
  fragments: 0,  // 时光胶囊碎片（= 已升级次数）
  capsule: false, // 时光胶囊是否集齐
  mysticOpen: false, // 神秘海域是否已开启
})

// ---------- 时光胶囊拼图 ----------
const FRAG_TOTAL = MYSTIC.fragmentTotal
const puzzleOpen = ref(false)        // 拼图面板是否打开
const puzzleFresh = ref(false)       // 本次是「刚获得碎片」的弹窗（带开启/关闭按钮）
const puzzleHighlight = ref(-1)      // 刚刚点亮的那一片（0 基）
const capsuleCinema = ref(false)     // 集齐后的演示动画
const capsuleTaken = ref(false)      // 是否已点击「收下」拿到时光胶囊
const cinemaStep = ref(0)            // 动画分镜进度
let cinemaTimers = []

// ---------- 神秘海域 ----------
const mysticDialog = ref(false)      // 「是否开启神秘海域」
const mysticLocked = ref(false)      // 未解锁时的提示
let mysticLockedTimer = 0
const enteringMystic = ref(false)    // 驶入漩涡的转场
const mermaidRealm = ref(false)      // 人鱼王国画面

// ---------- 人鱼王国 ----------
const realmDialogue = ref({ active: false, lines: [], index: 0, kind: '' })
const realmCard = ref(false)
const realmHint = ref('')
const realmPickup = ref(null)
const realmPhase = ref('')
const jewelFragments = ref(0)
const jewelTarget = ref(20000)
const jewelKey = ref(false)
const realmMissionDone = ref(false)
let realmPickSeq = 0
let realmPickTimer = 0

function onKingdomDialogue(d) {
  realmDialogue.value = { ...d }
}
function onSkillCard(v) {
  realmCard.value = !!v
}
function onKingdomHint(s) {
  realmHint.value = s || ''
}
function onJewelPickup(p) {
  realmPickup.value = { ...p, stamp: ++realmPickSeq }   // 变量名原本写成了 jewelPickup，拾取时必然抛错
  cancelUi(realmPickTimer)
  realmPickTimer = scheduleUi(() => (realmPickup.value = null), 1600)
}
function onJewelFragments(n, t) {
  jewelFragments.value = n
  jewelTarget.value = t || 20000
}
function onKeyReady() {
  jewelKey.value = true
  showToast('钥匙已合成：前往宫殿正门，按空格开门', 'success')
}
function onRescueStart() {
  showToast('钥匙插入宫殿大门锁孔，大门正在打开……', 'success')
}
function onRescueDone() {
  realmMissionDone.value = true
}
function onRealmReward(reward) {
  if (!reward || reward.id !== 'super-ten-thousand-year-pearl') return
  showToast(`收下神秘礼物：${reward.name}`, 'success')
}
/** 屏幕中央的超级万年珍珠：点击屏幕收下礼物，再让公主说出第三句台词 */
function onRealmAcceptGift() {
  game?.kingdom?.acceptGift?.()
}
function onRealmPhase(p) {
  realmPhase.value = p
}
/** 人鱼王国结局里选择「游戏结束」→ 弹出顺利通关卡片与庆祝彩带 */
function onRealmFinish() {
  game?.kingdom?.finishGame?.()
}
/** 人鱼王国结局里选择「再来一局」→ 清空工具、金币、道具等全部本局进度并重新开局 */
function onRealmReplay() {
  if (mp.started) requestRematch()
  else restart()
}

const capsuleProgress = computed(() => `${Math.min(state.fragments, FRAG_TOTAL)}/${FRAG_TOTAL}`)

// ---------- 左侧「工具」面板 ----------
const TOOL_ICONS = ['✋', '🎣', '🍤', '🪝', '🕸️', '👑']
const toolsOpen = ref(false)
const ownedTools = computed(() => TOOL_LEVELS.filter((t) => t.level <= state.toolLevel))
const currentTool = computed(() => TOOL_LEVELS[state.activeTool] || TOOL_LEVELS[0])
function toolIcon(level) {
  return TOOL_ICONS[level] || '🎣'
}
function selectTool(level) {
  if (level > state.toolLevel) return
  const changed = game?.selectTool(level)
  if (changed) toolsOpen.value = false
  else if (level === state.activeTool) toolsOpen.value = false
}

// 界面提示
const toast = ref('')
const toastType = ref('info')
const shaking = ref(false)
const shakeEnabled = ref(true)
const volume = ref(100)
watch(volume, value => setGameVolume(value / 100))
watch(phase, value => pauseAudio(value !== 'playing'), { immediate: true, flush: 'sync' })
let toastTimer = 0
// 捕获反馈：每捕到一条鱼都单独弹一条（撒网一次捕多条时会向上堆叠）
const catchFeed = ref([])
let catchSeq = 0
const baitActive = ref(false)
const baitTimeLeft = ref(0)
const webglError = ref('')
const damageFlash = ref(0)
let damageTimer = 0

// ---------- 昼夜 ----------
const dayInfo = reactive({
  stage: 'day',          // day / dusk / night
  secondsToNight: 120,
  cycle: 0.3,
  night: false,
  tsunamiIn: null,       // 距海啸登陆秒数（非海啸日为 null）
  paused: false,         // 在蓝潮精品店内购物时，昼夜与海啸计时暂停
})
const nightWarning = ref(0)      // 0 / 30 / 15：只在两个时间点弹一次
const nightPenalty = ref(false)
let nightWarnTimer = 0
let nightPenaltyTimer = 0
// 最后 15 秒：横幅常驻并显示实时倒计时
const nightCountdown = computed(() => Math.max(0, Math.ceil(dayInfo.secondsToNight)))
// ---------- 海啸 ----------
const tsunamiWarn = ref(0)
let tsunamiWarnTimer = 0
const gameOver = ref(false)
const gameOverReady = ref(false)
let gameOverTimer = 0
/** 海啸 15 秒时常驻实时倒计时 */
const tsunamiCountdown = computed(() => Math.max(0, Math.ceil(dayInfo.tsunamiIn ?? 0)))
const drowning = ref(false)
const stageLabel = computed(() => {
  if (dayInfo.stage === 'night') return '夜晚'
  if (dayInfo.stage === 'dusk') return '黄昏'
  return '白天'
})
function onDayTime(info) {
  if (!info) return
  dayInfo.stage = info.stage || 'day'
  dayInfo.secondsToNight = info.secondsToNight ?? 120
  dayInfo.cycle = info.cycle ?? 0
  dayInfo.night = !!info.night
  dayInfo.tsunamiIn = (info.tsunamiIn == null ? null : Math.max(0, info.tsunamiIn))
  dayInfo.paused = !!info.paused
}
function onNightWarning(sec) {
  nightWarning.value = sec || 15
  cancelUi(nightWarnTimer)
  if (sec === 15) {
    // 最后 15 秒：横幅常驻，显示实时倒计时，入夜后自动消失
    nightWarnTimer = 0
  } else {
    // 30 秒：只提示 4 秒就自动收起
    nightWarnTimer = scheduleUi(() => (nightWarning.value = 0), 4000)
  }
}
/** 海啸警告：比黑夜警告严重得多 —— 红黑警报样式，停留更久 */
function onTsunamiWarning(sec) {
  tsunamiWarn.value = sec || 30
  cancelUi(tsunamiWarnTimer)
  if (sec === 15) {
    // 15 秒：常驻到海啸真正登陆（倒计时归零），登陆后由 onDrownStart / onTsunamiSafe 收起
    tsunamiWarnTimer = 0
  } else {
    // 30 秒：只提示 6.5 秒就自动收起，不做实时倒计时
    tsunamiWarnTimer = scheduleUi(() => (tsunamiWarn.value = 0), 6500)
  }
}

// 夜里把常驻的黑夜横幅收起来（否则第二天白天又会冒出来继续倒计时）
watch(
  () => dayInfo.stage,
  (s) => {
    if (s === 'night') {
      nightWarning.value = 0
      cancelUi(nightWarnTimer)
      nightWarnTimer = 0
    }
  }
)
/** 海啸把玩家卷走 → 先播死亡动画，再显示结算按钮 */
function onDrownStart() {
  drowning.value = true
  tsunamiWarn.value = 0        // 已经被卷走了，警报横幅收起
  cancelUi(tsunamiWarnTimer)
  tsunamiWarnTimer = 0
}
/** 海啸登陆但玩家已在院子里 → 警报横幅收起，改为安全提示 */
function onTsunamiLand(safe) {
  tsunamiWarn.value = 0
  cancelUi(tsunamiWarnTimer)
  tsunamiWarnTimer = 0
  if (safe) showToast('🌊 海啸来了！你在院子里安然无恙', 'danger')
}
/** 溺水遮罩里气泡的位置/大小 */
function bubbleDrift(n) {
  const seed = (n * 137.5) % 100
  return {
    left: (6 + (seed % 88)) + '%',
    width: (10 + (seed % 22)) + 'px',
    height: (10 + (seed % 22)) + 'px',
    animationDuration: (2.2 + (seed % 18) / 10) + 's',
    animationDelay: (seed % 15) / 8 + 's',
  }
}
function onGameOver() {
  drowning.value = false
  gameOver.value = true
  gameOverReady.value = false
  cancelUi(gameOverTimer)
  gameOverTimer = scheduleUi(() => (gameOverReady.value = true), 1500)
}
function onNightPenalty() {
  nightPenalty.value = true
  cancelUi(nightPenaltyTimer)
  nightPenaltyTimer = scheduleUi(() => (nightPenalty.value = false), 4200)
}

/** 被鲨鱼 / 电鳗撞到时的金币飘字 */
function onDamage(v) {
  damageFlash.value = v
  cancelUi(damageTimer)
  damageTimer = scheduleUi(() => (damageFlash.value = 0), 1400)
}

let game = null

// 所有演出、提示都按模拟时间计时，暂停、回到菜单时保留剩余时长。
const uiTimers = new Set()
function scheduleUi(callback, ms) {
  const timer = { callback, remaining: ms }
  uiTimers.add(timer)
  return timer
}
function cancelUi(timer) {
  uiTimers.delete(timer)
}
function syncAssetGate() {
  if (!assetsLoading.value) return
  if (!modelWaitStart) modelWaitStart = performance.now()
  loadingWaitSec.value = Math.floor((performance.now() - modelWaitStart) / 1000)
  const prog = game?.assetProgress?.()
  if (prog) { loadingDone.value = prog.done; loadingTotal.value = prog.total }
  if (game?.allModelsReady?.()) {
    assetsLoading.value = false
  } else if (performance.now() - modelWaitStart > 120000) {
    assetsLoading.value = false
    showToast('个别模型载入较慢，已先放行；完成后会在后台自动替换', 'info')
  }
}
function updateUi(dt) {
  if (!uiTimers.size) return
  for (const timer of [...uiTimers]) {
    timer.remaining -= dt * 1000
    if (timer.remaining <= 0 && uiTimers.delete(timer)) {
      try { timer.callback() } catch (error) { console.error('[UI] 提示更新失败', error) }
    }
  }
}

// ---------- 工具信息（单线） ----------
const toolInfo = computed(() => TOOL_LEVELS[state.toolLevel] || TOOL_LEVELS[0])
const toolNext = computed(() => TOOL_LEVELS[state.toolLevel + 1] || null)
const hasBait = computed(() => toolInfo.value.bait)

function showToast(msg, type = 'info') {
  toast.value = msg
  toastType.value = type
  cancelUi(toastTimer)
  toastTimer = scheduleUi(() => (toast.value = ''), 2400)
}

function onCatch(fish, gold) {
  const id = ++catchSeq
  const entry = {
    id,
    name: fish?.name || '海货',
    count: fish?.count ?? 1,
    gold,
    size: fish?.size || 1,
  }
  // 只留一条提示：每捕到一条就覆盖上一条（不堆叠），动画重播一次
  catchFeed.value = [entry]
  scheduleUi(() => {
    catchFeed.value = catchFeed.value.filter((c) => c.id !== id)
  }, 1600)
}

/** 被鲨鱼撞到时屏幕震动 */
function shakeScreen() {
  shaking.value = true
  scheduleUi(() => (shaking.value = false), 550)
}

// ---------- 界面控制 ----------
function closeShop() {
  if (!shopOpen.value) return
  shopOpen.value = false
  game?.setControlLock(false)
}
function toggleShop() {
  if (phase.value !== 'playing') return
  if (shopOpen.value) return closeShop()
  if (game?.controlLocked || game?.dying || gameOver.value || mermaidRealm.value || enteringMystic.value) return
  toolsOpen.value = false
  shopOpen.value = true
  game?.setControlLock(true)
}

const confirmRestart = ref(false)
const quality = ref('balanced')
const qualityOptions = { eco: '节能', balanced: '均衡', high: '高清' }
const upgradeGap = computed(() => Math.max(0, (toolNext.value?.cost ?? 0) - state.gold))
const objective = computed(() => {
  if (roomKind.value === 'home') return state.furniture.length ? `珊瑚湾 · 家中已布置 ${state.furniture.length} 件商品` : '新居还空着，去蓝顶精品店选购家具吧'
  if (tsunamiWarn.value > 0 || nightWarning.value > 0) return '尽快回家，进入院子避险'
  if (roomKind.value === 'shop') return '蓝潮精品店 · 靠近货架按 Tab 选购，回到箭头地垫出门'
  if (mp.started && mp.mode === 'race') {
    if (raceResult.value?.isWinner) return '你已获胜！驶向迷雾中的时空漩涡，进入人鱼王国'
    if (raceResult.value || mp.raceLost) {
      if (!raceResult.value) return '好友已赢得比赛；可继续捕鱼，或在暂停菜单选“两人重开本局”'
      return '好友已换齐全部渔具，可打开暂停菜单选择“再来一局”'
    }
    if (!toolNext.value) return '你已换齐全部渔具！'
    return `比好友先换齐全部渔具：${toolNext.value.name} · ${upgradeGap.value ? `还差 ${upgradeGap.value} 金币` : '金币已够，去蓝顶精品店升级'}`
  }
  if (mp.started && mp.mode === 'coop') {
    if (state.mysticOpen) return '和好友一起把船开到时空漩涡旁，两人一起驶入'
    if (state.capsule) return '时光胶囊已集齐：和好友一起去漩涡开启神秘海域'
  }
  if (state.mysticOpen) return '驶向迷雾中的时空隧道'
  if (state.capsule) return '查看时光胶囊，寻找隧道入口'
  if (!toolNext.value) return '查看时光胶囊拼图'
  if (!upgradeGap.value) return '金币已足够，去蓝顶精品店的渔具架升级'
  if (!state.fishCount) return '靠近鱼群，让鱼进入捕捞圈后按空格'
  return `${toolNext.value.name} · 还差 ${upgradeGap.value} 金币`
})

function changeQuality(mode) {
  if (!Object.hasOwn(qualityOptions, mode)) return
  quality.value = mode
  game?.setQuality(mode)
}

// 暂停不改写商店、拼图和过场原有的输入锁。
function togglePause() {
  if (phase.value === 'menu' || gameOver.value) return
  if (confirmRestart.value) { confirmRestart.value = false; return }
  phase.value = phase.value === 'playing' ? 'paused' : 'playing'
  game?.setPaused(phase.value === 'paused')
}
function pauseOnBlur() {
  game?.releaseControls()
  if (phase.value === 'playing' && !gameOver.value) togglePause()
}
function onVisibility() {
  if (document.hidden) pauseOnBlur()
}

function backToMenu() {
  confirmRestart.value = false
  game?.setPaused(true)
  phase.value = 'menu'
}

function startGame() {
  if (assetsLoading.value) return
  if (gameOver.value) return restart()
  if (!game?.paused) game?.setControlLock(false)
  phase.value = 'playing'
  game?.setRunning(true)
  game?.setPaused(false)
}

function restart() {
  confirmRestart.value = false
  uiTimers.clear()
  toolGained.value = pendingFragment.value = null
  toolGainActive.value = nightPenalty.value = shaking.value = false
  interaction.value = roomKind.value = partnerShelf = ''
  useHint.value = ''
  purchasePending.value = 0
  state.furniture = []
  damageFlash.value = 0
  toast.value = ''
  catchFeed.value = []
  onRealmExitKeepProgress()
  jewelFragments.value = 0
  jewelKey.value = realmMissionDone.value = false
  game?.setPaused(false)
  phase.value = 'playing'
  shopOpen.value = false
  gameOver.value = false
  gameOverReady.value = false
  drowning.value = false
  tsunamiWarn.value = 0
  nightWarning.value = 0
  // 重置本局（重新开始）
  state.gold = 0
  state.fishCount = 0
  state.toolLevel = 0
  state.activeTool = 0
  state.fragments = 0
  state.capsule = false
  state.mysticOpen = false
  toolsOpen.value = false
  puzzleOpen.value = false
  puzzleFresh.value = false
  puzzleHighlight.value = -1
  capsuleCinema.value = false
  capsuleTaken.value = false
  capsuleReadyToPlay = false
  cinemaTimers.forEach(cancelUi)
  cinemaTimers = []
  mysticDialog.value = false
  mysticLocked.value = false
  enteringMystic.value = false
  mermaidRealm.value = false
  baitActive.value = false
  baitTimeLeft.value = 0
  game?.reset()
  game?.setRunning(true)
  game?.setControlLock(false)
}

function checkout(section, target) {
  if (!shopOpen.value || phase.value !== 'playing' || purchasePending.value || !shelf.value || shelf.value !== section) return
  if (game.interior?.interactionAt(game.boat.player.position) !== section) return
  if (mp.started && mp.mode === 'coop' && mp.role === 'guest') {
    const order = ++orderSerial
    purchasePending.value = order
    sendPoseNow()
    sendNet({ t: 'buy', section, target, order })
    cancelUi(netBuyTimer)
    netBuyTimer = scheduleUi(() => {
      if (purchasePending.value !== order) return
      purchasePending.value = 0
      showToast('房主暂未响应，请核对已有物品再试', 'error')
    }, 5000)
    return
  }
  if (section === 'furniture') {
    const res = game.buyFurniture(target)
    showToast(res.msg, res.ok ? 'success' : 'error')
    return
  }
  const previous = state.toolLevel
  toolGainActive.value = true
  const res = game.buyUpgrade({ target })
  if (!res.ok) {
    toolGainActive.value = false
    return showToast(res.msg, 'error')
  }
  presentUpgrade(res.info, previous)
}

function presentUpgrade(info, previous) {
  shopOpen.value = toolsOpen.value = false
  game?.setControlLock(true)
  toolGainActive.value = true
  toolGained.value = { ...info, icon: toolIcon(info.level), prevRadius: TOOL_LEVELS[previous].radius, gained: info.level - previous }
  cancelUi(toolGainTimer)
  toolGainTimer = scheduleUi(dismissToolGain, 1900)
}

/** 关掉「获得渔具」卡片；如果这时还有待展示的胶囊碎片，接着弹出来 */
function dismissToolGain() {
  cancelUi(toolGainTimer)
  toolGained.value = null
  toolGainActive.value = false
  if (pendingFragment.value) scheduleUi(tryOpenPuzzle, 300)
}

// ---------- 时光胶囊拼图 ----------
let capsuleReadyToPlay = false
const toolGained = ref(null)       // 刚拿到的渔具（演出卡片）
const toolGainActive = ref(false)  // 渔具演出是否正在进行
const pendingFragment = ref(null)  // 等渔具演出结束后再弹的碎片
let toolGainTimer = 0

/** 升级成功 → 点亮一枚碎片；若渔具演出还没结束，先排队 */
function onFragment(p) {
  shopOpen.value = false
  toolsOpen.value = false
  pendingFragment.value = p
  if (!toolGainActive.value) tryOpenPuzzle()
}

function tryOpenPuzzle() {
  const p = pendingFragment.value
  if (!p) return
  pendingFragment.value = null
  puzzleHighlight.value = p.index - 1
  puzzleFresh.value = true
  puzzleOpen.value = true
  game?.setControlLock(true)
}

/** 五片集齐：等玩家关掉拼图，再播庆祝动画 */
function onCapsuleComplete() {
  capsuleReadyToPlay = true
}

function closePuzzle() {
  puzzleOpen.value = false
  puzzleFresh.value = false
  puzzleHighlight.value = -1
  if (capsuleReadyToPlay) {
    capsuleReadyToPlay = false
    playCapsuleCinema()
    return
  }
  game?.setControlLock(false)
}

function playCapsuleCinema() {
  capsuleCinema.value = true
  cinemaStep.value = 0
  game?.setControlLock(true)
  cinemaTimers.forEach(cancelUi)
  // 分镜紧凑一些：约 0.7 秒就出现「点击收下」，不必干等动画播完
  cinemaTimers = [1, 2, 3, 4].map((s, i) =>
    scheduleUi(() => (cinemaStep.value = s), 350 + i * 380)
  )
}

/** 点击「收下」：拿到时光胶囊，关闭演出并立即恢复移动 */
function closeCinema() {
  if (!capsuleCinema.value) return
  capsuleCinema.value = false
  capsuleTaken.value = true
  cinemaTimers.forEach(cancelUi)
  cinemaTimers = []
  game?.setControlLock(false)
  showToast('🎁 已收下时光胶囊 · 神秘海域已解锁，驶向两座小岛东侧的外海', 'success')
}

// ---------- 神秘海域 ----------
let lockedTimer = 0
let lastRaceLockedToast = 0
function onMysticLocked() {
  // 竞争模式败者：不是没集齐胶囊，而是漩涡只归先换齐渔具的胜者
  if (mp.started && mp.mode === 'race' && (raceResult.value || racePending.value) && !(raceResult.value || racePending.value).isWinner) {
    const now = Date.now()
    if (now - lastRaceLockedToast > 3500) {
      lastRaceLockedToast = now
      showToast('🏁 好友已先换齐全部渔具并赢得比赛，时空漩涡只由胜者开启', 'info')
    }
    return
  }
  mysticLocked.value = true
  cancelUi(lockedTimer)
  lockedTimer = scheduleUi(() => (mysticLocked.value = false), 3200)
}

function onMysticPrompt() {
  mysticDialog.value = true
  game?.setControlLock(true)
}

function acceptMystic() {
  mysticDialog.value = false
  game?.confirmOpenMystic()
  game?.setControlLock(false)
  // 互助联机：一个人点了「是」，两位玩家的海域一起开启
  if (mp.started && mp.mode === 'coop') sendNet({ t: 'mystic', action: 'open' })
}

function declineMystic() {
  mysticDialog.value = false
  game?.declineOpenMystic()
  game?.setControlLock(false)
}

function onEnteringMystic() {
  enteringMystic.value = true
}

function onMermaidRealm() {
  enteringMystic.value = false
  mermaidRealm.value = true
  // 联机一起进王国：房主在左、好友在右错开约 1.9 米站立，避免两个角色叠在一起
  if (mp.started && game?.kingdom) {
    game.kingdom.offsetSpawn(mp.role === 'guest' ? 0.95 : -0.95, 0)
  }
  if (mp.started) sendPoseNow()
}

/**
 * 快捷键从人鱼王国回到捕鱼世界时调用：只收起王国界面，
 * 金币、钥匙碎片（jewelFragments）、钥匙（jewelKey）、已救出进度都保留不重置。
 */
function onRealmExitKeepProgress() {
  const wasRealm = mermaidRealm.value
  mermaidRealm.value = false
  realmDialogue.value = { active: false, lines: [], index: 0, kind: '' }
  realmCard.value = false
  realmHint.value = ''
  realmPickup.value = null
  realmPhase.value = ''
  if (wasRealm && mp.started) sendPoseNow()
}

function leaveMermaid() {
  mermaidRealm.value = false
  realmDialogue.value = { active: false, lines: [], index: 0, kind: '' }
  realmCard.value = false
  realmHint.value = ''
  realmPickup.value = null
  realmMissionDone.value = false
  jewelKey.value = false
  jewelFragments.value = 0
  realmPhase.value = ''
  game?.returnFromMermaid()
  if (mp.started) sendPoseNow()
}

/** 打开拼图进度面板（左侧「胶囊」按钮） */
function openPuzzleView() {
  if (phase.value !== 'playing') return
  toolsOpen.value = false
  puzzleFresh.value = false
  puzzleHighlight.value = -1
  puzzleOpen.value = true
  game?.setControlLock(true)
}

/** 人鱼王国画面的气泡 */
const mrBubbles = Array.from({ length: 16 }, (_, i) => ({
  left: (i * 61 + 7) % 100,
  size: 6 + ((i * 13) % 22),
  delay: ((i * 0.7) % 5).toFixed(2),
  dur: (7 + ((i * 1.7) % 6)).toFixed(2),
  drift: ((i * 23) % 60) - 30,
}))
function mrBubbleStyle(i) {
  const b = mrBubbles[i]
  return {
    left: b.left + '%',
    width: b.size + 'px',
    height: b.size + 'px',
    animationDelay: b.delay + 's',
    animationDuration: b.dur + 's',
    '--drift': b.drift + 'px',
  }
}

// ==================== 联机：大厅 / 同步 / 结算 ====================
let mpClient = null
let roomAttempt = 0            // 创建/加入的尝试编号：离开大厅后忽略过期的连接结果
let netAccum = 0
let lastWaitToast = 0
let lastRematchAt = 0
let netBuyTimer = 0
let pendingUpgradeBy = null    // 房主代好友升级时，用于把 upgraded 消息记到好友名下
const partnerPose = { x: 0, z: 0, yaw: 0, sp: 0, at: 0, realm: 0, initialized: false }

const NET_ERR = {
  CODE_TAKEN: '这个 6 位房间号已被占用，请换一个数字再创建',
  NO_ROOM: '没找到这个房间：请确认 6 位房间号和房主屏幕上的一致，且房主已创建房间并停留在大厅等待',
  ROOM_FULL: '这个房间已经满了（最多 2 位玩家）',
  ROOM_CLOSED: '房间已经关闭，请重新创建',
  NET_TIMEOUT: '连接联机服务超时，请检查网络后再试',
  NET_ERROR: '连接联机服务失败，请检查网络后再试',
}
function netErrText(e) {
  const key = e?.message || ''
  return NET_ERR[key] || `联机失败（${key || '未知错误'}），请稍后重试`
}
function saveNetId(id) {
  try { localStorage.setItem('fi-net-id', id) } catch { /* 本地存储不可用时忽略 */ }
}
function clearMpError() {
  if (mp.error) mp.error = ''
}
function openLobby() {
  ensureMpClient()
  mp.open = true
  mp.error = ''
  mp.busy = false
  if (!mp.id) {
    try { mp.id = localStorage.getItem('fi-net-id') || '' } catch { /* 忽略 */ }
  }
}
function closeLobby() {
  if (mp.busy) return
  mp.open = false
  mp.error = ''
}
function ensureMpClient() {
  if (mpClient) return mpClient
  mpClient = createMultiplayerClient({
    onRoom: onNetRoom,
    onStart: (info) => onNetStart(info?.mode),
    onPeerLeft: onNetPeerLeft,
    onMessage: onNetMessage,
    onError: (type) => console.warn('[net] 信令错误:', type),
  })
  return mpClient
}
function sendNet(msg) {
  if (!mpClient || !mp.started) return false
  return mpClient.send(msg)
}

// ---------- 房间流程 ----------
function onNetRoom(info) {
  if (!info) return
  mp.code = info.code || mp.code
  mp.mode = info.mode === 'race' ? 'race' : 'coop'
  mp.started = !!info.started
  const other = mp.role === 'host' ? info.guest : info.host
  mp.partner = other && other.id ? { id: other.id, name: other.name || other.id } : null
  mp.connected = !!mp.partner
}

/** 联机信令偶发网络抖动（Failed to fetch 等）时自动重试一次，避免用户第一次点就失败 */
async function netRetry(fn) {
  try {
    return await fn()
  } catch (e) {
    if (e?.message === 'NET_ERROR' || e?.message === 'NET_TIMEOUT') {
      await new Promise((r) => setTimeout(r, 700))
      return await fn()
    }
    throw e
  }
}

async function createNetRoom({ code, id }) {
  if (!id) { mp.error = '先给自己起个 ID 吧'; return }
  if (!/^\d{6}$/.test(code)) { mp.error = '房间号必须是 6 位数字'; return }
  mp.id = id
  saveNetId(id)
  mp.error = ''
  mp.busy = true
  mp.role = 'host'
  mp.code = code
  mp.mode = 'coop'
  mp.partner = null
  mp.connected = false
  mp.started = false
  const attempt = ++roomAttempt
  try {
    await netRetry(() => ensureMpClient().host(code, { id, name: id }, 'coop'))
    if (attempt !== roomAttempt) return
    mp.busy = false
  } catch (e) {
    if (attempt !== roomAttempt) return
    mp.busy = false
    mp.role = ''; mp.code = ''; mp.partner = null; mp.connected = false
    mp.error = netErrText(e)
  }
}

async function joinNetRoom({ code, id }) {
  if (!id) { mp.error = '先给自己起个 ID 吧'; return }
  if (!/^\d{6}$/.test(code)) { mp.error = '房间号必须是 6 位数字'; return }
  mp.id = id
  saveNetId(id)
  mp.error = ''
  mp.busy = true
  mp.role = 'guest'
  mp.code = code
  mp.partner = null
  mp.connected = false
  mp.started = false
  const attempt = ++roomAttempt
  try {
    await netRetry(() => ensureMpClient().join(code, { id, name: id }))
    if (attempt !== roomAttempt) return
    mp.busy = false
  } catch (e) {
    if (attempt !== roomAttempt) return
    mp.busy = false
    mp.role = ''; mp.code = ''; mp.partner = null; mp.connected = false
    mp.error = netErrText(e)
  }
}

function setRoomMode(mode) {
  if (mp.role !== 'host' || !mpClient) return
  mpClient.setMode(mode === 'race' ? 'race' : 'coop')
}

function startNetMatch() {
  if (mp.role !== 'host' || !mpClient) return
  if (!mp.partner) { mp.error = '等好友加入房间后再开始'; return }
  mpClient.startMatch()
  beginNetMatch(mpClient.mode)
}

function onNetStart(mode) {
  if (mp.role !== 'guest') return
  beginNetMatch(mode || mpClient?.mode || 'coop')
}

function beginNetMatch(mode) {
  mp.mode = mode === 'race' ? 'race' : 'coop'
  mp.started = true
  mp.open = false
  mp.error = ''
  mp.busy = false
  mp.raceLost = false
  raceResult.value = null
  racePending.value = null
  purchasePending.value = 0
  partnerEcon.gold = 0
  partnerEcon.toolLevel = 0
  partnerEcon.alive = false
  partnerPose.initialized = false
  partnerPose.at = 0
  // 重置本局并直接进入游戏（与单机“重新开始”同一套复位）；两人左右错开出生，避免小船重叠
  restart()
  game?.setNetRole?.(mp.role)
  applyNetSpawn()
  if (mp.partner) game?.setRemotePlayer({ id: mp.partner.id, name: mp.partner.name })
  game?.setRemoteRealm(true)
  netAccum = 0
  sendEcon()
  showToast(mp.mode === 'coop'
    ? '🤝 互助模式：金币共享，两人一起捕鱼、一起打开时空漩涡！'
    : '🏁 竞争模式：比谁先换齐全部渔具、打开时空漩涡！', 'success')
}

function applyNetSpawn() {
  if (!game || !mp.started) return
  // 房主在左、好友在右，相隔约 5 米：开局就能看到两人的小船，不会叠在一起
  const off = mp.role === 'guest' ? 2.6 : -2.6
  game.boatPos.x = off
  if (game.followTarget) {
    game.followTarget.x = off
    game.followTarget.z = game.boatPos.z
  }
}

function resetMpLobby() {
  mp.role = ''
  mp.code = ''
  mp.partner = null
  mp.connected = false
  mp.started = false
  mp.busy = false
  mp.error = ''
  mp.raceLost = false
  purchasePending.value = 0
  cancelUi(netBuyTimer)
  partnerPose.initialized = false
  partnerPose.at = 0
  partnerEcon.gold = 0
  partnerEcon.toolLevel = 0
  partnerEcon.alive = false
  useHint.value = ''
}

/** 大厅里点“离开房间 / 关闭” */
function onLobbyLeave() {
  const wasStarted = mp.started
  leaveNetSession()
  if (!wasStarted) mp.open = false
}

/** 彻底离开联机：通知对面、拆掉好友的小船，回到开始界面（本局进度按暂停保留） */
function leaveNetSession() {
  roomAttempt++
  try { mpClient?.leave() } catch { /* 忽略 */ }
  const wasStarted = mp.started
  resetMpLobby()
  raceResult.value = null
  racePending.value = null
  game?.setNetRole?.('')
  game?.removeRemotePlayer()
  game?.kingdom?.setRemotePresence?.(false)
  if (mp.open && !wasStarted) mp.open = false
  if (wasStarted && (phase.value === 'paused' || phase.value === 'playing')) {
    confirmRestart.value = false
    closeShop()
    game?.leaveInterior()
    phase.value = 'menu'
    game?.setPaused(true)
  }
}

function onNetPeerLeft(info = {}) {
  const name = mp.partner?.name || '好友'
  const inMatch = mp.started || !!info.wasStarted || !!raceResult.value || !!racePending.value
  if (inMatch) {
    // 对局中好友掉线 / 离开：保留当前进度，转为单人继续
    mp.started = false
    mp.partner = null
    mp.connected = false
    mp.busy = false
    raceResult.value = null
    racePending.value = null
    purchasePending.value = 0
    cancelUi(netBuyTimer)
    partnerPose.initialized = false
    partnerPose.at = 0
    if (mp.role !== 'host') { mp.role = ''; mp.code = '' }   // 好友端连接已销毁，避免残留旧大厅状态
    game?.setNetRole?.('')
    game?.removeRemotePlayer()
    game?.kingdom?.setRemotePresence?.(false)
    showToast(`📴 ${name} 已离开，当前进度保留，已转为单人继续`, 'info')
    return
  }
  if (info.wasHost) {
    // 我是房主：房间还在，等新好友加入
    mp.partner = null
    mp.connected = false
    mp.busy = false
    showToast(`📴 ${name} 离开了房间，等待新的好友加入`, 'info')
  } else {
    // 我是好友：房主解散 / 断线
    mp.started = false
    mp.partner = null
    mp.connected = false
    mp.busy = false
    mp.role = ''
    mp.code = ''
    mp.error = '房主已离开，房间已解散，请重新创建或加入房间'
    mp.open = true
  }
}

// ---------- 同步消息 ----------
function sendEcon() {
  if (!mp.started || !mpClient?.connected) return
  mpClient.send({
    t: 'econ',
    by: mp.id,
    gold: state.gold,
    fishCount: state.fishCount,
    furniture: mp.mode === 'coop' ? [...state.furniture] : undefined,
    toolLevel: state.toolLevel,
    fragments: state.fragments,
    capsule: !!state.capsule,
    mysticOpen: !!state.mysticOpen,
  })
}

function sendPose() {
  if (!mp.started || !mpClient?.connected || !game) return
  const msg = {
    t: 'pose',
    x: Math.round(game.boatPos.x * 100) / 100,
    z: Math.round(game.boatPos.z * 100) / 100,
    yaw: Math.round(game.boatYaw * 1000) / 1000,
    sp: Math.round(game.boatSpeed * 100) / 100,
    rm: 0,
  }
  if (game.mermaidRealm) {
    msg.rm = 1
    const kp = game.kingdom?.netPose?.()
    if (kp) {
      msg.kx = Math.round(kp.x * 100) / 100
      msg.ky = Math.round(kp.y * 100) / 100
      msg.kz = Math.round(kp.z * 100) / 100
      msg.kr = Math.round(kp.ry * 1000) / 1000
      msg.km = kp.mode
    }
  } else if (game.enteringMystic) {
    msg.rm = 2
  }
  // 室内（住宅 / 商店）：同步所在房间、坐标朝向、是否坐在椅子 / 躺在床上
  const ip = game.localInteriorPose?.()
  if (ip) {
    msg.ik = ip.kind
    msg.ix = Math.round(ip.x * 100) / 100
    msg.iz = Math.round(ip.z * 100) / 100
    msg.iy = Math.round(ip.yaw * 1000) / 1000
    if (ip.act) { msg.ia = ip.act; msg.ai = ip.aid; msg.as = ip.slot }
    if (ip.kind === 'shop') {
      msg.shopX = ip.x
      msg.shopZ = ip.z
    }
  } else {
    msg.ik = ''
  }
  // 是否已经安全在家（联邦/客厅都算），供对方判定「两个人都回家才安全」
  msg.home = game.isPlayerAtHome?.() ? 1 : 0
  // 房主附带昼夜 / 海啸时钟快照，好友端跟随同一条时间线
  if (mp.role === 'host' && game.clockSnapshot) msg.ck = game.clockSnapshot()
  mpClient.send(msg)
}
function sendPoseNow() {
  netAccum = 0
  sendPose()
}
function netTick(dt) {
  if (!mp.started || !mpClient?.connected) return
  netAccum += dt
  if (netAccum < 0.08) return
  netAccum = 0
  sendPose()
}

function onNetMessage(msg) {
  if (!msg || !msg.t) return
  switch (msg.t) {
    case 'pose': onNetPose(msg); break
    case 'econ': onNetEcon(msg); break
    case 'gold': onNetGold(msg); break
    case 'buy': onNetBuy(msg); break
    case 'receipt':
      if (!mp.started || mp.role !== 'guest' || mp.mode !== 'coop' || !purchasePending.value || msg.order !== purchasePending.value) return
      purchasePending.value = 0
      cancelUi(netBuyTimer)
      if (!msg.ok || msg.section === 'furniture') showToast(msg.msg, msg.ok ? 'success' : 'error')
      break
    case 'upgraded': onNetUpgraded(msg); break
    case 'mystic': onNetMystic(msg); break
    case 'win': onNetWin(msg); break
    case 'night': onNetNight(msg); break
    case 'rematch': resetNetRematch(); break
    default: break
  }
}

function onNetPose(msg) {
  partnerShelf = msg.ik === 'shop' ? shelfAt(+msg.ix, +msg.iz) : ''
  partnerPose.x = +msg.x || 0
  partnerPose.z = +msg.z || 0
  partnerPose.yaw = +msg.yaw || 0
  partnerPose.sp = +msg.sp || 0
  partnerPose.realm = msg.rm | 0
  partnerPose.at = performance.now()
  partnerPose.initialized = true
  if (!game) return
  game.setRemotePose({ x: partnerPose.x, z: partnerPose.z, yaw: partnerPose.yaw, sp: partnerPose.sp })
  game.setRemoteRealm(partnerPose.realm === 0)
  game.setRemoteAtHome?.(msg.home === 1)
  game.setRemoteInterior?.(msg.ik ? {
    kind: msg.ik,
    x: +msg.ix || 0,
    z: +msg.iz || 0,
    yaw: +msg.iy || 0,
    act: msg.ia || '',
    aid: msg.ai || '',
    slot: msg.as | 0,
  } : null)
  if (msg.ck) game.applyNetClock?.(msg.ck)
  const k = game.kingdom
  if (k) {
    if (partnerPose.realm === 1 && msg.kx !== undefined) {
      k.setRemotePose({ x: msg.kx, y: msg.ky, z: msg.kz, ry: msg.kr, mode: msg.km })
      k.setRemotePresence(true)
    } else {
      k.setRemotePresence(false)
    }
  }
}

function onNetEcon(msg) {
  if (!mp.started || msg.by === mp.id) return
  if (mp.mode === 'coop') {
    if (mp.role !== 'guest') return
    const prevLv = state.toolLevel
    state.gold = Number(msg.gold) || 0
    state.fishCount = Number(msg.fishCount) || 0
    state.toolLevel = Number(msg.toolLevel) || 0
    state.fragments = Number(msg.fragments) || 0
    state.capsule = !!msg.capsule
    if (Array.isArray(msg.furniture)) {
      const ids = FURNITURE.filter(f => msg.furniture.includes(f.id)).map(f => f.id)
      if (ids.length !== state.furniture.length || ids.some(id => !state.furniture.includes(id))) {
        state.furniture = ids
        game?.interior?.syncFurniture(ids, game.boat.player.position)
      }
    }
    if (state.toolLevel > prevLv) state.activeTool = state.toolLevel
    if (state.activeTool > state.toolLevel) state.activeTool = state.toolLevel
    if (msg.mysticOpen && !state.mysticOpen) {
      mysticDialog.value = false
      game?.openMysticFromNet()
      game?.setControlLock(false)
    }
  } else {
    partnerEcon.gold = Number(msg.gold) || 0
    partnerEcon.toolLevel = Number(msg.toolLevel) || 0
    partnerEcon.alive = true
  }
}

/** 互助：房主收到好友的渔获 / 罚款，统一记账后广播 */
function onNetGold(msg) {
  if (!(mp.started && mp.mode === 'coop' && mp.role === 'host')) return
  const d = Math.round(Number(msg.d) || 0)
  if (!d) return
  const meta = { count: Number(msg.meta?.count) || 0, name: String(msg.meta?.name || '') }
  game.addGold(d, msg.reason || 'catch', meta)
  if (d > 0 && msg.reason === 'catch') {
    showToast(`🤝 ${mp.partner?.name || '好友'} 捕到 ${meta.name || '海货'}，共享金币 +${d}`, 'success')
  }
}

/** 互助结算只接受商品编号；房主依据当前库存和等级重新报价。 */
function onNetBuy({ section, target, order }) {
  if (!(mp.started && mp.mode === 'coop' && mp.role === 'host')) return
  const receipt = result => sendNet({ t:'receipt', order, section, ok:result.ok, msg:result.msg })
  if (!['gear','furniture'].includes(section) || section !== partnerShelf || !partnerPose.initialized || performance.now() - partnerPose.at > 3000) {
    return receipt({ ok:false, msg:'请走近对应货架后再试' })
  }
  const who = mp.partner?.name || mp.partner?.id || '好友'
  if (section === 'furniture') {
    const res = game.buyFurniture(target, { shared:true })
    receipt(res)
    if (res.ok) showToast(`${who} 买了${res.info.name}，已送到家中`, 'success')
    return
  }
  if (!Number.isInteger(target)) return receipt({ ok:false, msg:'请选择有效渔具' })
  pendingUpgradeBy = who
  let res
  try {
    res = game.buyUpgrade({ shared:true, silent:true, target })
  } finally {
    pendingUpgradeBy = null
  }
  receipt(res)
  if (!res.ok) return
  showToast(`🤝 ${who} 用共享金币升级了「${res.info?.name || '渔具'}」`, 'success')
  if (state.capsule && res.info?.level >= FRAG_TOTAL) {
    scheduleUi(() => showToast('🧩 时光胶囊已集齐！和好友一起去神秘海域的漩涡吧', 'success'), 2200)
  }
}

/** 升级回执：互助好友同步演出；竞争模式提示好友进度 */
function onNetUpgraded(msg) {
  if (!mp.started) return
  if (mp.mode === 'coop') {
    if (mp.role !== 'guest') return
    const lv = Number(msg.level)
    const info = TOOL_LEVELS[lv]
    if (!info || !lv) return
    if (lv >= FRAG_TOTAL) capsuleReadyToPlay = true
    if (gameOver.value || drowning.value || mermaidRealm.value || puzzleOpen.value || (shopOpen.value && shelf.value === 'furniture')) {
      showToast(`共享渔具已升级至${info.name}，碎片 ${lv}/${FRAG_TOTAL}`, 'success')
      return
    }
    pendingFragment.value = { index: lv, total: FRAG_TOTAL, toolName: info.name }
    presentUpgrade(info, TOOL_LEVELS[msg.previous] ? msg.previous : lv - 1)
    return
  }
  if (msg.by && msg.by !== mp.id) {
    showToast(`🏁 ${msg.byName || '好友'} 升级了「${msg.name}」`, 'info')
  }
}

function onNetMystic(msg) {
  if (msg.action !== 'open') return
  if (!(mp.started && mp.mode === 'coop')) return
  if (state.mysticOpen) return
  mysticDialog.value = false
  game?.openMysticFromNet()
  game?.setControlLock(false)
  showToast(`🌀 ${mp.partner?.name || '好友'} 开启了神秘海域，漩涡出现了！`, 'success')
  if (mp.role === 'host') sendEcon()
}

function onNetWin(msg) {
  if (!mp.started || mp.mode !== 'race') return
  if (mp.raceLost || raceResult.value) return
  if (racePending.value?.isWinner) return   // 自己先到线，等演出完弹自己的胜利结算
  mp.raceLost = true
  racePending.value = {
    winner: msg.by || 'friend',
    winnerName: msg.name || msg.by || '好友',
    isWinner: false,
  }
}
function syncRaceResult() {
  if (!racePending.value || raceResult.value) return
  if (toolGained.value || puzzleOpen.value || capsuleCinema.value || enteringMystic.value || mermaidRealm.value) return
  raceResult.value = racePending.value
  racePending.value = null
}
function requestRematch() {
  raceResult.value = null
  racePending.value = null
  sendNet({ t: 'rematch' })
  resetNetRematch()
}
function resetNetRematch() {
  const now = performance.now()
  if (now - lastRematchAt < 900) return
  lastRematchAt = now
  raceResult.value = null
  racePending.value = null
  mp.raceLost = false
  purchasePending.value = 0
  partnerEcon.gold = 0
  partnerEcon.toolLevel = 0
  partnerEcon.alive = false
  restart()
  game?.setNetRole?.(mp.role)
  applyNetSpawn()
  if (mp.role === 'host') sendEcon()
  showToast('🔄 新的一局开始！', 'info')
}

/** 暂停菜单里的「两人重开本局」：先回到海面再广播重开 */
function rematchFromPause() {
  if (phase.value === 'paused') {
    phase.value = 'playing'
    game?.setPaused(false)
  }
  requestRematch()
}

/**
 * 引擎钩子：联机入夜结算（返回 true 表示由这里接管，不再走单机默认扣款）。
 * 规则：两个人都必须回家才安全。
 * - 互助模式：房主统一记账——只要有一方没回家，共享金币扣一半并广播结果；好友端等房主消息。
 * - 竞争模式：各算各的，没回家的人自己扣一半金币。
 */
function onNetNightSettle({ localSafe, partnerSafe }) {
  if (!mp.started) return false
  if (mp.mode === 'coop') {
    if (mp.role !== 'host') return true
    const teamSafe = localSafe && partnerSafe
    if (teamSafe) {
      showToast('🏠 你们都在家，安然度过夜晚', 'info')
      sendNet({ t: 'night', safe: true, lost: 0 })
    } else {
      const lost = Math.round(Math.max(0, state.gold) * 0.5)
      if (lost > 0) game.addGold(-lost, 'night', { lost })
      onNightPenalty()
      shakeScreen()
      const who = !localSafe && !partnerSafe
        ? '你们都没有及时回家'
        : !localSafe ? '你没有及时回家' : `${mp.partner?.name || '好友'}没有及时回家`
      showToast(`🌙 ${who}，共享金币损失 ${lost}`, 'danger')
      sendNet({ t: 'night', safe: false, lost })
    }
    return true
  }
  // 竞争模式：各自结算自己是否回家
  if (!localSafe) {
    const lost = Math.round(Math.max(0, state.gold) * 0.5)
    if (lost > 0) game.addGold(-lost, 'night', { lost })
    onNightPenalty()
    shakeScreen()
    showToast(`🌙 你没有及时回家，金币损失 ${lost}`, 'danger')
  } else {
    showToast('🏠 你已安全在家，安然度过夜晚', 'info')
  }
  return true
}

/** 互助好友端：收到房主的入夜结算结果 */
function onNetNight(msg) {
  if (!(mp.started && mp.mode === 'coop' && mp.role === 'guest')) return
  if (msg.safe) {
    showToast('🏠 你们都在家，安然度过夜晚', 'info')
    return
  }
  onNightPenalty()
  shakeScreen()
  showToast(`🌙 有队友没有及时回家，共享金币损失 ${Number(msg.lost) || 0}`, 'danger')
}

/** -engine 钩子：互助好友端把金币变动交给房主记账 */
function onNetGoldDelta(d, reason, meta) {
  if (mp.started && mp.mode === 'coop' && mp.role === 'guest') {
    if (d !== 0) sendNet({ t: 'gold', d, reason, meta: { count: meta?.count || 0, name: meta?.name || '' } })
    return true
  }
  return false
}

/** 引擎钩子：本端金币 / 升级变化后同步 */
function onNetEconomyChanged(reason, d, meta) {
  if (!mp.started) return
  if (mp.mode === 'coop') {
    if (mp.role !== 'host') return
    sendEcon()
    if (reason === 'upgrade') {
      const lv = state.toolLevel
      sendNet({
        t: 'upgraded',
        level: lv,
        previous: meta?.previous,
        name: TOOL_LEVELS[lv]?.name || `Lv.${lv}`,
        by: pendingUpgradeBy || mp.id,
        byName: pendingUpgradeBy || mp.id,
      })
    }
    return
  }
  sendEcon()
  if (reason === 'upgrade') {
    const lv = state.toolLevel
    sendNet({
      t: 'upgraded',
      level: lv,
      name: TOOL_LEVELS[lv]?.name || `Lv.${lv}`,
      by: mp.id,
      byName: mp.id,
    })
    // 竞争模式：第一个换齐全部渔具的人获胜；已经输掉本局的人后来集齐也不再判胜
    if (lv >= TOOL_LEVELS.length - 1 && !mp.raceLost && !raceResult.value && !racePending.value) {
      sendNet({ t: 'win', by: mp.id, name: mp.id })
      racePending.value = { winner: mp.id, winnerName: mp.id, isWinner: true }
    }
  }
}

/** 竞争模式：只有先换齐渔具的胜者才能开启时空漩涡，败者集齐后也不解锁 */
function canUnlockMystic() {
  if (!(mp.started && mp.mode === 'race')) return true
  if (mp.raceLost) return false     // 已经输掉本局：即使后来集齐渔具也不能开漩涡
  const r = raceResult.value || racePending.value
  return !r || !!r.isWinner
}

/** 引擎钩子：互助联机时，两位都靠近漩涡才允许驶入 */
function canEnterMystic() {
  if (!(mp.started && mp.mode === 'coop')) return true
  if (!partnerPose.initialized || performance.now() - partnerPose.at > 4000) return true
  if (partnerPose.realm !== 0) return false
  const d = Math.hypot(partnerPose.x - MYSTIC.x, partnerPose.z - MYSTIC.z)
  return d < MYSTIC.enterR + 1.5
}
function onMysticWait() {
  const now = Date.now()
  if (now - lastWaitToast < 2600) return
  lastWaitToast = now
  showToast('⏳ 等好友也把船开到漩涡旁，两位一起驶入时空隧道', 'info')
}

// ---------- 生命周期 ----------
onMounted(() => {
  try {
    game = new FishingGame(canvasRef.value, {
      state,
      toast: showToast,
      onCatch,
      onFrame: (dt) => { updateUi(dt); syncAssetGate(); netTick(dt); syncRaceResult() },
      toggleShop,
      togglePause,
      onBait: (active, sec) => {
        baitActive.value = active
        baitTimeLeft.value = sec
      },
      shopIsOpen: () => shopOpen.value,
      closeShop,
      onInteraction: action => { interaction.value = action },
      onUsePrompt: text => { useHint.value = text || '' },
      onRoom: kind => { roomKind.value = kind; toolsOpen.value = false },
      onDamage,
      onDayTime,
      onTsunamiWarning,
      onTsunamiLand,
      onDrownStart,
      onGameOver,
      onNightWarning,
      onNightPenalty,
      onNightfall: ({ safe }) => { if (!safe) onNightPenalty() },
      netNightPenalty: onNetNightSettle,
      // 时光胶囊 / 神秘海域
      onFragment,
      onCapsuleComplete,
      onMysticLocked,
      onMysticPrompt,
      onMysticEnterStart: onEnteringMystic,
      onMermaidRealm,
      // 人鱼王国
      onKingdomDialogue,
      onSkillCard,
      onKingdomHint,
      onJewelPickup,
      onJewelFragments,
      onKeyReady,
      onRescueStart,
      onRealmReward,
      onRescueDone,
      onRealmPhase,
      onRealmExitKeepProgress,
      // 联机：金币记账 / 广播、漩涡协同
      onEconomyChanged: onNetEconomyChanged,
      onGoldDelta: onNetGoldDelta,
      canUnlockMystic,
      canEnterMystic,
      onMysticWait,
      shake: shakeScreen,
    })
    // 开始界面：世界渲染为背景（海面/鱼群动画），船锁定等待进入
    game.setRunning(true)
    game.setControlLock(true)
    window.addEventListener('blur', pauseOnBlur)
    document.addEventListener('visibilitychange', onVisibility)
  } catch (e) {
    console.error('[App] 游戏初始化失败:', e && e.stack ? e.stack : e)
    webglError.value = e?.message || String(e)
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('blur', pauseOnBlur)
  document.removeEventListener('visibilitychange', onVisibility)
  uiTimers.clear()
  try { mpClient?.leave() } catch { /* 忽略 */ }
  game?.dispose()
})
</script>

<template>
  <div class="game-root" :class="{ shake: shaking && shakeEnabled && phase === 'playing', 'in-realm': mermaidRealm, 'in-cine': enteringMystic }">
    <canvas ref="canvasRef" class="gl-canvas"></canvas>

    <!-- WebGL 不可用提示 -->
    <div v-if="webglError" class="overlay webgl-error">
      <div class="card">
        <h2 style="margin: 0 0 14px">⚠️ 3D 画面无法启动</h2>
        <p style="margin: 0 0 10px; color: #ffd6d6">{{ webglError }}</p>
        <p style="margin: 0; font-size: 13px; color: #b8d8f2; line-height: 1.8">
          请用电脑上的 <b>Chrome</b> 或 <b>Edge</b> 浏览器打开本页面；
          如果当前是在微信 / 豆包客户端内打开的，请把地址复制到独立浏览器中访问。
        </p>
      </div>
    </div>

    <!-- ==================== 开始界面 ==================== -->
    <transition name="fade">
      <div v-if="phase === 'menu'" class="overlay start-screen">
        <StartScene :resume="!!game?.paused && !gameOver" :loading="assetsLoading" :wait-sec="loadingWaitSec" :done="loadingDone" :total="loadingTotal" @start="startGame" @invite="openLobby" />
      </div>
    </transition>

    <div class="gameplay" :inert="phase !== 'playing'" :hidden="phase === 'menu'">
    <!-- ==================== HUD（人鱼王国里整层隐藏，两套玩法互不干扰） ==================== -->
    <div v-if="!mermaidRealm" class="hud">
      <div class="hud-left">
        <button
          class="shop-btn"
          :class="{ far: !shelf }"
          @click="toggleShop"
          :title="shelf ? '挑选货架商品' : '蓝潮精品店 · 查看渔具和家具价目'"
        >⚒️ 商店</button>
        <div class="stat gold">
          💰 {{ state.gold }} <span class="stat-label">金币</span>
          <transition name="pop">
            <span v-if="damageFlash" class="damage-float">-{{ damageFlash }}</span>
          </transition>
        </div>
        <div class="stat">🐟 {{ state.fishCount }} <span class="stat-label">渔获</span></div>
        <div class="equip-row">
          <span class="equip-chip on">{{ toolIcon(state.activeTool) }} {{ currentTool.name }}</span>
          <span class="equip-chip on">范围 {{ currentTool.radius.toFixed(1) }}m</span>
          <span class="equip-chip" :class="{ on: hasBait }">饵 {{ hasBait ? '已解锁' : '未解锁' }}</span>
        </div>
      </div>
      <div class="hud-right">
        <div class="op-hint" v-if="phase === 'playing' && !shopOpen && !gameOver">
          <strong>{{ objective }}</strong>
          <span>WASD 移动 · Shift 加速 · 按住鼠标中键转视角 · Esc 暂停与操作说明</span>
        </div>
        <div v-if="baitActive" class="cooldown bait">🍤 鱼饵剩余 {{ Math.ceil(baitTimeLeft) }}s</div>
      </div>
    </div>

    <!-- ==================== 联机徽标（海面 / 人鱼王国通用） ==================== -->
    <transition name="fade">
      <div v-if="mp.started && phase === 'playing'" class="net-pill" :class="mp.mode" data-testid="net-pill">
        <span class="np-tag">{{ mp.mode === 'coop' ? '🤝 互助联机' : '🏁 竞争联机' }}</span>
        <span class="np-room">房间 <b>{{ mp.code }}</b></span>
        <span class="np-me">我 <b>{{ mp.id }}</b></span>
        <span class="np-foe">好友 <b>{{ mp.partner?.name || '已离开' }}</b></span>
        <span v-if="mp.mode === 'coop'" class="np-extra">💰 共享金币、渔具和家具</span>
        <span v-else class="np-extra">好友渔具 Lv.{{ partnerEcon.toolLevel }}/{{ TOOL_LEVELS.length - 1 }}<template v-if="partnerEcon.alive"> · 💰 {{ partnerEcon.gold }}</template></span>
      </div>
    </transition>

    <!-- ==================== 左侧「工具」按钮 + 渔具切换 ==================== -->
    <div v-if="phase === 'playing' && !mermaidRealm" class="tool-dock">
      <div class="dock-col">
        <button
          class="tool-btn"
          :class="{ active: toolsOpen }"
          title="我的渔具（点击切换）"
          @click="toolsOpen = !toolsOpen"
        >
          <span class="icon">{{ toolIcon(state.activeTool) }}</span>
          <span class="txt">工具</span>
        </button>

        <!-- 时光胶囊拼图进度（工具正下方） -->
        <button
          class="tool-btn puzzle-dock"
          :class="{ ready: state.capsule, full: state.fragments >= FRAG_TOTAL }"
          title="时光胶囊拼图（升级渔具收集碎片）"
          @click="openPuzzleView"
        >
          <span class="icon">🧩</span>
          <span class="txt">胶囊</span>
          <span class="puzzle-badge">{{ capsuleProgress }}</span>
        </button>
      </div>

      <transition name="slide">
        <div v-if="toolsOpen" class="tool-panel">
          <h4>我的渔具</h4>
          <button
            v-for="t in TOOL_LEVELS"
            :key="t.level"
            class="tool-item"
            :class="{ on: t.level === state.activeTool, locked: t.level > state.toolLevel }"
            :disabled="t.level > state.toolLevel"
            @click="selectTool(t.level)"
          >
            <span class="ti-icon">{{ toolIcon(t.level) }}</span>
            <span class="ti-name">{{ t.name }}</span>
            <span class="ti-meta">
              {{ t.level > state.toolLevel ? '未解锁' : `范围 ${t.radius.toFixed(1)}m` }}
            </span>
          </button>
          <div class="tool-tip">点击即可随时更换手上的渔具</div>
        </div>
      </transition>

    </div>

    <!-- ==================== 时光胶囊：拼图弹窗 ==================== -->
    <transition name="fade">
      <div v-if="puzzleOpen" class="overlay puzzle-overlay">
        <div class="puzzle-card" :class="{ complete: state.capsule }">
          <div class="puzzle-head">
            <h2>时光胶囊</h2>
            <p class="puzzle-sub">
              {{ state.capsule ? '五枚碎片已拼合 —— 一整颗时光胶囊' : '每升级一次渔具，点亮一枚时光胶囊碎片' }}
            </p>
          </div>

          <CapsulePuzzle
            :collected="Math.min(state.fragments, FRAG_TOTAL)"
            :total="FRAG_TOTAL"
            :highlight="puzzleHighlight"
            :glow="state.capsule"
            :width="152"
          />

          <div class="puzzle-list">
            <div
              v-for="t in TOOL_LEVELS.slice(1)"
              :key="t.level"
              class="pl-item"
              :class="{ on: state.toolLevel >= t.level }"
            >
              <span class="pl-ico">{{ toolIcon(t.level) }}</span>
              <span class="pl-name">{{ t.name }}</span>
              <span class="pl-state">{{ state.toolLevel >= t.level ? '已点亮' : '待升级' }}</span>
            </div>
          </div>

          <button class="btn-primary puzzle-close" @click="closePuzzle">
            {{ state.capsule ? (capsuleTaken ? '关 闭' : '收下时光胶囊') : '关 闭' }}
          </button>
        </div>
      </div>
    </transition>

    <!-- ==================== 时光胶囊：获得动画 ==================== -->
    <transition name="fade">
      <div v-if="capsuleCinema" class="overlay capsule-cinema">
        <div class="cine-rays"></div>
        <div class="cine-rings">
          <span v-for="n in 3" :key="n" class="cine-ring" :style="{ animationDelay: n * 0.5 + 's' }"></span>
        </div>

        <div class="cine-stage">
          <CapsulePuzzle :collected="FRAG_TOTAL" :total="FRAG_TOTAL" :glow="true" :width="200" class="cine-capsule" />
        </div>

        <div class="cine-text">
          <h1 v-if="cinemaStep >= 2" class="cine-title">恭喜你获得时光胶囊</h1>
          <p v-if="cinemaStep >= 3" class="cine-line">获得了探索海洋未知领域的力量</p>
          <div v-if="cinemaStep >= 4" class="cine-skill">
            <span class="skill-ico">🧜‍♀️</span>
            <span class="skill-name">人鱼技能</span>
            <span class="skill-tag">已觉醒</span>
          </div>
        </div>

        <button v-if="cinemaStep >= 2" class="btn-primary cine-btn" @click="closeCinema">点击收下</button>
        <p v-if="cinemaStep >= 2" class="cine-hint">收下时光胶囊，继续冒险</p>
      </div>
    </transition>

    <!-- ==================== 神秘海域：未解锁提示 ==================== -->
    <transition name="fade">
      <div v-if="mysticLocked" class="mystic-locked">
        <div class="ml-badge">!</div>
        <div class="ml-text">
          <b>未解锁此领域</b>
          <span>请先获取时光胶囊</span>
        </div>
      </div>
    </transition>

    <!-- ==================== 神秘海域：开启确认 ==================== -->
    <transition name="fade">
      <div v-if="mysticDialog" class="overlay mystic-overlay">
        <div class="mystic-card">
          <div class="mc-glow"></div>
          <div class="mc-head">
            <div class="mc-ico">🌀</div>
            <h2>神秘海域</h2>
          </div>
          <p class="mc-text">时光胶囊在你掌心发烫……<br />是否开启这片被迷雾封锁的海域？</p>
          <div class="mc-actions">
            <button class="btn-yes" @click="acceptMystic">是</button>
            <button class="btn-no" @click="declineMystic">否</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- ==================== 驶入漩涡：转场 ==================== -->
    <transition name="fade">
      <div v-if="enteringMystic" class="overlay entering-fx">
        <div class="ef-veil"></div>
        <div class="ef-flash"></div>
        <p class="ef-text">漩涡深处，是另一个世界……</p>
      </div>
    </transition>

    <!-- ==================== 人鱼王国 ==================== -->
    <MermaidRealm
      v-if="mermaidRealm"
      :dialogue="realmDialogue"
      :card="realmCard"
      :hint="realmHint"
      :fragments="jewelFragments"
      :target="jewelTarget"
      :has-key="jewelKey"
      :pickup="realmPickup"
      :mission-done="realmMissionDone"
      :phase="realmPhase"
      @leave="leaveMermaid"
      @finish="onRealmFinish"
      @replay="onRealmReplay"
      @accept-gift="onRealmAcceptGift"
    />

    <!-- ==================== 昼夜指示器 ==================== -->
    <div v-if="phase === 'playing' && !mermaidRealm" class="day-hud" :class="dayInfo.stage">
      <div class="day-icon">
        <span v-if="dayInfo.stage === 'night'">🌙</span>
        <span v-else-if="dayInfo.stage === 'dusk'">🌇</span>
        <span v-else>☀️</span>
      </div>
      <div class="day-text">
        <b>{{ stageLabel }}</b>
        <em v-if="dayInfo.paused" class="clock-paused">⏸ 购物中 · 暂停计时</em>
      </div>
    </div>

    <!-- 距天黑 30 秒提示一次；15 秒时常驻倒计时 -->
    <transition name="fade">
      <div v-if="nightWarning && dayInfo.stage !== 'night'" class="night-warning">
        <div class="nw-title">⏳ 距离天黑还有 {{ nightWarning === 15 ? nightCountdown : nightWarning }} 秒</div>
        <div class="nw-sub">立刻回到「家」的院子里，否则金币会被海浪卷走一半</div>
      </div>
    </transition>

    <!-- 海啸警报：红黑警报，比黑夜提示严重得多 -->
    <transition name="fade">
      <div v-if="tsunamiWarn && !gameOver && (tsunamiWarn !== 15 || tsunamiCountdown > 0)" class="tsunami-warning">
        <div class="tw-stripes"></div>
        <div class="tw-body">
          <div class="tw-title">⚠️ 海啸警报 ⚠️</div>
          <div class="tw-count">距离海啸登陆还有 <b>{{ tsunamiWarn === 15 ? tsunamiCountdown : tsunamiWarn }}</b> 秒</div>
          <div class="tw-sub">巨浪将吞噬一切！立刻回到「家」的院子里躲避，否则会被卷入深海！</div>
        </div>
        <div class="tw-stripes flip"></div>
      </div>
    </transition>

    <!-- 溺水遮罩：蓝色水幕 + 上浮气泡，随死亡动画出现 -->
    <transition name="fade">
      <div v-if="drowning && !gameOver" class="drown-overlay">
        <span v-for="n in 12" :key="n" class="drown-bubble" :style="bubbleDrift(n)"></span>
      </div>
    </transition>

    <!-- 归零惩罚 -->
    <transition name="fade">
      <div v-if="nightPenalty" class="night-penalty">
        <div class="np-title">🌑 天黑了，你没有及时回家</div>
        <div class="np-sub">金币被海浪卷走了一半（渔具保留）</div>
      </div>
    </transition>

    <!-- ==================== 游戏结束（海啸死亡） ==================== -->
    <transition name="fade">
      <div v-if="gameOver" class="overlay gameover-screen">
        <div class="go-wave w1"></div>
        <div class="go-wave w2"></div>
        <div class="go-inner">
          <div class="go-icon">🌊</div>
          <h1 class="go-title">游戏失败</h1>
          <div class="go-sub">你被海啸卷入了深海……</div>
          <div class="go-btns" :class="{ show: gameOverReady }">
            <button class="btn-restart" @click="restart">🔄 重新开始</button>
            <button class="btn-gohome" @click="backToMenu">🏠 返回主页</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- 捕获反馈：每捕到一条都弹一次，新的直接覆盖旧的（不堆叠） -->
    <transition-group name="catchpop" tag="div" class="catch-feed">
      <div
        v-for="c in catchFeed"
        :key="c.id"
        class="catch-feedback"
        :class="`tier-${c.size}`"
      >
        <span class="cf-badge">{{ ['', '小鱼', '中鱼', '大鱼', '巨物'][c.size] || '海货' }}</span>
        捕获 <b>{{ c.name }}</b><span v-if="c.count > 1">共 {{ c.count }} 条</span>
        <span class="cf-gold">+{{ c.gold }}</span>
      </div>
    </transition-group>

    <!-- 顶部提示 -->
    <transition name="fade">
      <div v-if="toast" class="toast" role="status" :class="[toastType, { shopping: shopOpen }]">{{ toast }}</div>
    </transition>

    <!-- ==================== 获得渔具（升级演出） ==================== -->
    <transition name="toolget">
      <div v-if="toolGained" class="tool-get" @click="dismissToolGain">
        <div class="tg-rays" aria-hidden="true"></div>
        <div class="tg-card">
          <div class="tg-label">获得渔具</div>
          <div class="tg-icon">{{ toolGained.icon }}</div>
          <div class="tg-name">{{ toolGained.name }}</div>
          <div class="tg-detail">
            <span class="tg-tag">Lv.{{ toolGained.level }}</span>
            <span>抛竿范围 {{ toolGained.radius }}m</span>
            <span v-if="toolGained.radius > toolGained.prevRadius" class="tg-up">
              +{{ (toolGained.radius - toolGained.prevRadius).toFixed(1) }}
            </span>
            <span>每次 {{ toolGained.maxCatch }} 条</span>
            <span>碎片 +{{ toolGained.gained }}</span>
          </div>
          <div class="tg-next">时光胶囊碎片 · 即将显现</div>
        </div>
        <div class="tg-shine" aria-hidden="true"></div>
      </div>
    </transition>

    <transition name="fade">
      <BoutiqueShop v-if="shopOpen" :state="state" :shelf="shelf" :pending="!!purchasePending"
        :shared="mp.started && mp.mode === 'coop'" @close="closeShop" @buy="checkout" />
    </transition>
    <transition name="fade">
      <div v-if="interaction && phase === 'playing' && !shopOpen && !puzzleOpen && !toolGainActive && !mermaidRealm && !drowning && !gameOver && !capsuleCinema" class="shop-near-tip" :class="{ indoors: roomKind }">
        按 <b>Tab</b> {{ hints[interaction] }}
      </div>
    </transition>
    <transition name="fade">
      <div v-if="useHint && phase === 'playing' && !shopOpen && !puzzleOpen && !toolGainActive && !mermaidRealm && !drowning && !gameOver && !capsuleCinema" class="use-near-tip">
        按 <b>E</b> {{ useHint }}
      </div>
    </transition>

    </div>
    <!-- ==================== 暂停 ==================== -->
    <transition name="fade">
      <div v-if="phase === 'paused'" class="overlay pause-screen" role="dialog" aria-modal="true" aria-labelledby="pause-title">
        <div class="card">
          <h2 id="pause-title">{{ confirmRestart ? '重新开始？' : '游戏暂停' }}</h2>
          <template v-if="confirmRestart">
            <p>将清空本局 {{ state.gold }} 金币、住宅家具、渔具升级、胶囊碎片和王国任务进度。此操作无法撤销。</p>
            <button class="btn-primary" @click="confirmRestart = false">取消</button>
            <button class="btn-secondary reset-action" @click="restart">清空本局并重开</button>
          </template>
          <template v-else>
            <div class="quality-picker" role="group" aria-label="画质">
              <span>画质</span>
              <button v-for="(label, mode) in qualityOptions" :key="mode" :aria-pressed="quality === mode" @click="changeQuality(mode)">{{ label }}</button>
            </div>
            <label class="sound-setting">音量 <input type="range" min="0" max="100" v-model.number="volume"> {{ volume }}%</label>
            <label class="shake-setting"><input type="checkbox" v-model="shakeEnabled"> 画面震动</label>
            <p v-if="mermaidRealm">WASD 游动 · Shift 加速 · 按住鼠标中键转视角 · 滚轮缩放 · Tab 潜水<br>Q 上浮 · E 下潜 · 按住空格拾取，单按开门</p>
            <p v-else>WASD 移动 · Shift 加速 · 按住鼠标中键转视角<br>空格捕鱼 · 1–6 换渔具 · Z 投饵<br>岛上 Tab 切视角，靠近蓝顶商店或红顶住宅正门时按 Tab 进屋<br>室内靠近货架按 Tab 购物，回到箭头地垫按 Tab 出门<br>家里靠近沙发 / 餐椅 / 床按 E 坐下或躺下休息，再按 E 起身</p>
            <details class="model-credits">
              <summary>模型来源与鱼类原型</summary>
              <p>海滩道具、椰树、螃蟹、木船、小丑鱼、海龟与大白鲨来自 Grab3D（CC0）。海滨商店、别墅与彩色珊瑚使用本项目自制模型。</p>
              <p>以下鱼模由 <a href="https://animundo.app/" target="_blank" rel="noopener noreferrer">Animundo</a> 提供，依照 <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a> 使用。保留游泳动作，调整尺寸，部分改色和斑纹。</p>
              <div v-for="[original, names] in Object.entries({blue_tang:'蓝唐鱼、紫罗兰鱼', butterflyfish:'蝴蝶鱼、神仙鱼', parrotfish:'鹦嘴鱼', yellowfin_tuna:'金枪鱼', bream:'黄雀鲷、黄金鱼王', vendace:'青纹灯鱼', atlantic_salmon:'粉斑鱼', roach:'锦鲤', yellowtail_fusilier:'彩虹鱼', giant_trevally:'蓝纹鲷', perch:'石斑鱼'})" :key="original">
                {{ names }} · <a :href="`https://animundo.app/en-us/animals/${original}`" target="_blank" rel="noopener noreferrer">{{ original.replaceAll('_', ' ') }}</a>
              </div>
            </details>
            <div v-if="mp.started" class="pause-net" data-testid="pause-net">
              <b>{{ mp.mode === 'coop' ? '🤝 互助联机' : '🏁 竞争联机' }}</b>
              <span>房间 {{ mp.code }} · 我 {{ mp.id }} · 好友 {{ mp.partner?.name || '已离开' }}</span>
              <em v-if="mp.mode === 'coop'">金币与渔具进度由两位玩家共享；离开房间会转为单人并保留当前进度。</em>
            </div>
            <button class="btn-primary" @click="togglePause">继续游戏</button>
            <template v-if="!mp.started">
              <button class="btn-secondary" @click="backToMenu">返回主页，保留本局</button>
              <button class="btn-secondary reset-action" @click="confirmRestart = true">重新开始</button>
            </template>
            <template v-else>
              <button v-if="mp.mode === 'race'" class="btn-secondary" data-testid="pause-rematch" @click="rematchFromPause">🔄 两人重开本局</button>
              <button class="btn-secondary reset-action" data-testid="pause-leave-net" @click="leaveNetSession">离开联机房间</button>
            </template>
          </template>
        </div>
      </div>
    </transition>

    <!-- ==================== 竞争模式结算 ==================== -->
    <transition name="fade">
      <div v-if="raceResult" class="overlay race-overlay" data-testid="race-result">
        <div class="race-card" :class="{ win: raceResult.isWinner }" role="dialog" aria-modal="true">
          <div class="race-rays" aria-hidden="true"></div>
          <div class="race-ico">{{ raceResult.isWinner ? '🏆' : '🏁' }}</div>
          <h2>{{ raceResult.isWinner ? '你赢得了比赛！' : '比赛结束' }}</h2>
          <p v-if="raceResult.isWinner">
            你率先换齐全部渔具（Lv.{{ TOOL_LEVELS.length - 1 }} {{ TOOL_LEVELS[TOOL_LEVELS.length - 1].name }}）！<br>
            现在可以驶向海上的<strong>时空漩涡</strong>，打开它进入人鱼王国。
          </p>
          <p v-else>
            好友 <strong>{{ raceResult.winnerName }}</strong> 率先换齐全部渔具，赢得了这场比赛。<br>
            你可以继续在这片海域捕鱼，或者再来一局分出高下。
          </p>
          <div class="race-actions">
            <button v-if="raceResult.isWinner" class="btn-primary" data-testid="race-continue" @click="raceResult = null">继续 · 前往神秘漩涡</button>
            <button v-else class="btn-secondary" data-testid="race-continue" @click="raceResult = null">继续游玩</button>
            <button class="btn-secondary" data-testid="race-rematch" @click="requestRematch">🔄 再来一局</button>
            <button class="btn-secondary reset-action" @click="leaveNetSession">离开联机房间</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- ==================== 联机大厅弹窗 ==================== -->
    <MultiplayerLobby
      :mp="mp"
      @close="closeLobby"
      @host="createNetRoom"
      @join="joinNetRoom"
      @mode="setRoomMode"
      @start="startNetMatch"
      @leave="onLobbyLeave"
      @clear-error="clearMpError"
    />

  </div>
</template>

<style scoped>
.game-root {
  position: fixed;
  inset: 0;
  overflow: hidden;
  font-family: 'PingFang SC', 'Microsoft YaHei', sans-serif;
  user-select: none;
}
.gl-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  cursor: crosshair;
}

/* ---------- 通用遮罩与卡片 ---------- */
.overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(6, 26, 52, 0.4);
  backdrop-filter: blur(3px);
  z-index: 20;
}
.card {
  background: linear-gradient(160deg, rgba(12, 46, 88, 0.94), rgba(6, 26, 52, 0.94));
  border: 1px solid rgba(140, 205, 255, 0.35);
  border-radius: 18px;
  padding: 30px 38px;
  color: #eaf6ff;
  text-align: center;
  box-shadow: 0 18px 60px rgba(0, 20, 50, 0.55);
  max-width: 600px;
}

/* ---------- 按钮（通用） ---------- */
.btn-primary {
  padding: 13px 42px;
  font-size: 18px;
  letter-spacing: 6px;
  color: #06283f;
  background: linear-gradient(180deg, #a8e8ff, #3ea8f2);
  border: 2px solid rgba(255, 255, 255, 0.55);
  border-radius: 40px;
  cursor: pointer;
  font-weight: 800;
  box-shadow: 0 8px 32px rgba(60, 170, 255, 0.55), inset 0 2px 6px rgba(255, 255, 255, 0.6);
  transition: transform 0.16s, box-shadow 0.16s;
}
.btn-primary:hover {
  transform: translateY(-3px) scale(1.03);
  box-shadow: 0 14px 40px rgba(60, 170, 255, 0.75), inset 0 2px 6px rgba(255, 255, 255, 0.7);
}
.key {
  display: inline-block;
  min-width: 46px;
  padding: 1px 8px;
  border-radius: 6px;
  background: rgba(120, 200, 255, 0.16);
  border: 1px solid rgba(140, 205, 255, 0.45);
  color: #bce6ff;
  font-size: 12px;
  text-align: center;
  font-weight: 600;
}

/* ---------- 按钮（通用） ---------- */
.btn-secondary {
  margin-top: 14px;
  width: 100%;
  padding: 11px;
  font-size: 15px;
  color: #cfe8fa;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(140, 205, 255, 0.35);
  border-radius: 24px;
  cursor: pointer;
  transition: background 0.15s;
}
.btn-secondary:hover {
  background: rgba(255, 255, 255, 0.16);
}

/* ---------- HUD ---------- */
.hud {
  position: absolute;
  top: 14px;
  left: 16px;
  right: 16px;
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  pointer-events: none;
  z-index: 10;
}
.hud-left {
  display: flex;
  flex-direction: column;
  gap: 8px;
  pointer-events: auto;
}
.shop-btn {
  width: fit-content;
  padding: 8px 18px;
  background: linear-gradient(180deg, #ffd43b, #f59f00);
  border: 2px solid rgba(255, 255, 255, 0.6);
  border-radius: 22px;
  color: #3a2a00;
  font-size: 15px;
  font-weight: 800;
  cursor: pointer;
  box-shadow: 0 4px 16px rgba(255, 190, 40, 0.5);
  transition: transform 0.15s, box-shadow 0.15s;
}
.shop-btn:hover {
  transform: translateY(-2px) scale(1.04);
  box-shadow: 0 8px 24px rgba(255, 190, 40, 0.7);
}
/* 离商店太远：按钮亮着（可以点开看价目），但颜色收一点，
 * 提示「远处只能看、不能买」。别做成 not-allowed —— 它确实能点。 */
.shop-btn.far {
  background: linear-gradient(180deg, #ffe9a3, #f0c260);
  border-color: rgba(255, 255, 255, 0.45);
  box-shadow: 0 4px 12px rgba(255, 190, 40, 0.28);
}
.shop-btn.far:hover {
  transform: translateY(-1px) scale(1.02);
  box-shadow: 0 6px 18px rgba(255, 190, 40, 0.45);
}
/* 商店面板顶部：不在摊位旁时的提示条 */
.shop-far-tip {
  margin: 2px 0 12px;
  padding: 10px 14px;
  border-radius: 12px;
  background: rgba(255, 96, 84, 0.14);
  border: 1px solid rgba(255, 130, 110, 0.42);
  color: #ffd9d3;
  font-size: 13.5px;
  line-height: 1.5;
  text-align: left;
}
.stat {
  width: fit-content;
  padding: 6px 14px;
  background: rgba(8, 34, 64, 0.72);
  border: 1px solid rgba(140, 205, 255, 0.28);
  border-radius: 20px;
  color: #fff;
  font-size: 16px;
  font-weight: 700;
  backdrop-filter: blur(4px);
}
.stat.gold {
  background: rgba(90, 58, 8, 0.6);
  border-color: rgba(255, 200, 90, 0.45);
}
.stat-label {
  font-size: 11px;
  font-weight: 400;
  color: #bfe0f8;
  margin-left: 2px;
}
.equip-row {
  display: flex;
  gap: 6px;
}
.equip-chip {
  padding: 3px 10px;
  font-size: 12px;
  border-radius: 14px;
  background: rgba(8, 34, 64, 0.66);
  border: 1px solid rgba(140, 205, 255, 0.25);
  color: #9dc4e2;
}
.equip-chip.on {
  color: #ffe08a;
  border-color: rgba(255, 200, 90, 0.5);
  background: rgba(80, 50, 6, 0.55);
}
.hud-right {
  text-align: right;
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: flex-end;
}
.op-hint {
  font-size: 12px;
  color: #cfe8fa;
  background: rgba(8, 34, 64, 0.55);
  border-radius: 14px;
  padding: 5px 12px;
  backdrop-filter: blur(4px);
}
.cooldown {
  font-size: 12px;
  color: #ffd8a8;
  background: rgba(80, 40, 4, 0.6);
  border-radius: 14px;
  padding: 4px 12px;
}
.cooldown.bait {
  color: #b5f3c0;
  background: rgba(16, 70, 40, 0.6);
}

/* ---------- 左侧「工具」按钮与渔具面板 ---------- */
.tool-dock {
  position: absolute;
  left: 16px;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  align-items: flex-start;
  gap: 10px;
  z-index: 12;
  pointer-events: none;
}
.tool-btn {
  pointer-events: auto;
  width: 66px;
  padding: 11px 6px 9px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  background: linear-gradient(180deg, rgba(20, 70, 118, 0.94), rgba(8, 32, 60, 0.94));
  border: 2px solid rgba(140, 205, 255, 0.5);
  border-radius: 18px;
  color: #eaf6ff;
  cursor: pointer;
  box-shadow: 0 6px 22px rgba(0, 20, 50, 0.45);
  transition: transform 0.15s, border-color 0.15s, box-shadow 0.15s;
}
.tool-btn:hover {
  transform: translateY(-2px) scale(1.05);
  border-color: rgba(255, 210, 110, 0.85);
  box-shadow: 0 10px 28px rgba(0, 30, 70, 0.6);
}
.tool-btn.active {
  border-color: #ffd43b;
  box-shadow: 0 0 22px rgba(255, 200, 80, 0.55);
}
.tool-btn .icon {
  font-size: 27px;
  line-height: 1;
  filter: drop-shadow(0 2px 5px rgba(0, 0, 0, 0.45));
}
.tool-btn .txt {
  font-size: 12px;
  letter-spacing: 3px;
  font-weight: 800;
  color: #cfe8fa;
}
.tool-panel {
  pointer-events: auto;
  width: 208px;
  padding: 10px 10px 8px;
  background: rgba(8, 32, 60, 0.95);
  border: 1px solid rgba(140, 205, 255, 0.38);
  border-radius: 16px;
  backdrop-filter: blur(6px);
  box-shadow: 0 14px 40px rgba(0, 20, 50, 0.6);
}
.tool-panel h4 {
  margin: 0 0 8px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 4px;
  color: #9cc4e2;
  text-align: center;
}
.tool-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 9px;
  margin-bottom: 5px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid transparent;
  border-radius: 11px;
  color: #dff0ff;
  cursor: pointer;
  text-align: left;
  transition: background 0.14s, border-color 0.14s, transform 0.14s;
}
.tool-item:hover:not(.locked) {
  background: rgba(255, 255, 255, 0.13);
  transform: translateX(2px);
}
.tool-item.on {
  background: rgba(96, 64, 8, 0.62);
  border-color: rgba(255, 210, 110, 0.75);
}
.tool-item.locked {
  opacity: 0.32;
  cursor: not-allowed;
}
.tool-item .ti-icon {
  font-size: 19px;
  line-height: 1;
}
.tool-item .ti-name {
  font-size: 13px;
  font-weight: 700;
}
.tool-item .ti-meta {
  margin-left: auto;
  font-size: 10px;
  color: #9cc4e2;
}
.tool-tip {
  margin-top: 6px;
  font-size: 10px;
  line-height: 1.6;
  color: #8fb6d4;
  text-align: center;
}
.slide-enter-active,
.slide-leave-active {
  transition: opacity 0.2s, transform 0.2s;
}
.slide-enter-from,
.slide-leave-to {
  opacity: 0;
  transform: translateX(-14px);
}
.damage-float {
  margin-left: 6px;
  font-size: 14px;
  font-weight: 900;
  color: #ff6b6b;
  text-shadow: 0 0 10px rgba(255, 60, 60, 0.8);
}

/* ---------- 捕获反馈 ---------- */
/* 捕获反馈：每条鱼一条，从下往上堆叠（撒网一次捕多条时全部可见） */
.catch-feed {
  position: absolute;
  top: 15%;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  z-index: 15;
  pointer-events: none;
}
.catch-feedback {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 18px;
  background: rgba(6, 40, 60, 0.86);
  border: 1px solid rgba(140, 225, 255, 0.5);
  border-radius: 30px;
  color: #eaf9ff;
  font-size: 16px;
  box-shadow: 0 8px 26px rgba(0, 40, 80, 0.45);
  white-space: nowrap;
  backdrop-filter: blur(2px);
}
.catch-feedback b {
  color: #ffe08a;
}
.cf-badge {
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 20px;
  background: rgba(140, 225, 255, 0.16);
  color: #a9e4ff;
  letter-spacing: 0.06em;
}
.cf-gold {
  color: #ffd24a;
  font-weight: 700;
}
/* 越大越贵：巨物的提示带金色光边 */
.catch-feedback.tier-2 {
  border-color: rgba(150, 240, 200, 0.55);
}
.catch-feedback.tier-2 .cf-badge {
  background: rgba(120, 240, 190, 0.16);
  color: #9df3c6;
}
.catch-feedback.tier-3 {
  border-color: rgba(190, 165, 255, 0.6);
  box-shadow: 0 8px 26px rgba(80, 40, 160, 0.45);
}
.catch-feedback.tier-3 .cf-badge {
  background: rgba(180, 150, 255, 0.18);
  color: #d3c2ff;
}
.catch-feedback.tier-4 {
  border-color: rgba(255, 214, 110, 0.8);
  box-shadow: 0 8px 30px rgba(180, 120, 10, 0.55), 0 0 22px rgba(255, 200, 80, 0.35);
}
.catch-feedback.tier-4 .cf-badge {
  background: rgba(255, 208, 90, 0.2);
  color: #ffe08a;
}
.catchpop-enter-active {
  transition: all 0.26s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.catchpop-leave-active {
  transition: all 0.34s ease;
  position: absolute;
}
.catchpop-enter-from {
  opacity: 0;
  transform: translateY(14px) scale(0.82);
}
.catchpop-leave-to {
  opacity: 0;
  transform: translateY(-10px) scale(0.94);
}
.catchpop-move {
  transition: transform 0.24s ease;
}

/* ---------- 昼夜指示器 ---------- */
.day-hud {
  position: absolute;
  top: 16px;
  right: 18px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 14px 8px 10px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.72);
  border: 1px solid rgba(120, 170, 200, 0.35);
  box-shadow: 0 6px 18px rgba(20, 60, 90, 0.16);
  backdrop-filter: blur(8px);
  pointer-events: none;
  z-index: 30;
  transition: background 0.6s, border-color 0.6s;
}
.day-hud.dusk {
  background: rgba(255, 226, 196, 0.82);
  border-color: rgba(255, 150, 80, 0.45);
}
.day-hud.night {
  background: rgba(26, 38, 68, 0.78);
  border-color: rgba(120, 160, 240, 0.4);
}
.day-hud.night .day-text b { color: #dce8ff; }
.day-icon { font-size: 22px; line-height: 1; filter: drop-shadow(0 2px 4px rgba(0,0,0,0.15)); }
.day-text { display: flex; flex-direction: column; line-height: 1.15; }
.day-text b { font-size: 14px; color: #16405c; letter-spacing: 0.5px; }
.day-text em {
  font-style: normal;
  font-size: 11px;
  color: #c85a1c;
  font-weight: 700;
}
.day-text em.clock-paused { color: #0f7c78; letter-spacing: 0.2px; }
.day-hud.night .day-text em.clock-paused { color: #9fe3df; }

/* ---------- 天黑警告 ---------- */
.night-warning {
  position: absolute;
  top: 84px;
  left: 50%;
  transform: translateX(-50%);
  padding: 12px 26px;
  border-radius: 16px;
  background: linear-gradient(180deg, rgba(255, 138, 76, 0.96), rgba(214, 74, 40, 0.96));
  color: #fff;
  text-align: center;
  box-shadow: 0 10px 30px rgba(180, 60, 20, 0.35);
  animation: nwPulse 1.15s ease-in-out infinite;
  z-index: 32;
  pointer-events: none;
}
.nw-title { font-size: 18px; font-weight: 800; letter-spacing: 1px; }
.nw-sub { font-size: 12px; opacity: 0.92; margin-top: 3px; }
@keyframes nwPulse {
  0%, 100% { transform: translateX(-50%) scale(1); }
  50% { transform: translateX(-50%) scale(1.035); }
}

/* ---------- 海啸警报（比黑夜提示严重：红黑 + 警报条纹 + 剧烈脉动） ---------- */
.tsunami-warning {
  position: absolute;
  top: 84px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: stretch;
  border-radius: 14px;
  overflow: hidden;
  box-shadow: 0 0 0 3px rgba(255, 60, 40, 0.55), 0 14px 44px rgba(120, 10, 0, 0.55);
  animation: twAlarm 0.72s ease-in-out infinite;
  z-index: 33;
  pointer-events: none;
}
.tw-stripes {
  width: 18px;
  background: repeating-linear-gradient(45deg, #ffd23e 0 10px, #191919 10px 20px);
}
.tw-stripes.flip { background: repeating-linear-gradient(-45deg, #ffd23e 0 10px, #191919 10px 20px); }
.tw-body {
  padding: 12px 30px;
  text-align: center;
  color: #fff;
  background: linear-gradient(180deg, rgba(122, 10, 6, 0.97), rgba(52, 4, 2, 0.97));
}
.tw-title {
  font-size: 21px;
  font-weight: 900;
  letter-spacing: 5px;
  color: #ffe08a;
  text-shadow: 0 0 14px rgba(255, 80, 40, 0.9);
}
.tw-count { margin-top: 4px; font-size: 15px; font-weight: 700; }
.tw-count b {
  display: inline-block;
  min-width: 44px;
  padding: 0 10px;
  margin: 0 4px;
  border-radius: 8px;
  background: #ff3b2f;
  font-size: 19px;
  font-family: 'Consolas', monospace;
  box-shadow: 0 0 12px rgba(255, 60, 40, 0.8);
}
.tw-sub { margin-top: 4px; font-size: 12px; opacity: 0.94; }
@keyframes twAlarm {
  0%, 100% { transform: translateX(-50%) scale(1); filter: brightness(1); }
  50% { transform: translateX(-50%) scale(1.05); filter: brightness(1.25); }
}

/* ---------- 溺水遮罩 ---------- */
.drown-overlay {
  position: absolute;
  inset: 0;
  z-index: 55;
  pointer-events: none;
  background: radial-gradient(120% 100% at 50% 45%, rgba(30, 110, 160, 0.30), rgba(6, 40, 70, 0.62));
  animation: drownSink 3.6s ease-in forwards;
}
@keyframes drownSink {
  0% { opacity: 0; backdrop-filter: blur(0px); }
  35% { opacity: 0.7; }
  100% { opacity: 0.95; backdrop-filter: blur(2.5px); }
}
.drown-bubble {
  position: absolute;
  bottom: -26px;
  border-radius: 50%;
  border: 1.5px solid rgba(230, 248, 255, 0.75);
  background: radial-gradient(circle at 32% 30%, rgba(255,255,255,0.5), rgba(180, 225, 250, 0.12));
  animation: bubbleUp linear infinite;
}
@keyframes bubbleUp {
  0% { transform: translateY(0) scale(0.7); opacity: 0; }
  12% { opacity: 0.85; }
  100% { transform: translateY(-88vh) scale(1.25); opacity: 0; }
}

/* ---------- 游戏结束（海啸死亡） ---------- */
.gameover-screen {
  background: radial-gradient(120% 90% at 50% 10%, rgba(20, 60, 90, 0.92), rgba(2, 8, 16, 0.98));
  z-index: 60;
  overflow: hidden;
}
/* 两层掠过的巨浪 */
.go-wave {
  position: absolute;
  left: -30%;
  width: 160%;
  height: 46%;
  border-radius: 46% 54% 0 0 / 100% 88% 0 0;
  opacity: 0.5;
  animation: goWave 3.6s ease-in-out infinite;
}
.go-wave.w1 {
  bottom: -6%;
  background: linear-gradient(180deg, rgba(90, 170, 210, 0.65), rgba(16, 60, 92, 0.9));
  animation-delay: 0s;
}
.go-wave.w2 {
  bottom: -14%;
  height: 40%;
  background: linear-gradient(180deg, rgba(140, 210, 235, 0.5), rgba(24, 78, 112, 0.85));
  animation-delay: 0.9s;
  opacity: 0.42;
}
@keyframes goWave {
  0%, 100% { transform: translateY(16px) rotate(-1.2deg); }
  50% { transform: translateY(-14px) rotate(1.2deg); }
}
.go-inner {
  position: relative;
  text-align: center;
  color: #eaf4ff;
  animation: goSlam 0.9s cubic-bezier(0.2, 1.4, 0.4, 1) both;
}
@keyframes goSlam {
  0% { transform: scale(2.4); opacity: 0; filter: blur(14px); }
  60% { transform: scale(0.96); opacity: 1; filter: blur(0); }
  100% { transform: scale(1); }
}
.go-icon { font-size: 74px; filter: drop-shadow(0 6px 24px rgba(80, 180, 255, 0.6)); }
.go-title {
  margin: 6px 0 4px;
  font-size: 64px;
  font-weight: 900;
  letter-spacing: 14px;
  text-indent: 14px;
  color: #ffe3e3;
  text-shadow: 0 0 30px rgba(255, 60, 40, 0.85), 0 4px 0 rgba(120, 10, 0, 0.6);
}
.go-sub { font-size: 16px; opacity: 0.85; letter-spacing: 2px; }
.go-btns {
  margin-top: 30px;
  display: flex;
  gap: 18px;
  justify-content: center;
  opacity: 0;
  transform: translateY(16px);
  transition: opacity 0.6s ease, transform 0.6s ease;
  pointer-events: none;
}
.go-btns.show { opacity: 1; transform: translateY(0); pointer-events: auto; }
.btn-restart, .btn-gohome {
  padding: 13px 34px;
  border: none;
  border-radius: 999px;
  font-size: 17px;
  font-weight: 800;
  letter-spacing: 2px;
  cursor: pointer;
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}
.btn-restart {
  background: linear-gradient(180deg, #ff8a5c, #e5484d);
  color: #fff;
  box-shadow: 0 8px 26px rgba(229, 72, 77, 0.45);
}
.btn-gohome {
  background: linear-gradient(180deg, #3b82c4, #235a8c);
  color: #fff;
  box-shadow: 0 8px 26px rgba(35, 90, 140, 0.45);
}
.btn-restart:hover, .btn-gohome:hover { transform: translateY(-2px) scale(1.04); }

/* ---------- 归零惩罚 ---------- */
.night-penalty {
  position: absolute;
  top: 44%;
  left: 50%;
  transform: translate(-50%, -50%);
  padding: 22px 40px;
  border-radius: 20px;
  background: linear-gradient(180deg, rgba(28, 22, 44, 0.94), rgba(12, 10, 24, 0.94));
  border: 1px solid rgba(255, 120, 120, 0.35);
  color: #fff;
  text-align: center;
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.45);
  z-index: 33;
  pointer-events: none;
}
.np-title { font-size: 20px; font-weight: 800; letter-spacing: 1px; }
.np-sub { margin-top: 6px; font-size: 13px; color: #ffb4b4; }

/* ---------- 提示条 ---------- */
.toast {
  position: absolute;
  bottom: 14%;
  left: 50%;
  transform: translateX(-50%);
  padding: 8px 22px;
  border-radius: 22px;
  background: rgba(10, 40, 70, 0.88);
  border: 1px solid rgba(140, 205, 255, 0.4);
  color: #dff0ff;
  font-size: 14px;
  z-index: 30;
}
.toast.shopping {
  z-index: 42;
  bottom: 1.2%;
  width: max-content;
  max-width: 90%;
  text-align: center;
  background: #07344a;
  pointer-events: none;
}
.toast.success {
  border-color: rgba(120, 235, 160, 0.55);
  color: #d2ffd9;
}
.toast.error {
  border-color: rgba(255, 130, 130, 0.55);
  color: #ffd6d6;
}
.toast.danger {
  background: rgba(140, 20, 24, 0.92);
  border-color: rgba(255, 90, 90, 0.8);
  color: #fff;
  font-size: 16px;
  font-weight: 700;
  box-shadow: 0 0 26px rgba(255, 60, 60, 0.55);
}

/* ---------- 获得渔具演出 ---------- */
.tool-get {
  position: fixed;
  inset: 0;
  z-index: 88;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  background: radial-gradient(circle at 50% 46%, rgba(6, 40, 80, 0.45), rgba(2, 12, 28, 0.78));
  backdrop-filter: blur(2px);
}
.tg-card {
  position: relative;
  z-index: 2;
  min-width: 340px;
  padding: 26px 44px 24px;
  text-align: center;
  border-radius: 26px;
  background: linear-gradient(180deg, rgba(18, 62, 106, 0.96), rgba(8, 30, 58, 0.98));
  border: 2px solid rgba(120, 216, 255, 0.5);
  box-shadow:
    0 0 0 1px rgba(255, 255, 255, 0.06) inset,
    0 24px 70px rgba(0, 20, 50, 0.75),
    0 0 70px rgba(70, 180, 255, 0.35);
  animation: tgCardIn 0.62s cubic-bezier(0.2, 1.35, 0.4, 1) both;
}
@keyframes tgCardIn {
  0% { opacity: 0; transform: scale(0.66) translateY(26px); }
  70% { opacity: 1; transform: scale(1.04) translateY(0); }
  100% { opacity: 1; transform: scale(1) translateY(0); }
}
.tg-label {
  font-size: 13px;
  letter-spacing: 8px;
  color: #7fd8ff;
  text-transform: uppercase;
  margin-bottom: 10px;
  text-shadow: 0 0 14px rgba(90, 200, 255, 0.8);
}
.tg-icon {
  font-size: 66px;
  line-height: 1;
  margin-bottom: 6px;
  filter: drop-shadow(0 8px 18px rgba(0, 30, 70, 0.8));
  animation: tgIconPop 0.9s ease-out both;
}
@keyframes tgIconPop {
  0% { transform: scale(0.2) rotate(-24deg); opacity: 0; }
  60% { transform: scale(1.22) rotate(6deg); }
  100% { transform: scale(1) rotate(0deg); opacity: 1; }
}
.tg-name {
  font-size: 34px;
  font-weight: 900;
  letter-spacing: 4px;
  background: linear-gradient(180deg, #ffffff 12%, #ffe9a8 52%, #ffb85c 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  filter: drop-shadow(0 3px 0 rgba(6, 34, 64, 0.85)) drop-shadow(0 8px 20px rgba(0, 20, 50, 0.6));
}
.tg-detail {
  margin-top: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  font-size: 13px;
  color: #b6d9f4;
}
.tg-tag {
  padding: 2px 10px;
  border-radius: 20px;
  background: rgba(90, 190, 255, 0.16);
  border: 1px solid rgba(120, 210, 255, 0.45);
  color: #8fdcff;
  font-weight: 700;
}
.tg-up {
  color: #7df0a8;
  font-weight: 800;
}
.tg-next {
  margin-top: 16px;
  font-size: 12px;
  letter-spacing: 2px;
  color: #6f9ec4;
  animation: tgNextPulse 1.6s ease-in-out infinite;
}
@keyframes tgNextPulse {
  0%, 100% { opacity: 0.5; }
  50% { opacity: 1; }
}
/* 背后的放射光 */
.tg-rays {
  position: absolute;
  width: 720px;
  height: 720px;
  background: repeating-conic-gradient(
    from 0deg,
    rgba(120, 210, 255, 0.16) 0deg 9deg,
    transparent 9deg 22deg
  );
  mask-image: radial-gradient(circle, #000 18%, transparent 68%);
  -webkit-mask-image: radial-gradient(circle, #000 18%, transparent 68%);
  animation: tgRays 9s linear infinite;
}
@keyframes tgRays {
  to { transform: rotate(360deg); }
}
/* 掠过的高光 */
.tg-shine {
  position: absolute;
  inset: 0;
  background: linear-gradient(105deg, transparent 42%, rgba(255, 255, 255, 0.22) 50%, transparent 58%);
  background-size: 260% 100%;
  animation: tgShine 1.1s ease-out 0.28s both;
  pointer-events: none;
}
@keyframes tgShine {
  0% { background-position: 160% 0; }
  100% { background-position: -60% 0; }
}
.toolget-enter-active,
.toolget-leave-active {
  transition: opacity 0.3s ease;
}
.toolget-enter-from,
.toolget-leave-to {
  opacity: 0;
}

.shake {
  animation: shakeAnim 0.55s ease;
}
@keyframes shakeAnim {
  0%, 100% { transform: translate(0, 0); }
  12% { transform: translate(-12px, 4px); }
  28% { transform: translate(10px, -6px); }
  44% { transform: translate(-8px, 4px); }
  60% { transform: translate(7px, -3px); }
  78% { transform: translate(-4px, 2px); }
}

/* ---------- 商店 ---------- */
.shop-screen {
  background: rgba(6, 24, 48, 0.5);
}
.shop-card {
  width: 780px;
  max-width: 94vw;
  padding: 24px 28px;
}
.shop-head {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-bottom: 16px;
}
.shop-head h2 {
  margin: 0;
  font-size: 22px;
  letter-spacing: 3px;
  color: #fff;
}
.shop-gold {
  margin-left: auto;
  font-size: 15px;
  color: #ffe08a;
  font-weight: 700;
}
.btn-close {
  border: none;
  background: rgba(255, 255, 255, 0.1);
  color: #cfe8fa;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  cursor: pointer;
  font-size: 14px;
  transition: background 0.15s;
}
.btn-close:hover {
  background: rgba(255, 255, 255, 0.24);
}
.roadmap {
  display: flex;
  align-items: stretch;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 16px;
}
.road-node {
  flex: 1;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(140, 205, 255, 0.18);
  border-radius: 12px;
  padding: 10px 6px;
  text-align: center;
  opacity: 0.55;
  transition: all 0.2s;
}
.road-node.done {
  opacity: 0.85;
  border-color: rgba(120, 235, 160, 0.4);
}
.road-node.cur {
  opacity: 1;
  border-color: rgba(255, 210, 110, 0.75);
  background: rgba(90, 60, 8, 0.5);
  box-shadow: 0 0 18px rgba(255, 200, 90, 0.25);
  transform: translateY(-2px);
}
.road-icon {
  font-size: 24px;
  line-height: 1;
  margin-bottom: 4px;
}
.road-name {
  font-size: 12px;
  font-weight: 700;
  color: #eaf6ff;
}
.road-detail {
  font-size: 10px;
  color: #9cc4e2;
  margin-top: 2px;
}
.shop-current {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
.cur-card,
.next-card {
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(140, 205, 255, 0.22);
  border-radius: 14px;
  padding: 14px 16px;
  text-align: center;
}
.next-card {
  border-color: rgba(255, 210, 110, 0.4);
  background: rgba(90, 60, 8, 0.28);
}
.cur-title {
  font-size: 11px;
  color: #9cc4e2;
  margin-bottom: 4px;
  letter-spacing: 2px;
}
.cur-name {
  font-size: 20px;
  font-weight: 800;
  color: #fff;
  margin-bottom: 6px;
}
.next-name {
  color: #ffe08a;
}
.cur-desc {
  font-size: 12px;
  color: #b8d8f2;
  line-height: 1.7;
  min-height: 36px;
}
.btn-buy {
  width: 100%;
  margin-top: 10px;
  padding: 9px 0;
  font-size: 14px;
  color: #06283f;
  background: linear-gradient(180deg, #ffd98a, #f5a83b);
  border: none;
  border-radius: 18px;
  cursor: pointer;
  font-weight: 800;
  transition: opacity 0.15s, transform 0.15s;
}
.btn-buy:hover:not(:disabled) {
  transform: translateY(-1px);
}
.btn-buy:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.max-card .cur-desc {
  color: #7fe0a0;
}
.shop-tip {
  margin: 16px 0 0;
  font-size: 12px;
  color: #9cc4e2;
  line-height: 1.7;
}

/* ---------- 开始界面（画面由 StartScene.vue 负责） ---------- */
.start-screen {
  z-index: 25;
  background: #062c4d;
  overflow: hidden;
  padding: 0;
}

/* ---------- 暂停 ---------- */
.gameplay[inert] :deep(*) { animation-play-state: paused !important; }
.gameplay[hidden] { display: none; }
.hud-right { margin-top: 66px; max-width: min(360px, 48vw); }
.op-hint strong { display: block; color: #ffe0a0; font-size: 14px; line-height: 1.7; }
.op-hint span { line-height: 1.6; }
.pause-screen { z-index: 120; background: rgba(2, 15, 34, .64); }
.pause-screen .card {
  box-sizing: border-box;
  width: min(410px, 94vw);
  max-height: 92vh;
  overflow: auto;
  padding: clamp(16px, 4vw, 32px);
}
.pause-screen p { font-size: 14px; line-height: 1.85; color: #c1dff2; margin: 18px 0; }
.model-credits { text-align: left; font-size: 13px; line-height: 1.7; margin-bottom: 12px; color: #d7ebf2; }
.model-credits summary { cursor: pointer; }
.model-credits a { color: #8ee8da; }
.pause-screen .btn-primary { width: 100%; }
.pause-screen .reset-action { color: #ffc4ac; }
.quality-picker { display: flex; gap: 6px; align-items: center; font-size: 14px; }
.quality-picker span { margin-right: 8px; }
.sound-setting, .shake-setting { display: flex; align-items: center; gap: 10px; margin-top: 15px; font-size: 14px; accent-color: #9eeae5; }
.sound-setting input { flex: 1; min-width: 60px; }
.shake-setting input { margin: 0; width: 17px; height: 17px; }
.quality-picker button {
  flex: 1; padding: 9px 4px; border-radius: 10px; cursor: pointer;
  border: 1px solid #5584aa; background: #12385b; color: #deefff;
}
.quality-picker button[aria-pressed=true] { background: #9eeae5; border-color: #9eeae5; color: #083a48; font-weight: 700; }
.pause-screen button:focus-visible { outline: 3px solid #ffd087; outline-offset: 2px; }
@media (max-width: 720px) {
  .op-hint span { display: none; }
  .hud-right { max-width: 40vw; }
  .op-hint strong { font-size: 12px; }
}
.pause-screen h2 {
  margin: 0 0 20px;
  font-size: 24px;
  letter-spacing: 4px;
}

/* ---------- 靠近岛上商店提示 ---------- */
.shop-near-tip {
  position: absolute;
  bottom: 20%;
  left: 50%;
  transform: translateX(-50%);
  padding: 12px 30px;
  background: rgba(10, 50, 90, 0.92);
  border: 2px solid rgba(255, 212, 90, 0.85);
  border-radius: 34px;
  color: #fff7d6;
  font-size: 16px;
  letter-spacing: 2px;
  z-index: 18;
  box-shadow: 0 8px 34px rgba(0, 40, 90, 0.6);
  pointer-events: none;
}
.shop-near-tip.indoors { bottom: 4%; padding: 8px 20px; font-size: 14px; }
.shop-near-tip b {
  color: #ffd43b;
  font-size: 19px;
}
.use-near-tip {
  position: absolute;
  bottom: 11%;
  left: 50%;
  transform: translateX(-50%);
  padding: 9px 24px;
  background: rgba(30, 66, 44, 0.92);
  border: 2px solid rgba(255, 226, 130, 0.9);
  border-radius: 30px;
  color: #fff8dc;
  font-size: 15px;
  letter-spacing: 2px;
  z-index: 18;
  box-shadow: 0 8px 28px rgba(0, 40, 30, 0.55);
  pointer-events: none;
}
.use-near-tip b {
  color: #ffd43b;
  font-size: 18px;
}

/* ---------- 过渡 ---------- */
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.25s;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
.pop-enter-active {
  transition: all 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.pop-leave-active {
  transition: opacity 0.2s;
}
.pop-enter-from {
  opacity: 0;
  transform: translateX(-50%) scale(0.7);
}
.pop-leave-to {
  opacity: 0;
}

/* ==================== 时光胶囊：左侧按钮 ==================== */
.dock-col {
  display: flex;
  flex-direction: column;
  gap: 10px;
  pointer-events: none;
}
.puzzle-dock {
  position: relative;
}
.puzzle-dock .icon {
  filter: drop-shadow(0 0 6px rgba(120, 220, 255, 0.55));
}
.puzzle-badge {
  position: absolute;
  top: -7px;
  right: -7px;
  min-width: 30px;
  padding: 2px 6px;
  border-radius: 11px;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.5px;
  color: #072033;
  background: linear-gradient(180deg, #b9ecff, #46b6f5);
  box-shadow: 0 2px 10px rgba(60, 180, 255, 0.6);
}
.puzzle-dock.full .puzzle-badge {
  color: #3a2200;
  background: linear-gradient(180deg, #ffe9a8, #f0b429);
  box-shadow: 0 2px 14px rgba(255, 190, 60, 0.75);
}
.puzzle-dock.ready {
  border-color: rgba(255, 214, 120, 0.85);
  box-shadow: 0 6px 26px rgba(255, 180, 60, 0.35);
  animation: dockPulse 2.4s ease-in-out infinite;
}
@keyframes dockPulse {
  0%, 100% { box-shadow: 0 6px 22px rgba(255, 180, 60, 0.28); }
  50%      { box-shadow: 0 6px 30px rgba(255, 190, 80, 0.6); }
}

/* ==================== 时光胶囊：拼图弹窗 ==================== */
.puzzle-overlay {
  z-index: 32;
  background: radial-gradient(circle at 50% 42%, rgba(12, 52, 84, 0.55), rgba(2, 10, 20, 0.82));
  backdrop-filter: blur(7px);
}
.puzzle-card {
  position: relative;
  width: 380px;
  max-height: 94vh;
  overflow-y: auto;
  scrollbar-width: none;
  padding: 20px 24px 18px;
  border-radius: 26px;
  text-align: center;
  color: #eaf7ff;
  background: linear-gradient(165deg, rgba(15, 44, 70, 0.97), rgba(4, 15, 28, 0.985));
  border: 1px solid rgba(120, 218, 255, 0.3);
  box-shadow: 0 34px 90px rgba(0, 8, 24, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.14);
  animation: cardIn 0.42s cubic-bezier(0.22, 1.2, 0.36, 1) both;
}
.puzzle-card::after {
  content: '';
  position: absolute;
  inset: -1px;
  border-radius: 26px;
  pointer-events: none;
  background: radial-gradient(circle at 50% 0%, rgba(120, 220, 255, 0.30), transparent 58%);
}
.puzzle-card.complete {
  border-color: rgba(255, 214, 130, 0.6);
  box-shadow: 0 34px 90px rgba(0, 8, 24, 0.75), 0 0 70px rgba(255, 190, 80, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.18);
}
.puzzle-head h2 {
  margin: 0 0 6px;
  font-size: 25px;
  letter-spacing: 5px;
  background: linear-gradient(180deg, #ffffff, #8fd8ff);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  text-shadow: 0 0 28px rgba(110, 200, 255, 0.35);
}
.puzzle-card::-webkit-scrollbar { display: none; }
.puzzle-card.complete .puzzle-head h2 {
  background: linear-gradient(180deg, #fff6d8, #ffc861);
  -webkit-background-clip: text;
  background-clip: text;
}
.puzzle-sub {
  margin: 0 0 6px;
  font-size: 12.5px;
  letter-spacing: 1px;
  color: #9dc8e4;
}
.puzzle-list {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  margin: 6px 0 14px;
}
.pl-item {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 10px;
  border-radius: 12px;
  font-size: 12.5px;
  color: #7fa4bd;
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid rgba(140, 200, 235, 0.14);
  transition: all 0.3s;
}
.pl-item.on {
  color: #e9f8ff;
  background: linear-gradient(180deg, rgba(60, 170, 235, 0.22), rgba(20, 90, 140, 0.18));
  border-color: rgba(120, 220, 255, 0.5);
  box-shadow: 0 0 16px rgba(70, 190, 255, 0.18) inset;
}
.pl-ico { font-size: 15px; }
.pl-name { flex: 1; text-align: left; }
.pl-state { font-size: 11px; opacity: 0.85; }
.pl-item.on .pl-state { color: #7ff0c0; }
.puzzle-close { width: 100%; letter-spacing: 4px; }

/* ==================== 时光胶囊：获得动画 ==================== */
.capsule-cinema {
  z-index: 40;
  flex-direction: column;
  background: radial-gradient(circle at 50% 38%, rgba(40, 96, 140, 0.55), rgba(2, 8, 18, 0.94) 62%);
  overflow: hidden;
}
.cine-rays {
  position: absolute;
  width: 1200px;
  height: 1200px;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -58%);
  background: conic-gradient(
    from 0deg,
    rgba(140, 220, 255, 0.16) 0deg 8deg, transparent 8deg 26deg,
    rgba(140, 220, 255, 0.10) 26deg 32deg, transparent 32deg 60deg
  );
  filter: blur(6px);
  animation: spinSlow 34s linear infinite;
  pointer-events: none;
}
@keyframes spinSlow { to { transform: translate(-50%, -58%) rotate(360deg); } }
.cine-rings {
  position: absolute;
  top: 38%;
  left: 50%;
  transform: translate(-50%, -50%);
  pointer-events: none;
}
.cine-ring {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 220px;
  height: 220px;
  margin: -110px 0 0 -110px;
  border-radius: 50%;
  border: 1.5px solid rgba(150, 225, 255, 0.55);
  animation: ringOut 3s ease-out infinite;
}
@keyframes ringOut {
  0%   { transform: scale(0.5); opacity: 0; }
  25%  { opacity: 0.7; }
  100% { transform: scale(2.5); opacity: 0; }
}
.cine-stage {
  position: relative;
  animation: capsuleFloat 3.6s ease-in-out infinite, capsuleRise 0.9s cubic-bezier(0.22, 1.1, 0.36, 1) both;
  filter: drop-shadow(0 0 40px rgba(120, 220, 255, 0.55));
}
@keyframes capsuleFloat {
  0%, 100% { transform: translateY(0); }
  50%      { transform: translateY(-10px); }
}
@keyframes capsuleRise {
  from { opacity: 0; transform: translateY(40px) scale(0.85); }
  to   { opacity: 1; transform: translateY(0) scale(1); }
}
.cine-text { position: relative; text-align: center; margin-top: 10px; }
.cine-title {
  margin: 0 0 10px;
  font-size: 32px;
  letter-spacing: 6px;
  background: linear-gradient(180deg, #fffdf2, #ffd479 65%, #ffb43a);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  text-shadow: 0 0 40px rgba(255, 200, 100, 0.45);
  animation: textUp 0.7s cubic-bezier(0.22, 1.1, 0.36, 1) both;
}
.cine-line {
  margin: 0 0 16px;
  font-size: 15.5px;
  letter-spacing: 3px;
  color: #d8f1ff;
  animation: textUp 0.7s cubic-bezier(0.22, 1.1, 0.36, 1) both;
}
.cine-skill {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 9px 20px 9px 14px;
  border-radius: 30px;
  background: linear-gradient(180deg, rgba(80, 200, 255, 0.22), rgba(30, 110, 190, 0.24));
  border: 1px solid rgba(150, 230, 255, 0.55);
  box-shadow: 0 0 30px rgba(80, 200, 255, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.2);
  animation: textUp 0.7s cubic-bezier(0.22, 1.1, 0.36, 1) both;
}
.skill-ico { font-size: 22px; }
.skill-name { font-size: 17px; font-weight: 800; letter-spacing: 3px; color: #eaf9ff; }
.skill-tag {
  font-size: 11px;
  letter-spacing: 1px;
  padding: 2px 8px;
  border-radius: 9px;
  color: #05303f;
  background: linear-gradient(180deg, #a9f7dd, #43d6a8);
}
@keyframes textUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}
.cine-btn {
  position: relative;
  margin-top: 26px;
  animation: textUp 0.7s cubic-bezier(0.22, 1.1, 0.36, 1) both;
}
.cine-hint {
  position: relative;
  margin: 10px 0 0;
  font-size: 12.5px;
  letter-spacing: 2px;
  color: #a9dcff;
  opacity: 0.9;
  animation: textUp 0.6s cubic-bezier(0.22, 1.1, 0.36, 1) both;
}

/* ==================== 神秘海域：锁区提示 ==================== */
.mystic-locked {
  position: absolute;
  left: 50%;
  top: 18%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 22px 12px 14px;
  border-radius: 16px;
  z-index: 14;
  background: linear-gradient(180deg, rgba(72, 16, 18, 0.92), rgba(40, 8, 12, 0.94));
  border: 1px solid rgba(255, 110, 100, 0.6);
  box-shadow: 0 12px 40px rgba(120, 10, 20, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.12);
  backdrop-filter: blur(4px);
}
.ml-badge {
  width: 30px;
  height: 30px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 50%;
  font-weight: 900;
  font-size: 19px;
  color: #fff;
  background: linear-gradient(180deg, #ff7a6b, #d81e2c);
  box-shadow: 0 0 18px rgba(255, 80, 70, 0.75);
  animation: mlPulse 1.2s ease-in-out infinite;
}
@keyframes mlPulse {
  0%, 100% { transform: scale(1); }
  50%      { transform: scale(1.12); }
}
.ml-text { display: flex; flex-direction: column; line-height: 1.35; }
.ml-text b { font-size: 14px; letter-spacing: 2px; color: #ffdcd8; }
.ml-text span { font-size: 12px; color: #ffa9a1; letter-spacing: 1px; }

/* ==================== 神秘海域：开启确认 ==================== */
.mystic-overlay {
  z-index: 34;
  background: radial-gradient(circle at 50% 45%, rgba(10, 46, 92, 0.34), rgba(2, 12, 30, 0.66));
  backdrop-filter: blur(4px);
}
.mystic-card {
  position: relative;
  width: 372px;
  padding: 26px 28px 24px;
  border-radius: 24px;
  text-align: center;
  color: #eaf7ff;
  background: linear-gradient(165deg, rgba(12, 40, 74, 0.97), rgba(3, 12, 26, 0.985));
  border: 1px solid rgba(120, 200, 255, 0.34);
  box-shadow: 0 30px 80px rgba(0, 8, 26, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.14);
  animation: cardIn 0.4s cubic-bezier(0.22, 1.2, 0.36, 1) both;
  overflow: hidden;
}
.mc-glow {
  position: absolute;
  top: -60%;
  left: 50%;
  width: 320px;
  height: 320px;
  transform: translateX(-50%);
  background: radial-gradient(circle, rgba(90, 190, 255, 0.35), transparent 65%);
  pointer-events: none;
  animation: mcGlow 4s ease-in-out infinite;
}
@keyframes mcGlow {
  0%, 100% { opacity: 0.55; }
  50%      { opacity: 1; }
}
.mc-head { position: relative; display: flex; align-items: center; justify-content: center; gap: 12px; }
.mc-ico { font-size: 30px; filter: drop-shadow(0 0 12px rgba(90, 200, 255, 0.8)); animation: spinSlowIcon 9s linear infinite; }
@keyframes spinSlowIcon { to { transform: rotate(360deg); } }
.mc-head h2 {
  margin: 0;
  font-size: 23px;
  letter-spacing: 6px;
  background: linear-gradient(180deg, #ffffff, #86d3ff);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.mc-text {
  position: relative;
  margin: 16px 0 22px;
  font-size: 14px;
  line-height: 1.95;
  letter-spacing: 1.5px;
  color: #bcdcf2;
}
.mc-actions { position: relative; display: flex; gap: 14px; }
.btn-yes, .btn-no {
  flex: 1;
  padding: 12px 0;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 6px;
  border-radius: 14px;
  cursor: pointer;
  transition: transform 0.15s, box-shadow 0.15s, filter 0.15s;
}
.btn-yes {
  color: #042736;
  background: linear-gradient(180deg, #b6ecff, #3fb0f0);
  border: 1px solid rgba(255, 255, 255, 0.5);
  box-shadow: 0 8px 26px rgba(50, 160, 240, 0.5);
}
.btn-no {
  color: #c8e4f5;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(160, 210, 240, 0.35);
}
.btn-yes:hover, .btn-no:hover { transform: translateY(-2px); filter: brightness(1.08); }

/* ==================== 驶入漩涡：过场氛围（3D 动画在引擎里） ==================== */
.entering-fx {
  z-index: 44;
  background: transparent;
  pointer-events: none;
}
/* 边角漫上来的雾光（真正的隧道与浓雾在 3D 里，这里只补一层氛围） */
.ef-veil {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(circle at 50% 48%, rgba(234, 245, 255, 0) 34%, rgba(206, 227, 246, 0.55) 82%, rgba(186, 212, 238, 0.8) 100%);
  opacity: 0;
  animation: veilIn 14.6s ease-in both;
}
@keyframes veilIn {
  0%   { opacity: 0; }
  25%  { opacity: 0.68; }
  75%  { opacity: 0.45; }
  100% { opacity: 0.8; }
}
/* 卷进去的最后一刻：白闪，接人鱼王国 */
.ef-flash {
  position: absolute;
  inset: 0;
  background: radial-gradient(circle at 50% 46%, #fff 8%, rgba(198, 240, 255, 0.92) 42%, rgba(160, 220, 255, 0.5) 72%, rgba(140, 200, 255, 0.2) 100%);
  opacity: 0;
  animation: flashIn 14.6s ease-in both;
}
@keyframes flashIn {
  0%, 86% { opacity: 0; }
  94%     { opacity: 0.74; }
  100%    { opacity: 1; }
}
.ef-text {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 15%;
  margin: 0;
  text-align: center;
  font-size: 17px;
  letter-spacing: 10px;
  color: #f4fbff;
  text-shadow: 0 0 26px rgba(150, 220, 255, 0.95), 0 0 60px rgba(120, 190, 255, 0.6);
  animation: textUp 14.6s ease both;
}
@keyframes textUp {
  0%, 50% { opacity: 0; transform: translateY(14px); }
  66%     { opacity: 1; transform: translateY(0); }
  92%     { opacity: 1; }
  100%    { opacity: 0; }
}

/* ==================== 人鱼王国 ==================== */
.mermaid-realm {
  z-index: 46;
  flex-direction: column;
  overflow: hidden;
  background: radial-gradient(ellipse at 50% 8%, #1d6f9e 0%, #0a3a63 34%, #041b33 62%, #010a16 100%);
}
.mr-rays {
  position: absolute;
  inset: -10% -20% auto -20%;
  height: 90%;
  background: linear-gradient(180deg, rgba(150, 230, 255, 0.20), transparent 78%);
  clip-path: polygon(42% 0, 58% 0, 78% 100%, 22% 100%);
  filter: blur(14px);
  animation: raysDrift 9s ease-in-out infinite alternate;
}
@keyframes raysDrift {
  from { transform: translateX(-24px) scaleY(1); opacity: 0.55; }
  to   { transform: translateX(24px) scaleY(1.08); opacity: 0.85; }
}
.mr-bubbles { position: absolute; inset: 0; pointer-events: none; }
.mr-bubble {
  position: absolute;
  bottom: -30px;
  border-radius: 50%;
  background: radial-gradient(circle at 32% 30%, rgba(255, 255, 255, 0.85), rgba(150, 220, 255, 0.18) 60%, transparent 72%);
  border: 1px solid rgba(200, 240, 255, 0.35);
  animation: bubbleUp linear infinite;
}
@keyframes bubbleUp {
  0%   { transform: translate3d(0, 0, 0) scale(0.7); opacity: 0; }
  12%  { opacity: 0.85; }
  100% { transform: translate3d(var(--drift), -105vh, 0) scale(1.15); opacity: 0; }
}
.mr-inner { position: relative; text-align: center; color: #dff4ff; }
.mr-crest {
  font-size: 64px;
  filter: drop-shadow(0 0 34px rgba(120, 220, 255, 0.85));
  animation: crestFloat 4s ease-in-out infinite;
}
@keyframes crestFloat {
  0%, 100% { transform: translateY(0) rotate(-3deg); }
  50%      { transform: translateY(-12px) rotate(3deg); }
}
.mr-title {
  margin: 6px 0 4px;
  font-size: 46px;
  letter-spacing: 16px;
  text-indent: 16px;
  background: linear-gradient(180deg, #ffffff, #a9e6ff 55%, #58c0f5);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  text-shadow: 0 0 60px rgba(120, 215, 255, 0.55);
}
.mr-sub {
  font-size: 13px;
  letter-spacing: 9px;
  color: #7fc4e8;
  margin-bottom: 26px;
}
.mr-note {
  margin: 0 0 30px;
  font-size: 14px;
  line-height: 2;
  letter-spacing: 2px;
  color: #b3dcf2;
}

/* ==================== 联机：徽标 / 暂停信息 / 竞争结算 ==================== */
.net-pill {
  position: absolute;
  top: 14px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 36;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  gap: 4px 10px;
  max-width: min(760px, 54vw);
  padding: 6px 14px;
  border-radius: 16px;
  background: rgba(6, 30, 58, 0.74);
  border: 1px solid rgba(140, 205, 255, 0.35);
  box-shadow: 0 6px 20px rgba(0, 16, 38, 0.35);
  backdrop-filter: blur(6px);
  color: #d7ecfb;
  font-size: 12px;
  line-height: 1.5;
  pointer-events: none;
  text-align: center;
}
.net-pill b { color: #fff; font-weight: 800; }
.net-pill.coop { border-color: rgba(120, 230, 190, 0.6); }
.net-pill.race { border-color: rgba(255, 205, 110, 0.62); }
.np-tag { padding: 2px 9px; border-radius: 10px; font-weight: 800; letter-spacing: 0.5px; white-space: nowrap; }
.net-pill.coop .np-tag { background: rgba(80, 210, 160, 0.22); color: #a4ffe0; }
.net-pill.race .np-tag { background: rgba(255, 190, 70, 0.22); color: #ffe2a0; }
.np-room b { font-family: 'Consolas', 'SF Mono', monospace; letter-spacing: 0.14em; color: #ffe08a; }
.np-me b, .np-foe b { color: #bfe9ff; }
.np-extra { color: #a9cde6; padding-left: 9px; border-left: 1px solid rgba(140, 205, 255, 0.28); white-space: nowrap; }

.pause-net {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0 0 14px;
  padding: 10px 12px;
  border-radius: 12px;
  background: rgba(80, 190, 255, 0.1);
  border: 1px solid rgba(140, 205, 255, 0.32);
  font-size: 12.5px;
  color: #cfe8fa;
  line-height: 1.55;
  text-align: left;
}
.pause-net b { color: #ffe2a0; font-size: 13.5px; }
.pause-net em { font-style: normal; color: #92b8d5; font-size: 11.5px; }

.race-overlay { z-index: 130; background: rgba(2, 14, 32, 0.68); }
.race-card {
  position: relative;
  width: min(430px, 92vw);
  box-sizing: border-box;
  padding: 28px 28px 22px;
  text-align: center;
  border-radius: 22px;
  color: #eaf6ff;
  background:
    radial-gradient(120% 80% at 50% 0%, rgba(255, 190, 70, 0.22), transparent 60%),
    linear-gradient(165deg, rgba(14, 50, 88, 0.97), rgba(5, 22, 44, 0.98));
  border: 1px solid rgba(255, 205, 110, 0.5);
  box-shadow: 0 26px 80px rgba(0, 10, 26, 0.7);
  overflow: hidden;
}
.race-card:not(.win) {
  border-color: rgba(140, 205, 255, 0.38);
  background: linear-gradient(165deg, rgba(12, 44, 80, 0.97), rgba(5, 22, 44, 0.98));
}
.race-ico { position: relative; font-size: 54px; line-height: 1; filter: drop-shadow(0 6px 18px rgba(255, 190, 60, 0.45)); }
.race-card h2 { position: relative; margin: 12px 0 8px; font-size: 26px; letter-spacing: 3px; color: #fff; }
.race-card.win h2 { color: #ffe08a; text-shadow: 0 0 24px rgba(255, 200, 90, 0.5); }
.race-card p { position: relative; margin: 0 0 18px; font-size: 14px; line-height: 1.8; color: #c9e2f5; }
.race-card p strong { color: #ffe2a0; }
.race-actions { position: relative; display: flex; flex-direction: column; gap: 10px; }
.race-actions .btn-primary, .race-actions .btn-secondary { width: 100%; margin: 0; box-sizing: border-box; }
.race-rays {
  position: absolute;
  left: 50%;
  top: -60px;
  width: 320px;
  height: 320px;
  transform: translateX(-50%);
  background: repeating-conic-gradient(from 0deg, rgba(255, 210, 110, 0.16) 0deg 8deg, transparent 8deg 24deg);
  border-radius: 50%;
  -webkit-mask-image: radial-gradient(circle, #000 0%, transparent 68%);
  mask-image: radial-gradient(circle, #000 0%, transparent 68%);
  animation: raceSpin 26s linear infinite;
  pointer-events: none;
}
@keyframes raceSpin { to { transform: translateX(-50%) rotate(360deg); } }

@media (max-width: 900px) {
  .net-pill { max-width: 84vw; top: auto; bottom: 10px; font-size: 11px; }
  .np-extra { display: none; }
}

@keyframes cardIn {
  from { opacity: 0; transform: translateY(18px) scale(0.96); }
  to   { opacity: 1; transform: translateY(0) scale(1); }
}
</style>

/* ==================== 人鱼王国：隐藏海面 HUD ==================== */
.game-root.in-cine .hud,
.game-root.in-cine .tool-dock,
.game-root.in-cine .day-hud {
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.5s;
}
.game-root.in-realm .hud,
.game-root.in-realm .tool-dock,
.game-root.in-realm .day-hud {
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.3s ease;
}
