/**
 * ============================================================
 *  风暴音效（WebAudio 合成，无需外部资源）
 *   - thunder(dist)：雷声 —— 远近不同，近处炸裂、远处滚雷
 *   - setRainLevel(v)：暴雨环境声（循环噪声，音量随风暴强度）
 * ============================================================
 */
let ctx = null
let masterGain = null
let volume = 1
let paused = false

function applyVolume() {
  if (masterGain) masterGain.gain.setTargetAtTime(paused ? 0 : volume, ctx.currentTime, 0.02)
}
export function setGameVolume(level) {
  volume = Math.max(0, Math.min(1, level))
  applyVolume()
}
export function pauseAudio(value) {
  paused = value
  applyVolume()
}
let rainNode = null
let rainGain = null
let rainLevel = 0

function ac() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return null
    ctx = new AC()
    masterGain = ctx.createGain()
    masterGain.gain.value = paused ? 0 : volume
    masterGain.connect(ctx.destination)
  }
  if (ctx.state === 'suspended') ctx.resume()
  return ctx
}

/** 在用户点击「进入游戏」后调用一次，解锁音频 */
export function unlockAudio() {
  ac()
}

/** 暴雨环境声：循环白噪声 → 带通滤波 → 音量随 stormK */
export function setRainLevel(v) {
  const c = ac()
  if (!c) return
  if (!rainNode) {
    const len = c.sampleRate * 2
    const buf = c.createBuffer(1, len, c.sampleRate)
    const d = buf.getChannelData(0)
    let last = 0
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1
      last = last * 0.86 + w * 0.14          // 稍微偏棕，听感更像雨幕
      d[i] = last * 2.4
    }
    rainNode = c.createBufferSource()
    rainNode.buffer = buf
    rainNode.loop = true
    const bp = c.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 1400
    bp.Q.value = 0.45
    const hp = c.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = 500
    rainGain = c.createGain()
    rainGain.gain.value = 0
    rainNode.connect(bp).connect(hp).connect(rainGain).connect(masterGain)
    rainNode.start()
  }
  rainLevel = Math.max(0, Math.min(1, v))
  rainGain.gain.setTargetAtTime(rainLevel * 0.16, c.currentTime, 0.8)
}

/**
 * 雷声：dist 0(头顶炸雷) ~ 1(远雷滚过)
 * 结构 = 一声短促的撕裂(crack) + 低频滚雷(rumble)
 */
export function thunder(dist = 0.5) {
  const c = ac()
  if (!c) return
  const t0 = c.currentTime + dist * 1.6 + 0.05   // 远雷延迟到达
  const dur = 2.4 + dist * 1.6
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate)
  const d = buf.getChannelData(0)
  let last = 0
  for (let i = 0; i < d.length; i++) {
    const t = i / c.sampleRate
    const w = Math.random() * 2 - 1
    last = last * 0.975 + w * 0.025              // 棕噪声 = 雷的轰鸣底色
    // 包络：快起慢落 + 中段二次滚动
    const env =
      Math.exp(-t * (2.2 + dist * 1.4)) * 1.1 +
      Math.exp(-Math.abs(t - 0.55 - dist) * 3.2) * 0.55 * (1 - dist * 0.5)
    d[i] = (last * 8 + w * 0.35) * env
  }
  const src = c.createBufferSource()
  src.buffer = buf
  const lp = c.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 1400 - dist * 1000       // 越远越闷
  const g = c.createGain()
  g.gain.value = 0.5 * (1 - dist * 0.55)
  src.connect(lp).connect(g).connect(masterGain)
  src.start(t0)
}


/* ------------------------------------------------------------
 *  环境音：海浪（常驻，音量随风暴起伏）
 * ---------------------------------------------------------- */
let waveSrc = null
let waveGain = null
let waveLP = null

export function startAmbience() {
  const c = ac()
  if (!c || waveSrc) return
  const len = c.sampleRate * 4
  const buf = c.createBuffer(1, len, c.sampleRate)
  const d = buf.getChannelData(0)
  let last = 0
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1
    last = last * 0.972 + w * 0.028
    d[i] = last * 3.4
  }
  waveSrc = c.createBufferSource()
  waveSrc.buffer = buf
  waveSrc.loop = true
  waveLP = c.createBiquadFilter()
  waveLP.type = 'lowpass'
  waveLP.frequency.value = 820
  waveGain = c.createGain()
  waveGain.gain.value = 0.10
  // 缓慢起伏，像一道道浪推上沙滩
  const lfo = c.createOscillator()
  lfo.frequency.value = 0.085
  const lfoGain = c.createGain()
  lfoGain.gain.value = 0.055
  lfo.connect(lfoGain)
  lfoGain.connect(waveGain.gain)
  lfo.start()
  waveSrc.connect(waveLP).connect(waveGain).connect(masterGain)
  waveSrc.start()
}

/** 海浪音量 / 音色随场景变化：风浪大时更响更闷 */
export function setWaveLevel(v) {
  const c = ac()
  if (!c || !waveGain) return
  const k = Math.max(0, Math.min(1, v))
  waveGain.gain.setTargetAtTime(0.10 + k * 0.26, c.currentTime, 0.6)
  if (waveLP) waveLP.frequency.setTargetAtTime(820 - k * 320, c.currentTime, 0.6)
}

/* ------------------------------------------------------------
 *  海啸前的「压迫感」：极低频轰鸣（听不清方向，但胸口发闷）
 *  单独一条链路，随风暴强度淡入，海啸过去再淡出
 * ---------------------------------------------------------- */
let dreadOsc = null
let dreadGain = null

export function setDread(v) {
  const c = ac()
  if (!c) return
  const k = Math.max(0, Math.min(1, v))
  if (!dreadOsc) {
    dreadOsc = c.createOscillator()
    dreadOsc.type = 'sine'
    dreadOsc.frequency.value = 41
    // 缓慢的颤音：像远处有什么东西在挪动，而不是一条死板的电子嗡声
    const lfo = c.createOscillator()
    lfo.frequency.value = 0.11
    const lg = c.createGain()
    lg.gain.value = 7
    lfo.connect(lg)
    lg.connect(dreadOsc.frequency)
    lfo.start()
    dreadGain = c.createGain()
    dreadGain.gain.value = 0
    dreadOsc.connect(dreadGain).connect(masterGain)
    dreadOsc.start()
  }
  dreadGain.gain.setTargetAtTime(k * 0.085, c.currentTime, 1.4)
}

/* ------------------------------------------------------------
 *  海水翻滚：一整片海在搅动，不是单次拍岸
 *  低频涌动 + 一层泡沫嘶声，用 0.33Hz 的 LFO 让它一阵一阵地推
 * ---------------------------------------------------------- */
let surfNode = null
let surfGain = null
let surfHissGain = null

export function setSurfRoll(v) {
  const c = ac()
  if (!c) return
  const k = Math.max(0, Math.min(1, v))
  // 晴天不要为了一个静音层去建 3 秒的缓冲区
  if (!surfNode && k < 0.01) return
  if (!surfNode) {
    const len = c.sampleRate * 3
    const buf = c.createBuffer(1, len, c.sampleRate)
    const d = buf.getChannelData(0)
    let last = 0
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1
      last = last * 0.94 + w * 0.06          // 比雨声更厚，像整片水体在翻
      d[i] = last * 3.2
    }
    surfNode = c.createBufferSource()
    surfNode.buffer = buf
    surfNode.loop = true
    // 低频涌动
    const lp = c.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 430
    lp.Q.value = 0.7
    surfGain = c.createGain()
    surfGain.gain.value = 0
    surfNode.connect(lp).connect(surfGain).connect(masterGain)
    // 浪尖翻白时的泡沫嘶声
    const bp = c.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 1500
    bp.Q.value = 0.6
    surfHissGain = c.createGain()
    surfHissGain.gain.value = 0
    surfNode.connect(bp).connect(surfHissGain).connect(masterGain)
    // 缓慢起伏：浪一阵一阵地压过来，而不是一条死板的噪声
    const lfo = c.createOscillator()
    lfo.frequency.value = 0.33
    const lg = c.createGain()
    lg.gain.value = 0.05
    lfo.connect(lg)
    lg.connect(surfGain.gain)
    lfo.start()
    surfNode.start()
  }
  surfGain.gain.setTargetAtTime(0.11 * k, c.currentTime, 0.9)
  surfHissGain.gain.setTargetAtTime(0.055 * k * k, c.currentTime, 0.9)
}

/** 海啸登陆：一整面水墙压过来的轰鸣，4 秒冲上来、5 秒退去 */
export function tsunamiRoar() {
  const c = ac()
  if (!c) return
  const dur = 9
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate)
  const d = buf.getChannelData(0)
  let last = 0
  for (let i = 0; i < d.length; i++) {
    const t = i / c.sampleRate
    const w = Math.random() * 2 - 1
    last = last * 0.985 + w * 0.015
    // 主包络：先顶上来再退；5.2 秒处再补一次余涌
    const env =
      Math.min(1, t / 3.2) * Math.exp(-Math.max(0, t - 3.6) * 0.55) +
      Math.exp(-Math.abs(t - 5.2) * 1.1) * 0.35
    d[i] = (last * 9 + w * 0.22) * env
  }
  const src = c.createBufferSource()
  src.buffer = buf
  const lp = c.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.setValueAtTime(900, c.currentTime)
  lp.frequency.linearRampToValueAtTime(180, c.currentTime + dur)
  const g = c.createGain()
  g.gain.value = 0.5
  src.connect(lp).connect(g).connect(masterGain)
  src.start()
}

/** 风暴时雨 + 浪 + 低频轰鸣 + 海水翻滚一起变响 */
export function setStormAudio(v) {
  setRainLevel(v)
  setWaveLevel(v * 0.9)
  setDread(v)
  setSurfRoll(v)
}

/* ------------------------------------------------------------
 *  海鸥：2~4 声短促的「叽——呀」，随机声像
 * ---------------------------------------------------------- */
export function gullCry() {
  const c = ac()
  if (!c) return
  const n = 2 + Math.floor(Math.random() * 3)
  const vol = 0.035 + Math.random() * 0.03
  const pan = c.createStereoPanner ? c.createStereoPanner() : null
  if (pan) {
    pan.pan.value = (Math.random() * 2 - 1) * 0.85
    pan.connect(masterGain)
  }
  const t0 = c.currentTime + 0.02
  for (let i = 0; i < n; i++) {
    const t = t0 + i * (0.20 + Math.random() * 0.12)
    const base = 1150 + Math.random() * 320
    const osc = c.createOscillator()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(base, t)
    osc.frequency.exponentialRampToValueAtTime(base * 0.62, t + 0.13)
    osc.frequency.exponentialRampToValueAtTime(base * 1.05, t + 0.19)
    const bp = c.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 2000
    bp.Q.value = 3.4
    const g = c.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(vol, t + 0.03)
    g.gain.exponentialRampToValueAtTime(0.0006, t + 0.20)
    osc.connect(bp).connect(g)
    g.connect(pan || masterGain)
    osc.start(t)
    osc.stop(t + 0.22)
  }
}

/* ------------------------------------------------------------
 *  海鸥哀鸣：风暴前的鸟不再「叽呀」地叫，而是拖长、往下滑的悲鸣
 *  音色比普通叫声更低更闷，带 5~7Hz 的颤音
 * ---------------------------------------------------------- */
export function gullCrySad() {
  const c = ac()
  if (!c) return
  const n = 2 + Math.floor(Math.random() * 2)
  const pan = c.createStereoPanner ? c.createStereoPanner() : null
  if (pan) {
    pan.pan.value = (Math.random() * 2 - 1) * 0.8
    pan.connect(masterGain)
  }
  let at = c.currentTime + 0.05
  for (let i = 0; i < n; i++) {
    const dur = 0.55 + Math.random() * 0.45
    const base = 820 + Math.random() * 240
    const osc = c.createOscillator()
    osc.type = 'sawtooth'
    // 先微微上扬，再一路滑下去 —— 哀鸣的关键就是这条下滑线
    osc.frequency.setValueAtTime(base, at)
    osc.frequency.linearRampToValueAtTime(base * 1.06, at + dur * 0.18)
    osc.frequency.exponentialRampToValueAtTime(base * 0.52, at + dur)
    // 颤音：鸟在风里叫不稳
    const vib = c.createOscillator()
    vib.frequency.value = 5.2 + Math.random() * 2.2
    const vg = c.createGain()
    vg.gain.value = 13
    vib.connect(vg)
    vg.connect(osc.frequency)
    vib.start(at)
    vib.stop(at + dur + 0.05)
    const bp = c.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 1350
    bp.Q.value = 2.6
    const lp = c.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 2500
    const g = c.createGain()
    g.gain.setValueAtTime(0.0001, at)
    g.gain.exponentialRampToValueAtTime(0.032, at + 0.09)
    g.gain.exponentialRampToValueAtTime(0.0008, at + dur)
    osc.connect(bp).connect(lp).connect(g)
    g.connect(pan || masterGain)
    osc.start(at)
    osc.stop(at + dur + 0.02)
    at += dur + 0.25 + Math.random() * 0.3
  }
}

/* ------------------------------------------------------------
 *  鲸鱼：低频长鸣（缓慢上滑再落下 + 微颤 + 一点回声）
 * ---------------------------------------------------------- */
export function whaleSong() {
  const c = ac()
  if (!c) return
  const t0 = c.currentTime + 0.05
  const base = 62 + Math.random() * 46
  const osc = c.createOscillator()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(base, t0)
  osc.frequency.linearRampToValueAtTime(base * 2.3, t0 + 1.3)
  osc.frequency.linearRampToValueAtTime(base * 1.6, t0 + 2.7)
  osc.frequency.linearRampToValueAtTime(base * 0.82, t0 + 4.0)
  const vib = c.createOscillator()
  vib.frequency.value = 3.1
  const vibGain = c.createGain()
  vibGain.gain.value = 2.6
  vib.connect(vibGain)
  vibGain.connect(osc.frequency)
  const lp = c.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 520
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.linearRampToValueAtTime(0.075, t0 + 0.9)
  g.gain.linearRampToValueAtTime(0.0001, t0 + 4.4)
  osc.connect(lp).connect(g).connect(masterGain)
  // 海底回声
  const delay = c.createDelay(0.8)
  delay.delayTime.value = 0.42
  const fb = c.createGain()
  fb.gain.value = 0.3
  g.connect(delay)
  delay.connect(fb)
  fb.connect(delay)
  delay.connect(masterGain)
  osc.start(t0)
  osc.stop(t0 + 4.6)
  vib.start(t0)
  vib.stop(t0 + 4.6)
}

/* ------------------------------------------------------------
 *  巨浪拍击：一声炸响 + 长尾（海啸时反复响起）
 * ---------------------------------------------------------- */
export function waveCrash(near = 1) {
  const c = ac()
  if (!c) return
  const t0 = c.currentTime + 0.02
  const dur = 1.8 + near * 1.2
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate)
  const d = buf.getChannelData(0)
  let last = 0
  for (let i = 0; i < d.length; i++) {
    const t = i / c.sampleRate
    const w = Math.random() * 2 - 1
    last = last * 0.93 + w * 0.07
    // 冲上来快、退下去慢
    const env = Math.exp(-t * 2.3) * 1.0 + Math.exp(-Math.abs(t - 0.35) * 2.0) * 0.5
    d[i] = (w * 0.55 + last * 3.0) * env
  }
  const src = c.createBufferSource()
  src.buffer = buf
  const lp = c.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.setValueAtTime(2600, t0)
  lp.frequency.exponentialRampToValueAtTime(260, t0 + dur)
  const g = c.createGain()
  g.gain.value = 0.28 * (0.5 + near * 0.5)
  src.connect(lp).connect(g).connect(masterGain)
  src.start(t0)
}

/** 调试用：查看音频系统状态（正式玩法不依赖） */
export function audioDebug() {
  if (!ctx) return { started: false }
  return {
    started: true,
    state: ctx.state,
    rain: rainGain ? +rainGain.gain.value.toFixed(3) : null,
    wave: waveGain ? +waveGain.gain.value.toFixed(3) : null,
    waveLP: waveLP ? Math.round(waveLP.frequency.value) : null,
  }
}
