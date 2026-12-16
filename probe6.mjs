import fs from 'node:fs'
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json()
const page = list.find(t => t.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
let id=0; const pending=new Map(); const logs=[]
const call=(m,p={})=>new Promise(res=>{const i=++id;pending.set(i,res);ws.send(JSON.stringify({id:i,method:m,params:p}))})
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
ws.onmessage=ev=>{
  let m; try{ m=JSON.parse(ev.data) }catch{ return }
  if(m.id&&pending.has(m.id)){ const f=pending.get(m.id); pending.delete(m.id); f(m.result??m.error); return }
  try{
    if(m.method==='Runtime.consoleAPICalled'){ const s=m.params.args.map(a=>String(a.value??a.description??'')).join(' ').slice(0,200); if(!/toNonIndexed|AudioContext|Fullscreen/.test(s)) logs.push(m.params.type+': '+s) }
    if(m.method==='Log.entryAdded'){ const e=m.params.entry; if(e.level==='error') logs.push('LOGERR: '+String(e.text).slice(0,200)) }
    if(m.method==='Runtime.exceptionThrown'){ logs.push('EXC: '+String(m.params.exceptionDetails?.exception?.description||'').slice(0,200)) }
    if(m.method==='Network.loadingFailed'){ logs.push('NETFAIL: '+m.params.type+' '+m.params.errorText) }
  }catch(e){}
}
const ev=async e=>{const r=await call('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});return r?.result?.value}
ws.onopen=async()=>{
  await call('Page.enable');await call('Runtime.enable');await call('Network.enable');await call('Log.enable')
  await call('Page.navigate',{url:'https://apps.gamesvibe.app/fantasy-island/_releases/zkS-RDpcIQOK2PohB3Ina/'})
  await sleep(7000)
  const rect=await ev("(()=>{const b=document.querySelector('.btn-start');if(!b)return null;const r=b.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()")
  console.log('[btn]', rect)
  if(rect){ const {x,y}=JSON.parse(rect)
    await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:Math.round(x),y:Math.round(y),button:'none'})
    await call('Input.dispatchMouseEvent',{type:'mousePressed',x:Math.round(x),y:Math.round(y),button:'left',clickCount:1})
    await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:Math.round(x),y:Math.round(y),button:'left',clickCount:1})
  }
  await sleep(22000)
  console.log('[hero]', await ev("JSON.stringify({hero:!!window.__hero,info:window.__heroInfo||null,boat:!!(window.__game&&window.__game.boat)})"))
  console.log('[res]', await ev("JSON.stringify(performance.getEntriesByType('resource').filter(r=>/fbx|models/i.test(r.name)).map(r=>r.name.split('/').pop()+' '+Math.round(r.duration)+'ms '+r.transferSize))"))
  console.log('[logs]', JSON.stringify(logs.slice(0,12),null,1))
  process.exit(0)
}
setTimeout(()=>{console.log('timeout');process.exit(1)},120000)
