function makeCtx(size){const grad=()=>({addColorStop(){}});const t={canvas:{width:size,height:size},createLinearGradient:grad,createRadialGradient:grad,createPattern:()=>({}),getImageData:(x,y,w,h)=>({data:new Uint8ClampedArray(Math.max(4,w*h*4))}),putImageData(){},measureText:()=>({width:10}),setTransform(){},save(){},restore(){}};return new Proxy(t,{get(o,k){if(k in o)return o[k];if(typeof k==='string')return o[k]!==undefined?o[k]:()=>{}},set(o,k,v){o[k]=v;return true}})}
globalThis.document={createElement(tag){if(tag==='canvas')return{width:1,height:1,style:{},getContext:()=>makeCtx(256)};return{style:{},appendChild(){},setAttribute(){},addEventListener(){}}},createElementNS(){return{width:1,height:1,style:{},getContext:()=>makeCtx(256)}},body:{appendChild(){},removeChild(){}}}
globalThis.window={innerWidth:1600,innerHeight:900,devicePixelRatio:1,addEventListener(){}}
globalThis.self=globalThis
const THREE=await import('three')
const oceanMod=await import('./src/game/ocean.js')
const scene=new THREE.Scene()
oceanMod.createOcean(scene)
scene.traverse(o=>{
  if(o.isMesh&&o.geometry.type==='SphereGeometry'&&o.material.type==='MeshBasicMaterial')
    console.log('sunMesh pos=',o.position.toArray().map(v=>v.toFixed(0)),'r=',o.geometry.parameters.radius,'visible=',o.visible)
  if(o.isSprite&&Math.abs(o.scale.x-170)<1)
    console.log('sunGlow pos=',o.position.toArray().map(v=>v.toFixed(0)),'visible=',o.visible)
})
