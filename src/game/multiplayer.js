/**
 * ============================================================
 *  《奇幻岛屿》联机房间（云端中继，基于公共 MQTT over WebSocket）
 *  - 房主输入 6 位房间号创建房间；好友输入同一 6 位房间号加入
 *  - 两位玩家都连接到云端消息代理，通过房间主题收发消息：
 *    不再依赖两台电脑之间的 P2P 直连，跨网络 / 对称 NAT / 校园网都能连上
 *  - 房间内使用随机客户端号 _from 区分身份，心跳检测掉线
 * ============================================================
 */
import { MqttRelay } from './relay.js'

// 公共 MQTT over WebSocket 中继（按顺序尝试，失败自动换下一个）
const BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
]

// 房间主题前缀：fi6/v1/room/<6位数字>
const TOPIC_PREFIX = 'fi6/v1/room/'

const CONNECT_TIMEOUT_MS = 5000   // 单个中继连接超时
const PROBE_WAIT_MS = 800         // 检测房间号是否已被其他房主占用
const JOIN_INTERVAL_MS = 1000     // 好友重发加入请求的间隔
const JOIN_TIMEOUT_MS = 10000     // 查找房间总超时
const HEARTBEAT_MS = 1500         // 房间心跳间隔
const PARTNER_TIMEOUT_MS = 9000   // 超过该时间没收到好友任何消息视为掉线
const RECONNECT_DELAY_MS = 800    // 中继断线重连延迟

export function makeProfileId() {
  return 'p-' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4)
}

function randomClientId() {
  return 'c' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
}

export function createMultiplayerClient(handlers = {}) {
  const cid = randomClientId()   // 本客户端的唯一内部标识（不显示给玩家）
  let relay = null
  let topic = ''
  let brokerIdx = 0
  let isHost = false
  let code = ''
  let me = null
  let partner = null        // { id, name, _cid }
  let mode = 'coop'
  let started = false
  let closing = false
  let sessionActive = false // 房间会话是否存活（决定断线后是否重连）
  let searching = false     // 好友端：正在等待房主回应
  let lastSeen = 0          // 最近一次收到好友消息的时间

  let hbTimer = 0
  let watchTimer = 0
  let joinTimer = 0
  let joinDeadline = 0
  let probeTimer = 0
  let reconnectTimer = 0

  let joinResolve = null
  let joinReject = null
  let probeResolve = null

  function clearTimers() {
    clearInterval(hbTimer); hbTimer = 0
    clearInterval(watchTimer); watchTimer = 0
    clearInterval(joinTimer); joinTimer = 0
    clearTimeout(joinDeadline); joinDeadline = 0
    clearTimeout(probeTimer); probeTimer = 0
    clearTimeout(reconnectTimer); reconnectTimer = 0
  }

  function cleanProfile(p) {
    return p ? { id: p.id, name: p.name } : null
  }

  function roomInfo() {
    return {
      code,
      mode,
      started,
      host: isHost ? cleanProfile(me) : cleanProfile(partner),
      guest: isHost ? cleanProfile(partner) : cleanProfile(me),
    }
  }

  function publishRaw(obj) {
    if (!relay || !relay.ready) return false
    return relay.publish(topic, JSON.stringify(obj))
  }

  function send(msg) {
    if (!partner || !relay?.ready) return false
    try {
      return publishRaw({ ...msg, _from: cid })
    } catch {
      return false
    }
  }

  /** 断开当前传输与会话（不触发对外回调） */
  function stopSession() {
    clearTimers()
    if (partner && relay?.ready) {
      try { publishRaw({ t: 'bye', _from: cid }) } catch { /* 忽略 */ }
    }
    const r = relay
    relay = null
    if (r) { try { r.close() } catch { /* 忽略 */ } }
    const rej = joinReject
    joinResolve = null
    joinReject = null
    probeResolve = null
    partner = null
    started = false
    searching = false
    lastSeen = 0
    try { rej?.(new Error('NET_ERROR')) } catch { /* 忽略 */ }
  }

  /** 连接代理并订阅当前房间主题；失败时依次尝试备用代理 */
  async function openTransport() {
    let lastErr = null
    for (let i = 0; i < BROKERS.length; i++) {
      const idx = (brokerIdx + i) % BROKERS.length
      const r = new MqttRelay(BROKERS[idx], {
        onMessage: (msg) => onWire(msg),
        onClose: () => onRelayClosed(r),
      })
      try {
        await r.connect('fi6-' + cid.slice(0, 16), CONNECT_TIMEOUT_MS)
        if (closing || !sessionActive) { r.close(); throw new Error('NET_ERROR') }
        relay = r
        brokerIdx = idx
        r.subscribe(topic)
        return
      } catch (e) {
        lastErr = e
        try { r.close() } catch { /* 忽略 */ }
      }
    }
    throw lastErr || new Error('NET_ERROR')
  }

  function onRelayClosed(r) {
    if (r !== relay) return
    relay = null
    if (closing || !sessionActive) return
    scheduleReconnect()
  }

  function scheduleReconnect() {
    if (reconnectTimer || closing || !sessionActive) return
    reconnectTimer = setTimeout(async () => {
      reconnectTimer = 0
      if (closing || !sessionActive) return
      try {
        await openTransport()
      } catch {
        if (!closing && sessionActive) scheduleReconnect()
        return
      }
      if (closing || !sessionActive) {
        const r = relay; relay = null
        try { r?.close() } catch { /* 忽略 */ }
        return
      }
      if (!isHost && searching && !partner) sendJoin()
    }, RECONNECT_DELAY_MS)
  }

  function startLoops() {
    hbTimer = setInterval(() => {
      if (partner && relay?.ready) publishRaw({ t: 'hb', role: isHost ? 'host' : 'guest', _from: cid })
    }, HEARTBEAT_MS)
    watchTimer = setInterval(() => {
      if (partner && lastSeen && Date.now() - lastSeen > PARTNER_TIMEOUT_MS) peerLeft()
    }, 1000)
  }

  function sendJoin() {
    if (partner || !relay?.ready) return
    publishRaw({ t: 'join', profile: cleanProfile(me), _from: cid })
  }

  /** 好友端：查找房间失败 / 被拒绝时收尾 */
  function abortLobby() {
    sessionActive = false
    clearTimers()
    searching = false
    partner = null
    started = false
    const r = relay
    relay = null
    if (r) { try { r.close() } catch { /* 忽略 */ } }
  }

  /** 好友（或房主）离开：通知上层并按角色收尾 */
  function peerLeft() {
    if (closing || !partner) return
    const wasHost = isHost
    const wasStarted = started
    partner = null
    lastSeen = 0
    if (wasHost) {
      // 房主保留房间，等待新的好友加入
      started = false
      handlers.onRoom?.(roomInfo())
      handlers.onPeerLeft?.({ wasStarted, wasHost: true })
    } else {
      // 好友端：房主离开，房间解散
      started = false
      sessionActive = false
      clearTimers()
      const r = relay
      relay = null
      if (r) { try { r.close() } catch { /* 忽略 */ } }
      handlers.onPeerLeft?.({ wasStarted, wasHost: false })
    }
  }

  /** 收到房间主题上的任意消息 */
  function onWire(msg) {
    if (!msg || typeof msg !== 'object' || !msg.t) return
    const from = msg._from || ''
    if (from && from === cid) return          // 忽略自己发出的消息
    if (msg._to && msg._to !== cid) return    // 忽略发给别人的单播消息

    if (msg.t === 'hb') {
      if (partner && from === partner._cid) lastSeen = Date.now()
      return
    }

    if (msg.t === 'bye') {
      if (partner && from === partner._cid) peerLeft()
      return
    }

    if (msg.t === 'full') {
      if (!isHost && !partner && joinReject) {
        const rej = joinReject
        joinResolve = null
        joinReject = null
        abortLobby()
        rej(new Error('ROOM_FULL'))
      }
      return
    }

    if (msg.t === 'taken') {
      if (isHost && probeResolve) {
        const res = probeResolve
        probeResolve = null
        clearTimeout(probeTimer); probeTimer = 0
        res(true)
      }
      return
    }

    if (msg.t === 'who') {
      // 另一位房主正在探测房间号是否被占用
      if (isHost && msg.role === 'host' && from) {
        publishRaw({ t: 'taken', _to: from, _from: cid })
      }
      return
    }

    if (msg.t === 'join') {
      if (!isHost) return
      const guestCid = from
      if (!guestCid) return
      if (partner) {
        if (partner._cid === guestCid) {
          // 同一好友重发加入（可能上一条房间消息丢了）：补发房间信息
          lastSeen = Date.now()
          publishRaw({ t: 'room', ...roomInfo(), _to: guestCid, _from: cid })
        } else {
          publishRaw({ t: 'full', _to: guestCid, _from: cid })
        }
        return
      }
      if (started) {
        publishRaw({ t: 'full', _to: guestCid, _from: cid, reason: 'started' })
        return
      }
      const prof = msg.profile || {}
      partner = {
        id: String(prof.id || makeProfileId()),
        name: String(prof.name || '好友').slice(0, 12),
        _cid: guestCid,
      }
      lastSeen = Date.now()
      publishRaw({ t: 'room', ...roomInfo(), _to: guestCid, _from: cid })
      handlers.onRoom?.(roomInfo())
      return
    }

    if (msg.t === 'room') {
      if (isHost) return
      if (partner && from && partner._cid !== from) return
      const hostProf = msg.host || {}
      const first = !partner
      if (first) {
        partner = {
          id: String(hostProf.id || makeProfileId()),
          name: String(hostProf.name || '房主').slice(0, 12),
          _cid: from,
        }
        searching = false
        clearInterval(joinTimer); joinTimer = 0
        clearTimeout(joinDeadline); joinDeadline = 0
      }
      if (msg.code) code = String(msg.code)
      if (msg.mode === 'race' || msg.mode === 'coop') mode = msg.mode
      if (msg.started !== undefined) started = !!msg.started
      lastSeen = Date.now()
      handlers.onRoom?.(roomInfo())
      if (first && joinResolve) {
        const res = joinResolve
        joinResolve = null
        joinReject = null
        res(roomInfo())
      }
      return
    }

    if (msg.t === 'mode') {
      if (isHost || !partner || from !== partner._cid) return
      if (msg.mode === 'race' || msg.mode === 'coop') {
        mode = msg.mode
        lastSeen = Date.now()
        handlers.onRoom?.(roomInfo())
      }
      return
    }

    if (msg.t === 'start') {
      if (isHost || !partner || from !== partner._cid) return
      started = true
      lastSeen = Date.now()
      if (msg.mode === 'race' || msg.mode === 'coop') mode = msg.mode
      handlers.onStart?.({ mode, at: msg.at || Date.now() })
      return
    }

    // 其余消息（pose / econ / gold / buy / upgraded / mystic / win / rematch 等）只接受好友发来的
    if (!partner || from !== partner._cid) return
    lastSeen = Date.now()
    if (msg.t === 'rematch') {
      handlers.onMessage?.(msg)
      return
    }
    handlers.onMessage?.(msg)
  }

  /**
   * 房主：用指定的 6 位房间号创建房间
   * @returns {Promise<{code:string, mode:string}>} 连上中继并订阅房间后 resolve（好友即可加入）
   */
  function host(roomCode, profile, roomMode = 'coop') {
    stopSession()
    closing = false
    isHost = true
    sessionActive = true
    code = String(roomCode)
    topic = TOPIC_PREFIX + code
    me = { id: String(profile.id || makeProfileId()).slice(0, 12), name: String(profile.name || '船长').slice(0, 12) }
    mode = roomMode === 'race' ? 'race' : 'coop'
    return new Promise((resolve, reject) => {
      let settled = false
      const finish = (fn, arg) => {
        if (settled) return
        settled = true
        fn(arg)
      }
      ;(async () => {
        try {
          await openTransport()
        } catch (e) {
          if (!settled) { closing = true; sessionActive = false; stopSession(); finish(reject, e?.message === 'NET_TIMEOUT' ? new Error('NET_TIMEOUT') : new Error('NET_ERROR')) }
          return
        }
        if (closing || !sessionActive) { finish(reject, new Error('NET_ERROR')); return }
        // 探测房间号是否已被其他房主占用
        const taken = await new Promise((res) => {
          probeResolve = res
          publishRaw({ t: 'who', role: 'host', _from: cid })
          probeTimer = setTimeout(() => {
            if (probeResolve === res) { probeResolve = null; res(false) }
          }, PROBE_WAIT_MS)
        })
        if (closing || !sessionActive) { finish(reject, new Error('NET_ERROR')); return }
        if (taken) {
          sessionActive = false
          stopSession()
          closing = true
          finish(reject, new Error('CODE_TAKEN'))
          return
        }
        startLoops()
        finish(resolve, { code, mode })
        handlers.onReady?.()
      })()
    })
  }

  /**
   * 好友：输入 6 位房间号加入
   * @returns {Promise<roomInfo>} 收到房主 room 消息时 resolve
   */
  function join(roomCode, profile) {
    stopSession()
    closing = false
    isHost = false
    sessionActive = true
    code = String(roomCode)
    topic = TOPIC_PREFIX + code
    me = { id: String(profile.id || makeProfileId()).slice(0, 12), name: String(profile.name || '船长').slice(0, 12) }
    mode = 'coop'
    return new Promise((resolve, reject) => {
      joinResolve = resolve
      joinReject = reject
      ;(async () => {
        try {
          await openTransport()
        } catch (e) {
          if (joinReject) {
            const rej = joinReject
            joinResolve = null; joinReject = null
            abortLobby()
            closing = true
            rej(e?.message === 'NET_TIMEOUT' ? new Error('NET_TIMEOUT') : new Error('NET_ERROR'))
          }
          return
        }
        if (closing || !sessionActive || !joinReject) return
        searching = true
        startLoops()
        sendJoin()
        joinTimer = setInterval(sendJoin, JOIN_INTERVAL_MS)
        joinDeadline = setTimeout(() => {
          if (!partner && joinReject) {
            const rej = joinReject
            joinResolve = null; joinReject = null
            abortLobby()
            closing = true
            rej(new Error('NO_ROOM'))
          }
        }, JOIN_TIMEOUT_MS)
      })()
    })
  }

  function setMode(nextMode) {
    if (!isHost || (nextMode !== 'race' && nextMode !== 'coop')) return
    mode = nextMode
    publishRaw({ t: 'mode', mode, _from: cid })
    handlers.onRoom?.(roomInfo())
  }

  function startMatch() {
    if (!isHost || !partner) return
    started = true
    publishRaw({ t: 'start', mode, at: Date.now(), _from: cid })
  }

  function rematch() {
    if (!isHost || !partner) return
    started = true
    publishRaw({ t: 'rematch', at: Date.now(), _from: cid })
  }

  function leave() {
    closing = true
    sessionActive = false
    stopSession()
    closing = true
  }

  return {
    host,
    join,
    setMode,
    startMatch,
    rematch,
    send,
    leave,
    destroy: leave,
    get isHost() { return isHost },
    get code() { return code },
    get mode() { return mode },
    get me() { return me },
    get partner() { return partner },
    get started() { return started },
    get connected() { return !!(partner && relay && relay.ready) },
  }
}
