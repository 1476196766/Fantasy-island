/**
 * ============================================================
 *  《奇幻岛屿》联机房间（P2P，基于 PeerJS 公共信令）
 *  - 房主输入 6 位房间号创建房间；好友输入同一 6 位房间号加入
 *  - 建立 WebRTC DataChannel 后，位置、状态与对局消息全部点对点直连
 *  - 没有自建服务器：6 位房间号通过公共 PeerJS 信令交换连接信息
 * ============================================================
 */
import Peer from 'peerjs'

// PeerJS 云信令前缀（房间号最终映射成 fi6-v1-<6位数字>）
const ROOM_PREFIX = 'fi6-v1-'

// 公共 STUN，用于穿透大多数家用路由器 NAT（优先国内可访问的 STUN，兼顾海外）
const PEER_OPTIONS = {
  debug: 1,
  host: '1.peerjs.com',   // 公共信令节点（1 号节点比默认 0 号稳定一些）
  port: 443,
  path: '/',
  secure: true,
  config: {
    iceServers: [
      { urls: 'stun:stun.qq.com:3478' },
      { urls: 'stun:stun.miwifi.com:3478' },
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:global.stun.twilio.com:3478' },
    ],
  },
}

export function makeProfileId() {
  return 'p-' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4)
}

export function createMultiplayerClient(handlers = {}) {
  let peer = null
  let conn = null
  let isHost = false
  let code = ''
  let me = null
  let partner = null
  let mode = 'coop'
  let closing = false
  let started = false
  let roomResolver = null
  let roomRejecter = null

  function clearTimers() {
    if (connectTimer) { clearTimeout(connectTimer); connectTimer = 0 }
  }

  let connectTimer = 0

  function detachConn() {
    if (!conn) return
    try {
      conn.removeAllListeners?.()
      conn.close()
    } catch { /* 已关闭 */ }
    conn = null
  }

  function cleanupPeer() {
    clearTimers()
    if (conn) {
      try {
        conn.removeAllListeners?.()
        conn.close()
      } catch { /* 已关闭 */ }
      conn = null
    }
    if (peer) {
      try {
        peer.removeAllListeners?.()
        peer.destroy()
      } catch { /* 已关闭 */ }
      peer = null
    }
    roomResolver = null
    roomRejecter = null
  }

  function roomInfo() {
    return {
      code,
      mode,
      started,
      host: isHost ? me : partner,
      guest: isHost ? partner : me,
    }
  }

  function send(msg) {
    if (!conn || !conn.open) return false
    try {
      conn.send(msg)
      return true
    } catch {
      return false
    }
  }

  function handleData(data) {
    if (!data || typeof data !== 'object') return
    if (data.t === 'full') {
      const err = new Error('ROOM_FULL')
      const rej = roomRejecter
      roomRejecter = null
      roomResolver = null
      if (rej) rej(err)
      return
    }
    if (data.t === 'room') {
      if (data.code) code = String(data.code)
      if (data.mode === 'race' || data.mode === 'coop') mode = data.mode
      if (data.started !== undefined) started = !!data.started
      if (data.host) {
        if (isHost) me = { ...data.host }
        else partner = { ...data.host }
      }
      if (data.guest) {
        if (isHost) partner = { ...data.guest }
        else me = { ...data.guest }
      }
      handlers.onRoom?.(roomInfo())
      if (roomResolver) {
        const ok = roomResolver
        roomResolver = null
        roomRejecter = null
        ok(roomInfo())
      }
      return
    }
    if (data.t === 'mode') {
      if (!isHost && (data.mode === 'race' || data.mode === 'coop')) {
        mode = data.mode
        handlers.onRoom?.(roomInfo())
      }
      return
    }
    if (data.t === 'start') {
      if (!isHost) {
        started = true
        if (data.mode === 'race' || data.mode === 'coop') mode = data.mode
        handlers.onStart?.({ mode, at: data.at || Date.now() })
      }
      return
    }
    if (data.t === 'rematch') {
      handlers.onMessage?.(data)
      return
    }
    handlers.onMessage?.(data)
  }

  function onPeerLeft() {
    if (closing) return
    const wasHost = isHost
    const wasStarted = started
    conn = null
    partner = null
    if (!wasHost) {
      // 好友/房主断开：客户端这边没有可复用的房间
      cleanupPeer()
      started = false
      handlers.onPeerLeft?.({ wasStarted, wasHost })
    } else {
      // 房主继续保留房间，可再等一位好友加入
      started = false
      handlers.onRoom?.(roomInfo())
      handlers.onPeerLeft?.({ wasStarted, wasHost })
    }
  }

  function attachConn(c) {
    let joined = false
    c.on('data', (data) => {
      if (!joined) {
        if (isHost) {
          if (data && data.t === 'join') {
            joined = true
            const prof = data.profile || c.metadata?.profile || {}
            partner = {
              id: String(prof.id || makeProfileId()),
              name: String(prof.name || '好友').slice(0, 12),
            }
            conn = c
            send({ t: 'room', ...roomInfo() })
            handlers.onRoom?.(roomInfo())
          }
          return
        }
        joined = true
        conn = c
        handleData(data)
        return
      }
      handleData(data)
    })
    c.on('close', () => {
      if (isHost) {
        if (conn === c) onPeerLeft()
      } else if (conn === c || roomResolver) {
        if (roomResolver) {
          const rej = roomRejecter
          roomResolver = null
          roomRejecter = null
          rej?.(new Error('ROOM_CLOSED'))
        }
        if (conn === c) onPeerLeft()
      }
    })
    c.on('error', () => {
      if (isHost) {
        if (conn === c) onPeerLeft()
      } else if (conn === c) {
        onPeerLeft()
      }
    })
  }

  /**
   * 房主：用指定的 6 位房间号创建房间
   * @returns {Promise<{code:string, mode:string}>} 信令连上时 resolve（好友可加入）
   */
  function host(roomCode, profile, roomMode = 'coop') {
    cleanupPeer()
    closing = false
    isHost = true
    code = String(roomCode)
    me = { id: String(profile.id || makeProfileId()), name: String(profile.name || '船长').slice(0, 12) }
    partner = null
    mode = roomMode === 'race' ? 'race' : 'coop'
    started = false
    return new Promise((resolve, reject) => {
      let settled = false
      const finish = (fn, arg) => {
        if (settled) return
        settled = true
        clearTimers()
        fn(arg)
      }
      connectTimer = setTimeout(() => {
        if (!settled) { cleanupPeer(); finish(reject, new Error('NET_TIMEOUT')) }
      }, 12000)

      let p
      try {
        p = new Peer(ROOM_PREFIX + code, PEER_OPTIONS)
      } catch {
        cleanupPeer()
        finish(reject, new Error('NET_ERROR'))
        return
      }
      peer = p
      p.on('open', () => {
        finish(resolve, { code, mode })
        handlers.onReady?.()
      })
      p.on('connection', (c) => {
        if (settled === false) return
        if (started) {
          c.on('open', () => {
            try { c.send({ t: 'full', reason: 'started' }) } catch { /* 忽略 */ }
            setTimeout(() => { try { c.close() } catch { /* 忽略 */ } }, 300)
          })
          return
        }
        if (conn && conn.open) {
          c.on('open', () => {
            try { c.send({ t: 'full', reason: 'full' }) } catch { /* 忽略 */ }
            setTimeout(() => { try { c.close() } catch { /* 忽略 */ } }, 300)
          })
          return
        }
        attachConn(c)
      })
      p.on('error', (err) => {
        const type = err?.type || 'NET_ERROR'
        if (!settled) {
          let key = 'NET_ERROR'
          if (type === 'unavailable-id') key = 'CODE_TAKEN'
          else if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed') key = 'NET_ERROR'
          cleanupPeer()
          finish(reject, new Error(key))
          return
        }
        if (type === 'peer-unavailable') return
        handlers.onError?.(type)
      })
      p.on('disconnected', () => {
        if (!closing) { try { p.reconnect() } catch { /* 忽略 */ } }
      })
      p.on('close', () => {
        if (!closing && isHost) onPeerLeft()
      })
    })
  }

  /**
   * 好友：输入 6 位房间号加入
   * @returns {Promise<roomInfo>} 收到房主 room 消息时 resolve
   */
  function join(roomCode, profile) {
    cleanupPeer()
    closing = false
    isHost = false
    code = String(roomCode)
    me = { id: String(profile.id || makeProfileId()), name: String(profile.name || '船长').slice(0, 12) }
    partner = null
    mode = 'coop'
    started = false
    return new Promise((resolve, reject) => {
      let settled = false
      const finish = (fn, arg) => {
        if (settled) return
        settled = true
        clearTimers()
        fn(arg)
      }
      roomResolver = (room) => finish(resolve, room)
      roomRejecter = (err) => finish(reject, err)
      connectTimer = setTimeout(() => {
        if (!settled) {
          cleanupPeer()
          finish(reject, new Error('NET_TIMEOUT'))
        }
      }, 12000)

      let p
      try {
        p = new Peer(undefined, PEER_OPTIONS)
      } catch {
        cleanupPeer()
        finish(reject, new Error('NET_ERROR'))
        return
      }
      peer = p
      p.on('open', () => {
        let c
        try {
          c = p.connect(ROOM_PREFIX + code, { reliable: true, metadata: { profile: me } })
        } catch {
          cleanupPeer()
          finish(reject, new Error('NET_ERROR'))
          return
        }
        c.on('open', () => {
          try { c.send({ t: 'join', profile: me }) } catch { /* 忽略 */ }
        })
        attachConn(c)
      })
      p.on('error', (err) => {
        const type = err?.type || 'NET_ERROR'
        if (!settled) {
          let key = 'NET_ERROR'
          if (type === 'peer-unavailable') key = 'NO_ROOM'
          else if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed' || type === 'invalid-id') key = 'NET_ERROR'
          cleanupPeer()
          finish(reject, new Error(key))
          return
        }
        if (type === 'peer-unavailable') return
        handlers.onError?.(type)
      })
      p.on('disconnected', () => {
        if (!closing) { try { p.reconnect() } catch { /* 忽略 */ } }
      })
    })
  }

  function setMode(nextMode) {
    if (!isHost || (nextMode !== 'race' && nextMode !== 'coop')) return
    mode = nextMode
    send({ t: 'mode', mode })
    handlers.onRoom?.(roomInfo())
  }

  function startMatch() {
    if (!isHost) return
    started = true
    send({ t: 'start', mode, at: Date.now() })
  }

  function rematch() {
    if (!isHost) return
    started = true
    send({ t: 'rematch', at: Date.now() })
  }

  function leave() {
    closing = true
    clearTimers()
    try {
      if (conn && conn.open) conn.send({ t: 'bye' })
    } catch { /* 忽略 */ }
    cleanupPeer()
    partner = null
    started = false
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
    get connected() { return !!(conn && conn.open) },
  }
}
