import fs from 'node:fs'
class FakeImage {
  constructor(){ this.style={}; this.width=1; this.height=1; this._h={} }
  addEventListener(t,cb){ (this._h[t] ||= []).push(cb); if(t==='load') setTimeout(()=>cb(),0) }
  removeEventListener(t,cb){ const a=this._h[t]||[]; const i=a.indexOf(cb); if(i>=0)a.splice(i,1) }
  set src(v){ this._src=v; setTimeout(()=>{ (this._h.load||[]).forEach(cb=>cb()) },0) }
  get src(){ return this._src }
}
globalThis.Image = FakeImage
globalThis.document = { createElementNS: (ns,name) => name==='img' ? new FakeImage() : { style: {}, setAttribute(){}, getContext: () => null, width:1, height:1 } }

import * as THREE from 'three'
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'
const buf = fs.readFileSync('dist/models/Running.fbx')
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
const loader = new FBXLoader()
// 绕过 FileLoader 网络，直接走 parse
const obj = loader.parse(ab, './models/')
let tris = 0, meshes = 0, skinned = 0, bones = 0
obj.traverse(o => { if (o.isMesh) { meshes++; if (o.isSkinnedMesh) skinned++; const g = o.geometry; if (g?.index) tris += g.index.count/3; else if (g?.attributes?.position) tris += g.attributes.position.count/3 } if (o.isBone) bones++ })
console.log(JSON.stringify({ meshes, skinned, bones, tris: Math.round(tris), clips: obj.animations.map(a => ({ n: a.name, dur: +a.duration.toFixed(2), tracks: a.tracks.length })) }, null, 1))
