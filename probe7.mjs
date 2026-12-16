const list = await (await fetch('http://127.0.0.1:9222/json/list')).json()
const page = list.find(t => t.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
let id=0; const pending=new Map()
const call=(m,p={})=>new Promise(res=>{const i=++id;pending.set(i,res);ws.send(JSON.stringify({id:i,method:m,params:p}))})
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
ws.onmessage=ev=>{let m;try{m=JSON.parse(ev.data)}catch{return};if(m.id&&pending.has(m.id)){const f=pending.get(m.id);pending.delete(m.id);f(m.result??m.error)}}
const ev=async e=>{const r=await call('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});return r?.result?.value ?? JSON.stringify(r?.exceptionDetails?.exception?.description||'')}
ws.onopen=async()=>{
  await call('Page.enable');await call('Runtime.enable')
  await call('Page.navigate',{url:'https://apps.gamesvibe.app/fantasy-island/_releases/zkS-RDpcIQOK2PohB3Ina/'})
  await sleep(7000)
  const r=await ev("(()=>{const b=document.querySelector('.btn-start');if(!b)return null;const x=b.getBoundingClientRect();return JSON.stringify({x:x.x+x.width/2,y:x.y+x.height/2})})()")
  if(r){const{x,y}=JSON.parse(r);for(const t of ['mousePressed','mouseReleased'])await call('Input.dispatchMouseEvent',{type:t,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1})}
  await sleep(9000)
  console.log('[boat]', await ev("JSON.stringify({boat:!!window.__game?.boat, isHeroReady: window.__game?.boat?.isHeroReady?.(), keys:Object.keys(window.__game?.boat||{}).slice(0,12)})"))
  console.log('[heroVars]', await ev("JSON.stringify({hero:!!window.__hero, info:!!window.__heroInfo})"))
  console.log('[fetchTest]', await ev("(async()=>{try{const r=await fetch('./models/Running.fbx',{headers:{Range:'bytes=0-63'}});return 'status='+r.status+' len='+(await r.arrayBuffer()).byteLength}catch(e){return 'ERR '+e.message}})()"))
  process.exit(0)
}
setTimeout(()=>{console.log('timeout');process.exit(1)},90000)
