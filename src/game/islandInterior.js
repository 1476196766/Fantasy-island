import * as T from 'three'
import { Batch, finish, randomSeries } from './islandMesh.js'
import { furnitureModel, gearDisplay } from './furnitureModels.js'
import { FURNITURE, shelfAt } from './market.js'
import { enamel } from './seaBoutique.js'

const {clamp}=T.MathUtils
const ivory=0xffefcb, oak=0xa8592d, gold=0xe8b65c, navy=0x114659, jade=0x279d9c
const X=7,Z=5.5
function architecture(scene,shop) {
  const b=new Batch(),rand=randomSeries(4987), accent=shop?navy:0x296960
  b.box(accent,0,-.32,0,14.4,.48,11.4); b.box(gold,0,-.17,0,14.44,.055,11.44)
  b.box(oak,0,-.065,0,14.15,.11,11.15)
  for(let j=0;j<25;j++) {
    let x=-X
    while(x<X-.01) {
      const w=Math.min(X-x,rand(1.42,3.35))
      b.box([0xe1a268,0xcd8650,0xdd9c64,0xdea36e,0xebaf79][Math.floor(rand(0,5))],x+w/2,-.042,-5.28+j*.44,w-.012,.084,.427)
      x+=w
    }
  }
  for(const s of [-1,1]) {
    b.box(accent,s*6.76,.009,0,.17,.018,10.72);b.box(accent,0,.009,s*5.26,13.68,.018,.17)
    b.box(gold,0,.019,s*5.26,13.65,.011,.044);b.box(gold,s*6.76,.019,0,.044,.011,10.52)
  }
  b.box(accent,0,.023,4.67,2.83,.032,1.21);b.box(gold,0,.042,4.67,2.66,.012,1.09);b.box(accent,0,.051,4.67,2.57,.012,1)
  for(const s of [-1,1])b.box(ivory,s*.184,.065,4.63,.52,.015,.098,0,s*.69)
  b.mount(scene,'柚木拼板与出门地垫',finish('wood'))
  const walls=[]
  for(const [i,[x,z,yaw,w]] of [[0,-Z,0,14],[X,0,-Math.PI/2,11],[0,Z,Math.PI,14],[-X,0,Math.PI/2,11]].entries()) {
    const wall=new T.Group(); wall.position.set(x,0,z);wall.rotation.y=yaw;scene.add(wall); walls.push(wall)
    const p=new Batch()
    p.box(shop?0x81c9cf:0xffdda3,0,1.85,-.1,w,3.7,.2)
    p.box(accent,0,.56,.01,w,1.12,.06)
    for(let j=0;j<w*2;j++)p.box(shop?0x23647b:0x3d8577,-w/2+.25+j*.5,.57,.053,.46,.87,.044)
    for(const y of [.09,1.09,3.57])p.box(ivory,0,y,.057,w,.145,.143)
    p.box(gold,0,3.69,0,w+.09,.096,.32)
    for(const s of [-1,1])p.box(ivory,s*(w/2-.08),1.83,.04,.18,3.67,.17)
    if(i===2) {
      p.box(oak,0,1.54,.11,2.56,3.09,.19)
      for(const s of [-1,1]) {
        p.box(accent,s*.59,1.49,.224,1.12,2.86,.08)
        p.box(0x89deea,s*.59,1.96,.28,.94,1.45,.04)
        p.box(ivory,s*.59,1.96,.309,.04,1.45,.042);p.box(ivory,s*.59,1.96,.31,.94,.05,.042)
        p.oval(gold,s*.15,1.12,.32,.078,.078,.086)
      }
      enamel(wall,'出 口',0,3.19,.25,1.58,.48)
    }
    for(const a of (i===0?[-3.6,3.6]:i===2?[-4.49,4.49]:[0])) {
      if(!shop && i===0 && a>0)continue
      p.box(oak,a,2.11,.057,2.86,2.08,.11);p.box(0x73cff0,a,2.11,.126,2.62,1.89,.043)
      p.box(0x168ba4,a,1.54,.154,2.62,.73,.028)
      for(let j=0;j<6;j++)p.box(ivory,a+Math.sin(j*3.85),1.31+j*.092,.174,.32,.021,.021)
      for(const t of [-1,0,1]){p.box(ivory,a+t*1.29,2.11,.197,.081,2,.087);p.box(ivory,a,2.11+t*.96,.197,2.69,.082,.087)}
      p.box(ivory,a,1.09,.17,2.97,.115,.38)
    }
    p.mount(wall,'护墙板与海景窗',finish())
  }
  return walls
}

function showroom(scene,blocks) {
  const b=new Batch(), low=new Batch()
  const gear=gearDisplay(scene); gear.position.set(-3.42,0,-4.49)
  const side=gear.clone(); side.material=gear.material.clone();side.rotation.y=Math.PI/2;side.position.set(-6.12,0,-.32);scene.add(side)
  blocks.push([-3.42,-4.64,3.04,.72],[-6.2,-.32,.63,3.06],[3.49,-4.6,3.02,.75],[4.73,.07,1.93,2.97])
  for(const [s,title] of [[-1,'渔 具 工 坊'],[1,'海 岛 家 居']]) {
    const x=s*3.46
    enamel(scene,title,x,3.27,-3.92,4.15,.76,0,s<0?'#103e56':'#873e26')
    const sign=new Batch()
    sign.box(navy,x,3.27,-4.02,4.32,.87,.15)
    for(const dx of [-2,2])sign.box(gold,x+dx,2.87,-4.14,.068,.64,.078)
    sign.mount(scene,title+' · 牌架',finish())
    const mx=s<0?x:2.22, width=s<0?1.86:1.08
    low.box(s<0?navy:0xbb5237,mx,.024,2.05,width,.026,1.37)
    for(const dz of [-.55,.55])low.box(ivory,mx,.041,2.05+dz,width-.05,.018,.054)
  }
  // A two-tier shelf of scale samples and a staged lounge on a raised dais.
  b.box(navy,3.49,1.49,-5.03,5.89,2.86,.12)
  for(const x of [.59,2.52,4.45,6.38]) b.box(oak,x,1.45,-4.49,.134,2.9,1.15)
  for(const y of [.14,1.5,2.87]) { b.box(oak,3.49,y,-4.49,5.94,.136,1.15);b.box(gold,3.49,y,-3.9,5.96,.063,.046) }
  b.mount(scene,'家居样品架',finish())
  // Low details cannot cover the avatar. Keep their bounds out of the tall shelf.
  low.box(navy,4.73,.09,.07,3.84,.18,5.9);low.box(gold,4.73,.19,.07,3.86,.057,5.92)
  low.box(ivory,4.73,.234,.07,3.77,.045,5.84)
  low.mount(scene,'展台与分区地垫',finish())
  const sample=(id,x,y,z,scale,yaw=0)=>{
    const m=furnitureModel(id);m.scale.setScalar(scale);m.rotation.y=yaw;m.position.set(x,y,z);scene.add(m)
  }
  for(const [i,id] of ['night','table','desk','wardrobe','books','curtain'].entries()) sample(id,1.55+i%3*1.93,i>2?1.57:.21,-4.45,[.9,.69,.66,.45,.45,.396][i])
  sample('bed',4.4,.26,-1.58,.69);sample('plant',5.99,.26,-1.73,.86)
  sample('rug',4.63,.26,1.43,.79);sample('sofa',5.47,.31,1.37,.77,-Math.PI/2)
  sample('coffee',4,.31,1.38,.76,-Math.PI/2);sample('lamp',3.31,.26,-2.28,.86)
  sample('stool',4.65,.26,-.125,.5);sample('print',3.48,.23,-4.91,.41)
}

export class IslandInterior {
  constructor(kind,aspect,owned=[]) {
    this.kind=kind
    const scene=this.scene=new T.Scene(), shop=kind==='shop'
    scene.background=new T.Color(shop?0x143d51:0x264846)
    this.camera=new T.OrthographicCamera(-10,10,7,-7,.1,80)
    this.yaw=.39;this.pitch=.64;this.scale=1;this.blocks=[];this.items=new Map()
    this.walls=architecture(scene,shop)
    this.sky=new T.HemisphereLight(0xfff6df,0xffdbb9,1.68);scene.add(this.sky)
    const key=new T.DirectionalLight(0xffedce,1.79);key.position.set(-5,10,4);scene.add(key)
    this.lamp=new T.PointLight(0xffb354,0,6,1.6);this.lamp.position.set(5.64,1.7,-3.62);scene.add(this.lamp)
    this.shadow=new T.Mesh(new T.CircleGeometry(.48,32),new T.MeshBasicMaterial({color:0x361907,transparent:true,opacity:.26,depthWrite:false}))
    this.shadow.rotation.x=-Math.PI/2;scene.add(this.shadow)
    if(shop) {
      const start=scene.children.length
      showroom(scene,this.blocks)
      this.occluders=scene.children.slice(start).filter(m=>{
        if(!m.isMesh)return false
        m.geometry.computeBoundingBox()
        return m.geometry.boundingBox.max.y*m.scale.y+m.position.y>1.07
      })
    } else this.syncFurniture(owned)
    this.resize(aspect)
    this.ray=new T.Ray();this.box=new T.Box3();this.hit=new T.Vector3()
  }
  syncFurniture(owned, playerPosition = null) {
    if(this.kind!=='home')return
    this.blocks=[]
    for(const f of FURNITURE) {
      if(!owned.includes(f.id)) {
        const old=this.items.get(f.id)
        if(old){old.removeFromParent();old.geometry.dispose();old.material.dispose();this.items.delete(f.id)}
        continue
      }
      if(!this.items.has(f.id)) {
        const m=furnitureModel(f.id)
        this.items.set(f.id,m)
        const onWall=f.id==='print'||f.id==='curtain'
        const parent=onWall?this.walls[0]:this.scene
        parent.add(m)
        m.position.set(f.x,0,f.z-parent.position.z);m.rotation.y=f.yaw
      }
      if(f.id==='stool') for(const s of [-1,1])this.blocks.push([f.x+1.81*s,f.z,.44,.44])
      else if(f.hw) this.blocks.push([f.x,f.z,...(Math.abs(Math.sin(f.yaw))>.5?[f.hd,f.hw]:[f.hw,f.hd])])
    }
    this.lamp.intensity=this.items.has('lamp')?8:0
    this.occluders=Array.from(this.items.values()).filter(m=>m.parent===this.scene && m.name!=='furniture:rug')
    if(playerPosition && !this.isFree(playerPosition.x,playerPosition.z)) this.relocate(playerPosition)
  }
  isFree(x,z) {
    return Math.abs(x)<=6.54 && Math.abs(z)<=5.03 &&
      !this.blocks.some(([a,b,w,d])=>Math.abs(x-a)<w+.29 && Math.abs(z-b)<d+.29)
  }
  // A delivery can arrive while the other player is standing under it. Only
  // consider positions connected to the door, not gaps behind the furniture.
  relocate(p) {
    const queue=[[0,32]], seen=new Set([32])
    let best=Infinity, bx=0, bz=3.97
    for(let i=0;i<queue.length;i++) {
      const [u,v]=queue[i], x=u/8, z=v/8
      const distance=(p.x-x)**2+(p.z-z)**2
      if(distance<best){best=distance;bx=x;bz=z}
      for(const [a,b] of [[u-1,v],[u+1,v],[u,v-1],[u,v+1]]) {
        const key=a*128+b
        if(seen.has(key))continue
        seen.add(key)
        if(this.isFree(a/8,b/8))queue.push([a,b])
      }
    }
    p.x=bx;p.z=bz
  }
  resize(aspect) {
    this.aspect=aspect
    const h=Math.max(7.54,9.72/aspect)/this.scale
    Object.assign(this.camera,{left:-h*aspect,right:h*aspect,top:h,bottom:-h});this.camera.updateProjectionMatrix()
  }
  drag(dx,dy){this.yaw-=dx*.007;this.pitch=clamp(this.pitch+dy*.004,.43,1.14)}
  zoom(d){this.scale=clamp(this.scale*Math.exp(-d*.0011),.84,2.75);this.resize(this.aspect)}
  useSpots() {
    if(this.kind!=='home')return []
    const spots=[], byId=id=>FURNITURE.find(f=>f.id===id)
    const local=(f,lx,lz)=>{
      const c=Math.cos(f.yaw||0),s=Math.sin(f.yaw||0)
      return {x:f.x+lx*c+lz*s,z:f.z-lx*s+lz*c}
    }
    if(this.items.has('sofa')) {
      const f=byId('sofa')
      for(const [i,lx] of [[0,-1],[1,0],[2,1]]) {
        const w=local(f,lx,.16)
        spots.push({act:'sit',aid:'sofa',slot:i,x:w.x,y:.70,z:w.z,yaw:f.yaw||0,label:'坐到沙发上'})
      }
    }
    if(this.items.has('stool')) {
      const f=byId('stool')
      for(const s of [-1,1]) {
        const w=local(f,s*1.81,0)
        spots.push({act:'sit',aid:'stool',slot:s<0?0:1,x:w.x,y:.57,z:w.z,yaw:(f.yaw||0)+(s<0?Math.PI/2:-Math.PI/2),label:'坐到餐椅上'})
      }
    }
    if(this.items.has('bed')) {
      const f=byId('bed')
      for(const [i,lx] of [[0,-.62],[1,.62]]) {
        const w=local(f,lx,-.02)
        spots.push({act:'lie',aid:'bed',slot:i,x:w.x,y:1.34,z:w.z,yaw:f.yaw||0,label:'躺在床上睡觉'})
      }
    }
    return spots
  }
  spotFor(act,aid,slot) {
    return this.useSpots().find(s=>s.act===act&&s.aid===aid&&s.slot===(slot|0))||null
  }
  /** 站在家具附近时可用的最近空位；remote 是好友正在占用的位子（双人床两侧可同时躺） */
  useSpotAt(p,remote=null) {
    if(this.kind!=='home'||!p)return null
    let best=null,bd=Infinity
    for(const s of this.useSpots()) {
      if(remote&&remote.act===s.act&&remote.aid===s.aid&&(remote.slot|0)===s.slot)continue
      const d=Math.hypot(p.x-s.x,p.z-s.z), reach=s.act==='lie'?2.45:1.5
      if(d<=reach&&d<bd){bd=d;best=s}
    }
    return best
  }
  interactionAt(p) {
    const a=shelfAt(p.x,p.z)
    return this.kind==='shop'||a==='exit'?a:''
  }
  walk(boat,keys,dt) {
    const p=boat.player.position,c=Math.cos(this.yaw),s=Math.sin(this.yaw)
    const u=+keys.has('d')-keys.has('a'), v=+keys.has('s')-keys.has('w')
    const dx=c*u+s*v,dz=c*v-s*u,len=Math.hypot(dx,dz), sprint=keys.has('shift')
    const step=(sprint?5.6:3.45)*Math.min(dt,.05)/(len||1)
    const x=clamp(p.x+dx*step,-6.54,6.54),z=clamp(p.z+dz*step,-5.03,5.03)
    if(this.isFree(x,p.z))p.x=x
    if(this.isFree(p.x,z))p.z=z
    if(len){const a=Math.atan2(dx,dz)-boat.player.rotation.y;boat.player.rotation.y+=Math.atan2(Math.sin(a),Math.cos(a))*Math.min(1,dt*13)}
    boat.setRun?.(!!len,sprint?1.4:1)
  }
  frame(p,night=false) {
    const sx=Math.sin(this.yaw),sz=Math.cos(this.yaw),d=26*Math.cos(this.pitch),follow=clamp((this.scale-1)*1.45,0,1)
    const x=p.x*follow,z=p.z*follow,cam=this.camera
    cam.position.set(x+sx*d,1.22+26*Math.sin(this.pitch),z+sz*d);cam.lookAt(x,1.22,z)
    const [north,east,south,west]=this.walls
    if(Math.abs(sz)>.012 || north.visible===south.visible) {north.visible=sz>=0;south.visible=!north.visible}
    if(Math.abs(sx)>.012 || east.visible===west.visible) {west.visible=sx>=0;east.visible=!west.visible}
    this.sky.intensity=night?1.04:1.68
    this.shadow.position.set(p.x,.076,p.z)
    // Fade only the foreground prop between the avatar and the orthographic eye.
    this.ray.origin.set(p.x,1.07,p.z);this.ray.direction.set(sx*d,26*Math.sin(this.pitch),sz*d).normalize()
    for(const m of this.occluders) {
      if(!m.geometry.boundingBox)m.geometry.computeBoundingBox()
      m.updateMatrixWorld();this.box.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld)
      const fade=!!this.ray.intersectBox(this.box,this.hit)
      if(fade!==m.material.transparent){m.material.transparent=fade;m.material.opacity=fade?.22:1;m.material.depthWrite=!fade;m.material.needsUpdate=true}
    }
  }
  dispose(){
    const geometries=new Set(),materials=new Set()
    this.scene.traverse(o=>{if(o.geometry)geometries.add(o.geometry);if(o.material)materials.add(o.material)})
    geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());this.scene.clear()
  }
}
