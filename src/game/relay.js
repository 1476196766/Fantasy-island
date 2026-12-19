/**
 * 极简 MQTT 3.1.1 over WebSocket 客户端（仅 QoS 0，用于房间消息中继）
 * - 浏览器 / Node 22 均自带 WebSocket，无需额外依赖
 * - 支持：CONNECT / SUBSCRIBE / PUBLISH / PING / 断开
 * - 消息按 MQTT 固定头 + 变长剩余长度解析，自动处理粘包/拆包
 */

const enc = new TextEncoder()
const dec = new TextDecoder()

/** 编码 MQTT 剩余长度（变长整数，最多 4 字节） */
function encodeVarint(n) {
  const out = []
  do {
    let b = n % 128
    n = Math.floor(n / 128)
    if (n > 0) b |= 128
    out.push(b)
  } while (n > 0)
  return out
}

/** 写入 UTF-8 字符串（2 字节大端长度 + 内容） */
function strBytes(s) {
  const b = enc.encode(s)
  const out = new Uint8Array(2 + b.length)
  out[0] = (b.length >> 8) & 255
  out[1] = b.length & 255
  out.set(b, 2)
  return out
}

/** 组装 MQTT 报文 */
function packet(firstByte, parts) {
  let len = 0
  for (const p of parts) len += p.length
  const head = encodeVarint(len)
  const out = new Uint8Array(1 + head.length + len)
  out[0] = firstByte
  out.set(head, 1)
  let off = 1 + head.length
  for (const p of parts) { out.set(p, off); off += p.length }
  return out
}

export class MqttRelay {
  /**
   * @param {string} url 例如 wss://broker.emqx.io:8084/mqtt
   * @param {{ onMessage?: (msg:any, topic:string)=>void, onClose?: ()=>void }} handlers
   */
  constructor(url, handlers = {}) {
    this.url = url
    this.handlers = handlers
    this.ws = null
    this.ready = false
    this.closedByUser = false
    this._buf = new Uint8Array(0)
    this._connectResolve = null
    this._connectReject = null
    this._connectTimer = 0
    this._pingTimer = 0
    this._lastRx = 0
  }

  /** 建立 WebSocket 并完成 MQTT CONNECT，返回 Promise（CONNACK 成功时 resolve） */
  connect(clientId, timeoutMs = 6000) {
    return new Promise((resolve, reject) => {
      this._connectResolve = resolve
      this._connectReject = reject
      this._connectTimer = setTimeout(() => {
        this._fail(new Error('NET_TIMEOUT'))
      }, timeoutMs)

      let ws
      try {
        ws = new WebSocket(this.url, 'mqtt')
      } catch (e) {
        this._fail(new Error('NET_ERROR'))
        return
      }
      this.ws = ws
      ws.binaryType = 'arraybuffer'

      ws.onopen = () => {
        if (this.ws !== ws) return
        // CONNECT：协议名 MQTT、版本 4、Clean Session、keepalive 50s
        const body = packet(0x10, [
          new Uint8Array([0, 4, 77, 81, 84, 84, 4, 0x02, 0, 50]),
          strBytes(clientId),
        ])
        try { ws.send(body) } catch { this._fail(new Error('NET_ERROR')) }
      }
      ws.onmessage = (ev) => {
        if (this.ws !== ws) return
        const chunk = ev.data instanceof ArrayBuffer ? new Uint8Array(ev.data) : null
        if (!chunk) return
        this._lastRx = Date.now()
        this._append(chunk)
        this._drain()
      }
      ws.onerror = () => {
        if (this.ws !== ws) return
        this._fail(new Error('NET_ERROR'))
      }
      ws.onclose = () => {
        if (this.ws !== ws) return
        const wasReady = this.ready
        this._teardown()
        if (wasReady) this.handlers.onClose?.()
      }
    })
  }

  subscribe(topic) {
    if (!this.ready || !this.ws) return false
    try {
      this.ws.send(packet(0x82, [new Uint8Array([0, 1]), strBytes(topic), new Uint8Array([0])]))
      return true
    } catch {
      return false
    }
  }

  publish(topic, payload) {
    if (!this.ready || !this.ws) return false
    try {
      const body = payload instanceof Uint8Array ? payload : enc.encode(String(payload))
      const t = strBytes(topic)
      const out = new Uint8Array(t.length + body.length)
      out.set(t, 0)
      out.set(body, t.length)
      this.ws.send(packet(0x30, [out]))
      return true
    } catch {
      return false
    }
  }

  close() {
    this.closedByUser = true
    const ws = this.ws
    this._teardown()
    if (ws) {
      try { if (ws.readyState === 1) ws.send(new Uint8Array([0xE0, 0])) } catch { /* 忽略 */ }
      try { ws.close() } catch { /* 忽略 */ }
    }
  }

  _fail(err) {
    const ws = this.ws
    const rej = this._connectReject
    this._connectReject = null
    this._teardown()
    if (ws) { try { ws.close() } catch { /* 忽略 */ } }
    rej?.(err)
  }

  _teardown() {
    this.ready = false
    clearTimeout(this._connectTimer); this._connectTimer = 0
    clearInterval(this._pingTimer); this._pingTimer = 0
    this.ws = null
    this._buf = new Uint8Array(0)
    const rej = this._connectReject
    this._connectReject = null
    this._connectResolve = null
    if (rej) rej(new Error('NET_ERROR'))
  }

  _append(chunk) {
    const next = new Uint8Array(this._buf.length + chunk.length)
    next.set(this._buf, 0)
    next.set(chunk, this._buf.length)
    this._buf = next
  }

  _drain() {
    for (;;) {
      const buf = this._buf
      if (buf.length < 2) return
      let mult = 1, remLen = 0, pos = 1, ok = false
      for (let i = 0; i < 4; i++) {
        if (pos >= buf.length) return // 剩余长度还没收全
        const b = buf[pos++]
        remLen += (b & 127) * mult
        mult *= 128
        if ((b & 128) === 0) { ok = true; break }
      }
      if (!ok) return
      if (buf.length < pos + remLen) return // 包体还没收全
      const pkt = buf.slice(0, pos + remLen)
      this._buf = buf.slice(pos + remLen)
      this._handle(pkt, pos, remLen)
      if (!this.ws) return
    }
  }

  _handle(pkt, pos, remLen) {
    const type = pkt[0] >> 4
    if (type === 2) {
      // CONNACK
      const rc = remLen >= 2 ? pkt[pos + 1] : 1
      if (rc !== 0) { this._fail(new Error('NET_ERROR')); return }
      const res = this._connectResolve
      this._connectResolve = null
      this._connectReject = null
      clearTimeout(this._connectTimer); this._connectTimer = 0
      this.ready = true
      // 心跳：每 20s 发 PINGREQ；45s 没收到任何数据视为链路失效
      this._pingTimer = setInterval(() => {
        if (!this.ws || !this.ready) return
        if (Date.now() - this._lastRx > 45000) {
          const ws = this.ws
          try { ws.close() } catch { /* 忽略 */ }
          return
        }
        try { this.ws.send(new Uint8Array([0xC0, 0])) } catch { /* 忽略 */ }
      }, 20000)
      res?.()
      return
    }
    if (type === 3) {
      // PUBLISH（QoS 0/1/2）
      const qos = (pkt[0] >> 1) & 3
      if (remLen < 2) return
      const tlen = (pkt[pos] << 8) | pkt[pos + 1]
      let off = pos + 2
      if (off + tlen > pos + remLen) return
      const topic = dec.decode(pkt.subarray(off, off + tlen))
      off += tlen
      if (qos > 0) off += 2
      if (off > pos + remLen) return
      const payload = dec.decode(pkt.subarray(off, pos + remLen))
      let msg = null
      try { msg = JSON.parse(payload) } catch { /* 非 JSON 忽略 */ }
      if (msg) this.handlers.onMessage?.(msg, topic)
      return
    }
    // SUBACK(9) / PINGRESP(13) / 其他：无需处理
  }
}
