import fs from 'node:fs'
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json()
const page = list.find(t => t.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
let id=0; const pending=new Map(); const reqs=[]; const fails=[]
const call=(m,p={})=>new Promise(res=>{const i=++id;pending.set(i,res);ws.send(JSON.stringify({id:i,method:m,params:p}))})
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
ws.onmessage=ev=>{const m=JSON.parse(ev.data)
  if(m.id&&pending.has(m.id)){pending.get(m.id)(m.result);pending.delete(m.id);return}
  if(m.method==='Network.requestWillBeSent'&&/fbx|glb/i.test(m.params.request.url)) reqs.push(m.params.request.url.replace('https://apps.gamesvibe.app/fantasy-island/_releases/zkS-RDpcIQOK2PohB3Ina/',''))
  if(m.method==='Network.loadingFailed') fails.push(m.params.errorText)
}
const ev=async e=>{const r=await call('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});return r?.result?.value}
ws.onopen=async()=>{
  await call('Page.enable');await call('Runtime.enable');await call('Network.enable')
  await ev("[...document.querySelectorAll('.btn-start')].forEach(b=>b.click())")
  await sleep(35000)
  const s=await ev(`JSON.stringify({hero:!!window.__hero, heroInfo:window.__heroInfo||null, game:!!window.__game})`)
  console.log('[hero]', s)
  console.log('[modelsRequested]', JSON.stringify(reqs.slice(0,8)))
  console.log('[fails]', JSON.stringify(fails.slice(0,5)))
  const shot=await call('Page.captureScreenshot',{format:'png'});fs.writeFileSync('E:/Git/test1/cgtest/vh-ingame.png',Buffer.from(shot.data,'base64'))
  process.exit(0)
}
setTimeout(()=>{console.log('timeout');process.exit(1)},90000)
