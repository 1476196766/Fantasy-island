import fs from 'node:fs'
class FakeImage {
  constructor(){ this.style={}; this.width=1; this.height=1; this._h={} }
  addEventListener(t,cb){ (this._h[t] ||= []).push(cb); if(t==='load') setTimeout(()=>cb(),0) }
  removeEventListener(t,cb){ const a=this._h[t]||[]; const i=a.indexOf(cb); if(i>=0)a.splice(i,1) }
  set src(v){ this._src=v; setTimeout(()=>{ (this._h.load||[]).forEach(cb=>cb()) },0) }
  get src(){ return this._src }
}
globalThis.Image = FakeImage
class FakeFileReader {
  readAsArrayBuffer(blob){ blob.arrayBuffer().then(b => { this.result = b; if (this.onloadend) this.onloadend({ target: this }) }) }
  readAsDataURL(blob){ blob.arrayBuffer().then(b => { this.result = 'data:application/octet-stream;base64,' + Buffer.from(b).toString('base64'); if (this.onloadend) this.onloadend({ target: this }) }) }
}
globalThis.FileReader = FakeFileReader
globalThis.document = { createElementNS: (ns,name) => name==='img' ? new FakeImage() : { style:{}, setAttribute(){}, getContext:()=>null, width:1, height:1 } }
import * as THREE from 'three'
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'

const buf = fs.readFileSync('dist/models/Running.fbx')
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
const obj = new FBXLoader().parse(ab, './models/')

// 贴图不走 GLB：游戏里统一用 models/Textures/hero_basecolor.jpg 覆盖
obj.traverse(o => {
  if (!o.isMesh || !o.material) return
  for (const m of (Array.isArray(o.material) ? o.material : [o.material])) {
    m.map = null; m.emissiveMap = null; m.normalMap = null; m.roughnessMap = null; m.metalnessMap = null
    m.needsUpdate = true
  }
})

const clips = obj.animations
const out = await new Promise((res, rej) => new GLTFExporter().parse(obj, res, rej, {
  binary: true, animations: clips, onlyVisible: true, trs: false,
}))
const b = Buffer.from(out)
fs.writeFileSync('dist/models/Running.glb', b)
console.log('glb bytes', b.length, 'clips', clips.map(c=>c.name+' '+c.duration.toFixed(2)))
