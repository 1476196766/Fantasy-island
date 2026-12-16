const list = await (await fetch('http://127.0.0.1:9222/json/list')).json()
const page = list.find(t => t.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
let id = 0; const pending = new Map()
const call = (m, p = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })) })
const logs = []
ws.onmessage = ev => {
  const m = JSON.parse(ev.data)
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); return }
  if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + (m.params.exceptionDetails?.exception?.description || '').slice(0, 200))
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') logs.push('ERR ' + m.params.entry.text.slice(0, 160))
  if (m.method === 'Network.loadingFailed' && !/aborted/.test(m.params.errorText)) logs.push('NET ' + m.params.type + ' ' + m.params.errorText)
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
const ev = async (expr) => { const r = await call('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r?.result?.value }
ws.onopen = async () => {
  await call('Page.enable'); await call('Runtime.enable'); await call('Network.enable'); await call('Log.enable')
  await sleep(3000)
  await ev("(()=>{const b=document.querySelector('.btn-start')||document.querySelector('.start-scene .btn');if(b)b.click();return 1})()")
  await sleep(25000)
  const s = await ev(`JSON.stringify({hero: !!window.__hero, info: window.__heroInfo||null, game: !!window.__game, modelLoading: performance.getEntriesByType('resource').filter(r=>/Running\\.fbx/.test(r.name)).map(r=>({ms:Math.round(r.duration),size:r.transferSize}))})`)
  console.log('[state]', s)
  console.log('[logs]', JSON.stringify(logs.slice(0,10), null, 1))
  process.exit(0)
}
setTimeout(()=>{console.log('timeout');process.exit(1)}, 90000)
