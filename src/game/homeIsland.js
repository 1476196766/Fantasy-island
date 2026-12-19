import * as T from 'three'
import { Batch, finish, tau, instances, randomSeries } from './islandMesh.js'
import { createCoralVilla, VILLA } from './coralVilla.js'
import { plantGarden } from './islandGarden.js'
import { shoreCrabs } from './shoreCrabs.js'
import { makeSeagrassGeo } from './flora.js'

export const HOME = { x:-118, z:-34, beachRadius:36 }
const yard = { half:10.76, front:-10.6, back:16.87, gate:1.7 }
const shoreline = a => 35.8+.51*Math.sin(5*a)+.33*Math.sin(3*a)
const ground = (x,z) => {
  const r=Math.hypot(x,z-2), a=Math.atan2(z-2,x)
  const edge=21.7+.66*Math.cos(5*a)+.52*Math.sin(3*a)
  const shore=shoreline(Math.atan2(z,x))
  return .163+.137*(1-T.MathUtils.smoothstep(r,edge-1.6,edge))
    -.39*T.MathUtils.smoothstep(Math.hypot(x,z),shore-.21,shore+1.23)
}
function terrain(parent,sandTexture) {
  const rand=randomSeries(9527), n=128, rows=52
  // One continuous indexed surface, no gap between the lawn and the sand.
  const xyz=[],rgb=[],uv=[],indices=[]
  for(let i=0;i<=rows;i++) for(let j=0;j<n;j++) {
    const a=tau*j/n,r=i*.72,x=Math.cos(a)*r,z=Math.sin(a)*r
    const shore=shoreline(a)
    const wet=T.MathUtils.smoothstep(r,shore-2.45,shore)
    const y=ground(x,z)
    const green=T.MathUtils.smoothstep(y,.166,.294)
    const patch=.5+.3*Math.cos(.64*x)*Math.sin(.64*z)+rand(-.16,.16)
    const c=new T.Color(0xfff9f2).lerp(new T.Color(0xbb9e77),wet)
    const lawn=new T.Color(0x56aa4f).lerp(new T.Color(0xb9ed6c),patch)
    c.lerp(lawn,green).multiplyScalar(1-.24*Math.exp(-(Math.max(0,Math.abs(x)-8.95)**2/2+Math.max(0,Math.abs(z-VILLA.z)-5.8)**2/1.6)))
    xyz.push(x,y,z);rgb.push(c.r,c.g,c.b);uv.push(.5+x/72,.5+z/72)
    if(i>0) {
      const p=i*n+j,q=i*n+(j+1)%n
      indices.push(p-n,q,p)
      if(i>1) indices.push(p-n,q-n,q)
    }
  }
  const geo=new T.BufferGeometry()
  for(const [name,data,size] of [['position',xyz,3],['color',rgb,3],['uv',uv,2]]) geo.setAttribute(name,new T.Float32BufferAttribute(data,size))
  geo.setIndex(indices); geo.computeVertexNormals()
  const mat=finish('sand',{roughness:.96,map:sandTexture||null})
  // Sand is unique to the home island; release its canvas when the scene is torn down.
  if(sandTexture) mat.addEventListener('dispose',()=>sandTexture.dispose())
  const mesh=new T.Mesh(geo,mat);mesh.name='Coral Bay · shoreline';mesh.receiveShadow=true;parent.add(mesh)
}

function fence(parent) {
  const pickets = new Batch(), lights = new Batch(), white=0xfffaeb, brass=0xd79842, dark=0x284944
  const paint=finish('wood'), glow=finish('grain',{emissive:0xffb34e})
  const tip=new T.ConeGeometry(.15,.16,4,1,false,Math.PI/4)
  const {half,front,back,gate}=yard
  function run(x,z,len,yaw) {
    pickets.at(x,.3,z,yaw)
    for (const y of [.39,.99]) pickets.box(0xe4ddc9,len/2,y,.052,len,.117,.11)
    const pieces=Math.ceil(len/.34)
    for(let i=0;i<pieces;i++) {
      const u=(i+.5)*len/pieces, h=1.12+.05*Math.cos(u*2.15)
      pickets.box(white,u,h/2+.088,-.03,.207,h,.085)
      pickets.part(tip,white,u,h+.164,-.03,1,1,.41)
    }
    const posts=Math.ceil(len/3.5)
    for(let j=1;j<posts;j++) post(j*len/posts,0)
  }
  function post(x,z) {
    pickets.box(white,x,.765,z,.28,1.53,.28)
    pickets.box(0xe4d3b4,x,1.48,z,.36,.086,.36)
    pickets.part(tip,white,x,1.625,z,1.79,1.26,1.79)
  }
  run(-half,front,half-gate,0); run(gate,front,half-gate,0); run(-half,back,2*half,0)
  for(const s of [-1,1]) run(s*half,front,back-front,-Math.PI/2)
  pickets.at(0,.3,0)
  const pivots=[]
  for(const s of [-1,1]) {
    for(const z of [front,back]) post(s*half,z)
    const x=s*gate, pivot=new T.Group(), panel=new Batch()
    pivot.position.set(x,.3,front);parent.add(pivot);pivots.push(pivot)
    for(const y of [.31,1.14]) panel.box(white,-x*.5,y,0,gate-.04,.126,.112)
    for(let j=1;j<=6;j++) {
      const u=j/6.5
      panel.box(white,-x*u,.76,0,.159,1.05,.082)
    }
    panel.rod(0xe5d5ae,[0,.33,-.073],[-x*.94,1.12,-.073],.049)
    panel.oval(brass,-x*.884,.95,-.1,.089,.089,.076)
    panel.mount(pivot,'Courtyard · gate',paint)
    pickets.box(white,x,.94,front,.37,1.88,.37)
    for(const y of [.17,1.73,1.86]) pickets.box(y===1.73?brass:white,x,y,front,.46,.115,.46)
    lights.box(0xffebad,x,2.50,front,.338,.49,.338)
    for(const i of [-1,1]) for(const j of [-1,1]) pickets.box(dark,x+i*.17,2.2,front+j*.17,.036,.53,.036)
    pickets.box(dark,x,1.94,front,.44,.067,.44)
    pickets.part(tip,dark,x,2.59,front,2.86,1.62,2.86)
    pickets.oval(brass,x,2.77,front,.077,.096,.077)
  }
  pickets.mount(parent,'Pearl picket fence',paint);lights.mount(parent,'Gate lights',glow)
  return (open,k)=>{pivots[0].rotation.y=open*1.45;pivots[1].rotation.y=-open*1.45;glow.emissiveIntensity=.1+k*2.15}
}

// Keep the nearshore scattering alongside the existing offshore reef in ocean.js.
function shallows(parent) {
  const rand=randomSeries(762), b=new Batch()
  const colors=[0xff7ab6,0xff9f68,0xffd166,0x7ce0c3,0x8ea6ff,0xc98bff,0xff6b6b]
  // Preserve the original 3–6 branched corals, per-branch tints and emissive grasses.
  for(let i=0;i<52;i++) {
    const a=rand(0,tau), r=rand(38,58), scale=rand(.9,1.9)
    b.at(r*Math.cos(a),-rand(.3,1.7),r*Math.sin(a),rand(0,tau))
    const base=new T.Color(colors[Math.floor(rand(0,colors.length))])
    const tint=()=>base.clone().offsetHSL(rand(-.04,.04),0,rand(-.05,.09))
    const count=Math.round(rand(3,6))
    for(let j=0;j<count;j++) {
      const h=rand(.5,1.25)
      b.part(new T.CylinderGeometry(.05,.13,h,5),tint(),rand(-.26,.26)*scale,h*scale/2,rand(-.26,.26)*scale,scale,scale,scale)
    }
    const radius=rand(.32,.55)*scale
    b.oval(tint(),0,.26*scale,0,radius,radius,radius,true)
  }
  b.mount(parent,'Shallows · coral',finish('coral',{roughness:.6,emissive:0xffffff,emissiveIntensity:.16,flatShading:true}))
  const weed=makeSeagrassGeo(6,.9), palette=[0x57c98a,0x7ad6a4,0x4fb37c,0xa8e06a,0x6fd0c0]
  const beds=palette.map(()=>[])
  for(let i=0;i<76;i++) {
    const a=rand(0,tau),r=rand(37.5,52)
    beds[i%5].push([r*Math.cos(a),-rand(.4,1.5),r*Math.sin(a),rand(0,tau),rand(.9,1.7)])
  }
  beds.forEach((poses,i)=>instances(parent,'Shallows · eelgrass',weed,finish('plant',{
    side:T.DoubleSide,emissive:palette[i],emissiveIntensity:.25
  }),poses))
}

export function createHomeIsland(opts={}) {
  const group=new T.Group(), target=opts.toward||{x:0,z:120}
  group.position.set(HOME.x,0,HOME.z);group.rotation.y=Math.atan2(HOME.x-target.x,HOME.z-target.z)
  const c=Math.cos(group.rotation.y), s=Math.sin(group.rotation.y)
  function toLocal(x,z) { const a=x-HOME.x,b=z-HOME.z;return {x:a*c-b*s,z:a*s+b*c} }
  function toWorld(x,z) { return {x:HOME.x+x*c+z*s,z:HOME.z-x*s+z*c} }
  terrain(group,opts.sandTexture)
  const flowers=[],villa=createCoralVilla(flowers)
  villa.group.position.set(0,.30,VILLA.z);group.add(villa.group)
  const gate=fence(group), garden=plantGarden(group,ground,flowers)
  const animateCrabs=shoreCrabs(group,ground,garden.clearings)
  shallows(group)
  const {half,front,back}=yard
  const yardWalls=[{axis:'z',at:front,from:-half,to:half,gate:true},{axis:'z',at:back,from:-half,to:half},
    ...[-half,half].map(at=>({axis:'x',at,from:front,to:back}))]
  function isInsideWalls(x,z) {
    const l=toLocal(x,z)
    return Math.abs(l.x)<half && l.z>front && l.z<back
  }
  function groundY(x,z) {
    const l=toLocal(x,z)
    if(Math.hypot(l.x,l.z)>HOME.beachRadius+2) return null
    if(l.z>=-.2 && l.z<2.22) {
      const i=Math.min(3,Math.floor((l.z+.2)/.39))
      if(Math.abs(l.x)<2.68-i*.12) return .30+.13*(i+1)
    }
    return ground(l.x,l.z)
  }
  const obstacles=[...garden.clearings,{x:-2.22,z:.97,r:.49},{x:2.22,z:.97,r:.49}]
  function pushOut(p) {
    for(const o of obstacles) {
      const dx=p.x-o.x,dz=p.z-o.z,dist=dx*dx+dz*dz
      if(dist>=o.r*o.r) continue
      if(dist<1e-8) p.x=o.x+o.r
      else {const k=o.r/Math.sqrt(dist);p.x=o.x+dx*k;p.z=o.z+dz*k}
    }
  }
  let locked=false,open=0
  function update(dt,player,k,cam,time=0) {
    const distance=cam?Math.hypot(cam.x-HOME.x,cam.z-HOME.z):0
    const p=player&&toLocal(player.x,player.z)
    const near=!!p&&!locked&&Math.hypot(p.x,p.z-front)<6.5
    open+=((near?1:0)-open)*Math.min(1,dt*(locked?8:3.2))
    gate(open,k);villa.setNight(k);garden.lod(distance,time);animateCrabs(dt,time,distance)
    if(distance>67) villa.close.visible=false
    else if(distance<61) villa.close.visible=true
  }
  return {group,center:{x:HOME.x,z:HOME.z},radius:HOME.beachRadius,villa,
    houseBoxLocal:{...VILLA,hw:VILLA.hw+.47,hd:VILLA.hd+.49},houseWorld:toWorld(0,VILLA.z),
    gateLocal:{x:0,z:front},doorLocal:{x:0,z:1.32},yardWalls,toLocal,toWorld,groundY,pushOut,
    update,isInsideWalls,isInsideYard:isInsideWalls,setGateLocked(v){locked=!!v},
    canCrossGate(x){
      const clearance=yard.gate*(1-Math.cos(open*1.45))-.26
      return !locked && Math.abs(x)<Math.min(yard.gate-.47,clearance)
    },
    get gateLocked(){return locked},get gateOpen(){return open}}
}
