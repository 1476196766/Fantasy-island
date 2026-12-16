const list = await (await fetch('http://127.0.0.1:9222/json/list')).json()
const page = list.find(t => t.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
let id=0; const pending=new Map()
const call=(m,p={})=>new Promise(res=>{const i=++id;pending.set(i,res);ws.send(JSON.stringify({id:i,method:m,params:p}))})
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m.result);pending.delete(m.id)}}
const ev=async e=>{const r=await call('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});return r?.result?.value}
const shot=async f=>{const s=await call('Page.captureScreenshot',{format:'png'});(await import('node:fs')).writeFileSync(f,Buffer.from(s.data,'base64'))}
ws.onopen=async()=>{
  await call('Page.enable');await call('Runtime.enable')
  await call('Page.navigate',{url:'https://apps.gamesvibe.app/fantasy-island/_releases/zkS-RDpcIQOK2PohB3Ina/'})
  await sleep(5000)
  console.log('[text]', String(await ev("document.body.innerText.slice(0,300)")).replace(/\n/g,' | '))
  console.log('[btns]', await ev("JSON.stringify([...document.querySelectorAll('button,.btn,.btn-start')].slice(0,12).map(b=>b.className+' :: '+b.textContent.trim().slice(0,20)))"))
  await shot('E:/Git/test1/cgtest/vh-start.png')
  process.exit(0)
}
setTimeout(()=>{console.log('timeout');process.exit(1)},60000)
