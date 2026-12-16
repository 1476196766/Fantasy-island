import fs from 'node:fs'
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json()
const page = list.find(t => t.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
let id=0; const pending=new Map(); const reqs=[]; const fails=[]
const call=(m,p={})=>new Promise(res=>{const i=++id;pending.set(i,res);ws.send(JSON.stringify({id:i,method:m,params:p}))})
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
ws.onmessage=ev=>{const m=JSON.parse(ev.data)
  if(m.id&&pending.has(m.id)){pending.get(m.id)(m.result);pending.delete(m.id);return}
  if(m.method==='Network.requestWillBeSent'&&/fbx/i.test(m.params.request.url)) reqs.push(m.params.request.url.split('/').pop())
  if(m.method==='Network.loadingFinished'&&/fbx/i.test(m.params.request.url||'')) {}
  if(m.method==='Network.loadingFailed') fails.push(m.params.errorText)
}
const ev=async e=>{const r=await call('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});return r?.result?.value}
ws.onopen=async()=>{
  await call('Page.enable');await call('Runtime.enable');await call('Network.enable')
  await call('Page.navigate',{url:'https://apps.gamesvibe.app/fantasy-island/_releases/zkS-RDpcIQOK2PohB3Ina/'})
  await sleep(6000)
  for(let i=0;i<40;i++){
    const st=await ev("(()=>{const m=document.querySelector('.start-scene');if(!m)return 'in';const b=m.querySelector('.btn-start');if(!b)return 'wait';const r=b.getBoundingClientRect();return JSON.stringify({x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)})})()")
    if(st==='in'){console.log('[start] already in');break}
    if(typeof st==='string'&&st.startsWith('{')){const {x,y}=JSON.parse(st)
      await call('Input.dispatchMouseEvent',{type:'mouseMoved',x,y,button:'none'})
      await call('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1})
      await call('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1})
      console.log('[start] clicked at',x,y);break}
    await sleep(500)
  }
  await sleep(30000)
  console.log('[hero]', await ev("JSON.stringify({hero:!!window.__hero, info:window.__heroInfo||null})"))
  console.log('[fbxRequests]', JSON.stringify(reqs))
  console.log('[fails]', JSON.stringify(fails.slice(0,6)))
  const shot=await call('Page.captureScreenshot',{format:'png'});fs.writeFileSync('E:/Git/test1/cgtest/vh-ingame2.png',Buffer.from(shot.data,'base64'))
  process.exit(0)
}
setTimeout(()=>{console.log('timeout');process.exit(1)},120000)
