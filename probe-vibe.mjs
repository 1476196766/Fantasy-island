import fs from 'node:fs'
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json()
const page = list.find(t => t.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
let id = 0; const pending = new Map()
const call = (m, p = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })) })
ws.onmessage = ev => {
  const m = JSON.parse(ev.data)
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); return }
  if (m.method === 'Runtime.consoleAPICalled') {
    const t = m.params.type; const args = m.params.args.map(a => a.value ?? a.description ?? '').join(' ')
    console.log(`[console.${t}]`, String(args).slice(0, 300))
  }
  if (m.method === 'Runtime.exceptionThrown') {
    console.log('[exception]', String(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text).slice(0, 400))
  }
  if (m.method === 'Log.entryAdded') {
    const e = m.params.entry
    if (e.level === 'error' || e.level === 'warning') console.log(`[log.${e.level}]`, String(e.text).slice(0, 300), e.url || '')
  }
  if (m.method === 'Network.loadingFailed') {
    console.log('[net-fail]', m.params.type, m.params.errorText, m.params.blockedReason || '')
  }
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
ws.onopen = async () => {
  await call('Page.enable'); await call('Runtime.enable'); await call('Network.enable'); await call('Log.enable')
  await call('Page.navigate', { url: 'https://gamesvibe.app/play/uaurcfabBI-qxOTPWyNB4' })
  await sleep(4000)
  // 点击开始按钮（可能在 iframe 内）：遍历所有 frame 找 .btn-start
  const r = await call('Runtime.evaluate', { expression: `(()=>{const fr=[...document.querySelectorAll('iframe')].map(f=>f.src);return JSON.stringify({frames:fr})})()`, returnByValue: true })
  console.log('[frames]', r?.result?.value)
  await sleep(30000)
  const st = await call('Runtime.evaluate', { expression: `(()=>{const g=window.__game;const ifr=document.querySelector('iframe');return JSON.stringify({hasGame:!!g, iframe:ifr?ifr.src:null})})()`, returnByValue: true })
  console.log('[state]', st?.result?.value)
  process.exit(0)
}
setTimeout(() => { console.log('hard timeout'); process.exit(1) }, 90000)
