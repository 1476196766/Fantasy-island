import * as T from 'three'
import { Batch, finish, instances, randomSeries, tau } from './islandMesh.js'
import { VILLA } from './coralVilla.js'

// Four-armed, rounded cushion stars with tapering ridges and pale tubercles.
export function crossStar() {
  const b = new Batch()
  for(let arm=0;arm<4;arm++) {
    b.at(0,0,0,arm*Math.PI/2)
    const rows=[[.14,.14,.135],[.29,.105,.105],[.48,.071,.069],[.582,.035,.04],[.6,.003,.024]]
    let prev
    for(const [z,w,h] of rows) {
      const row=[[-w,0,z],[-w*.86,h*.6,z],[0,h,z],[w*.86,h*.6,z],[w,0,z]]
      if(prev) for(let i=0;i<4;i++) {
        const dark=i===0||i===3
        b.face(dark?0xddaa94:0xffefe2,prev[i],row[i],row[i+1],prev[i+1])
      }
      prev=row
    }
    b.face(0xffefe2,[-.14,.084,.14],[0,.156,0],[0,.135,.14])
    b.face(0xffefe2,[0,.135,.14],[0,.156,0],[.14,.084,.14])
    for(let i=0;i<5;i++) {
      const z=.088+i*.098,r=.028-i*.0021
      b.oval(new T.Color(1.25,2.7,3.2),0,.164-.21*z,z,r,r*.8,r,true)
    }
  }
  return b.geometry()
}

// Shaped, cupped petals with a warm throat. Vertex colour and instance tint are multiplied.
function flower(count) {
  const b=new Batch()
  for(let j=0;j<count;j++) {
    b.at(0,0,0,tau*j/count)
    const throat=[0,0,.008], l=[-.088,.042,.131], r=[.088,.042,.131], m=[0,.03,.125]
    const tip=[0,.085,.225], tl=[-.068,.075,.204], tr=[.068,.07,.204]
    b.face([0xff8a63,0xffe8e0,0xffd6bd],throat,l,m)
    b.face([0xff8a63,0xffd6bd,0xffe8e0],throat,m,r)
    b.face(0xfff5e6,m,l,tl,tip); b.face(0xffffff,m,tip,tr,r)
  }
  return b.geometry()
}
function leaves() {
  const b=new Batch()
  for(let i=0;i<8;i++) {
    b.at(0,0,0,2.4*i)
    const h=.4+.095*(i%3), z=.47-.04*(i%4)
    const root=[0,0,0], heart=[0,h,z*.57], tip=[0,h*.78,z]
    for(const s of [-1,1]) {
      const rim=[s*.134,h*.84,z*.52]
      b.face([0x297250,0x77b23d,0x93c84c],root,rim,heart)
      b.face([0x93c84c,0x77b23d,0xbada5c],heart,rim,tip)
    }
  }
  return b.geometry()
}

// Layered canopy. Each frond curves along a rib with staggered split pinnae.
function coconut() {
  const b=new Batch(), rand=randomSeries(376)
  const trunk=t=>[1.38*t*t,8.5*t,.25*t*t]
  for(let i=0;i<18;i++) {
    const p=trunk(i/18), q=trunk((i+1)/18), r=.31-.153*i/18
    const seg=new T.CylinderGeometry(r-.012,r+.026,.51,9,1,true)
    b.part(seg,i%3===0?0x986138:0xb68150,(p[0]+q[0])/2,(p[1]+q[1])/2,(p[2]+q[2])/2,1,1,1,
      new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),new T.Vector3(...q).sub(new T.Vector3(...p)).normalize()))
  }
  for(let i=0;i<15;i++) {
    b.at(...trunk(1),i*2.4)
    const len=rand(3.1,4.49)*(i>11?.68:1), fall=i<6?2.05:i<12?.54:-1.46
    const pt=t=>[0,Math.sin(t*2.83)*1.32-fall*t*t,t*len]
    const green=[0x236e42,0x3e9b39,0x74b339][i%3]
    for(let j=0;j<11;j++) {
      const t=j/11, next=(j+1)/11, a=pt(t), d=pt(next)
      const w=.61*Math.sin(Math.PI*(t*.9+.065))**.64
      for(const side of [-1,1]) {
        const u=[side*w,a[1]-.29*w,a[2]+w*.76], v=[side*w*.9,d[1]-.51*w,d[2]+w*.54]
        b.face([0x498333,green,i<6?0x5aa237:0x9ece46,0x448833],a,u,v,d)
      }
    }
    if(i<6) b.oval(i%2?0xb68230:0x938728,0,-.24,.37,.215,.283,.208)
  }
  return b.geometry()
}

export function plantGarden(group,ground,windowFlowers) {
  const rand=randomSeries(48201), leafMat=finish('plant',{side:T.DoubleSide}), clearings=[]
  const greens=[],petals=[[],[]], centers=[], stars=[], palms=[]
  const herbs=new Batch(), path=new Batch(), shadows=new Batch(), sand=finish('stone')
  const colorSets=[[0xff295f,0xff7076,0xffe9cd],[0xffb21a,0xff7627,0xfff4d8],[0xc273ff,0xff5a9d,0xffeefa]]
  function shade(x,z,rx,rz) {
    const y=ground(x,z)+.014
    for(let j=0;j<12;j++) {
      const p=a=>{
        const px=x+Math.cos(a)*rx, pz=z+Math.sin(a)*rz
        return [px,ground(px,pz)+.014,pz]
      }
      shadows.face([0x787468,0xffffff,0xffffff],[x,y,z],p((j+1)*tau/12),p(j*tau/12))
    }
  }
  function bloom(x,y,z,yaw,size,color,pitch,kind=0) {
    petals[kind].push([x,y,z,yaw,size,color,pitch])
    centers.push([x,y+.044*size,z,yaw,size,0xffc43a,pitch])
  }
  for(const [x,y,z,yaw,size,c,pitch] of windowFlowers) bloom(x,y+.3,z+VILLA.z,yaw*.24-.76,size,c,pitch)
  function bed(cx,cz,rx,rz,count,scheme,scale=1) {
    const palette=colorSets[scheme%3]
    shade(cx,cz,rx+.34,rz+.34)
    for(let i=0;i<count;i++) {
      const angle=i*2.4, f=Math.sqrt((i+.5)/count)
      const x=cx+Math.cos(angle)*rx*f, z=cz+Math.sin(angle)*rz*f, y=ground(x,z)
      const size=rand(.76,1.28)*scale*(1.17-f*.34), yaw=rand(0,tau)
      greens.push([x,y-.04,z,yaw,size*1.24,i%3?0xffffff:0xa9eaba])
      for(let n=0;n<2;n++) {
        const a=yaw+n*3.14, dx=Math.sin(a)*.16*size, dz=Math.cos(a)*.16*size, h=rand(.48,.96)*size
        const col=palette[(i+n)%7<4 ? 0 : (i+n)%7<6 ? 1 : 2]
        bloom(x+dx,y+h,z+dz,a,size*(n?.82:1.1),col,rand(-.95,-.09),(i+scheme)%2)
        herbs.face(0x378243,[x-.018,y,z],[x+dx-.015,y+h,z+dz],[x+dx+.015,y+h,z+dz],[x+.018,y,z])
      }
    }
  }
  // Leave the centre sightline clear from the landing all the way to the fanlight.
  for(const s of [-1,1]) {
    bed(s*8.85,-4.45,1.12,5.21,55,s===1?0:2,1.14)
    bed(s*7.13,-11.48,3.85,.8,39,0,1.18)
    bed(s*6.92,-9.64,3.54,.57,26,1)
    bed(s*6.55,1.03,3.38,.63,28,2)
    for(let j=0;j<3;j++) bed(s*(2.5+j*.17),-7.65+j*2.54,.56,.9,8,1+j,.75)
    bed(s*5.6,-16,2.86,1.42,27,1,1.32)
    bed(s*12.42,4.46,1.46,6.9,48,0,1.32)
    bed(s*6.67,15.53,4,1.09,31,1,1.1)
  }
  const spots=[[-11.95,-9.8,1.04],[-15.72,-13.75,.74],[13.32,-8.35,1.09],[17,-11.5,.76],
    [-14.8,1.03,1.06],[15.8,2.59,1.16],[-14.7,14.45,.89],[13.34,15.06,.97],
    [-6.8,19.68,1.07],[7.52,20.45,.8],[2.37,23.46,.96],[-21.42,9.38,.86],[24.4,5,.89],
    [-23.6,-6.57,.94],[19.7,-18.25,.89],[-10.75,-21.12,.79],[11.9,-22.3,.76]]
  for (const [i,[x,z,s]] of spots.entries()) {
    const y=ground(x,z),yaw=(x>0?0:Math.PI)+rand(-.87,.87)
    palms.push([x,y-.035,z,yaw,s,i%2?0xffffff:0xeaffdc])
    clearings.push({x,z,r:.34*s+.26})
    shade(x,z,1.87*s,1.32*s)
    bed(x+.34,z+.48,1.46,1.09,14,i,.95)
    for(let n=0;n<2;n++) {
      const px=x+rand(.69,1.56), pz=z+rand(-1.24,.38)
      path.oval(0x93572d,px,ground(px,pz)+.15,pz,.185,.175,.21)
    }
  }
  for(let j=0;j<28;j++) {
    const a=j*tau/28, r=rand(15.5,19.5), x=Math.cos(a)*r, z=Math.sin(a)*r
    if((Math.abs(x)<6&&z<0)|| (Math.abs(x)<12.1&&z>0)) continue
    bed(x,z,1.74,1.22,13,j,1.1)
  }
  for(let j=0;j<50;j++) {
    const a=j*2.4, r=rand(22.9,32.9)
    let x=j<4?[-2.02,2.9,-4.22,2.32][j]:Math.cos(a)*r, z=j<4?[-27.22,-29.6,-24.1,-21.57][j]:Math.sin(a)*r
    if(Math.abs(x)<1.86 && z<0) continue
    // Keep the tips on flat, open sand even along the irregular edge of the lawn.
    const clear=()=>Math.hypot(x,z-2)>23.55 && clearings.every(t=>Math.hypot(x-t.x,z-t.z)>2.05)
      && stars.every(([sx,,sz])=>Math.hypot(x-sx,z-sz)>1.32)
    for(let k=0;k<16&&!clear();k++) {
      const radius=26.6+(k%5)*1.44, angle=a+.08*Math.floor(k/5)
      x=Math.cos(angle)*radius;z=Math.sin(angle)*radius
    }
    if(!clear()) continue
    const yaw=rand(-.42,.42), size=rand(.54,1.08)
    stars.push([x,ground(x,z)+.006,z,yaw,size,[0xff7035,0xff4862,0xff9a26,0xfe6840][j%4]])
    shade(x,z,.55*size,.5*size)
  }
  // Winding travertine path, laid on the same height surface as the player.
  for(let i=0;i<43;i++) {
    const z=-31.86+i*.73, x=.82*Math.sin((z+10.6)*.34)*T.MathUtils.smoothstep(-z,10,17)
    for (const s of [-1,1]) {
      const px=x+s*.52+rand(-.03,.03), pz=z+rand(-.035,.035)
      const c=[0xe9c697,0xe3cdab,0xffe2b8,0xcfa980][Math.floor(rand(0,4))]
      path.part(new T.CylinderGeometry(1,1.03,.136,8),c,px,ground(px,pz)-.036,pz,rand(.48,.564),1,rand(.36,.407))
    }
  }
  path.mount(group,'Travertine walk · fallen coconuts',sand)
  const shadeMat=new T.MeshBasicMaterial({vertexColors:true,transparent:true,blending:T.MultiplyBlending,depthWrite:false,toneMapped:false,fog:false})
  shadows.mount(group,'Garden · soft contact',shadeMat)
  // The trunk stays planted. Only the upper crown bends with the sea breeze.
  const palmMat=finish('plant',{side:T.DoubleSide})
  const breeze={value:0}
  palmMat.customProgramCacheKey=()=> 'coral-bay-palm-v1'
  palmMat.onBeforeCompile=shader=>{
    shader.uniforms.bayTime=breeze
    shader.vertexShader='uniform float bayTime;\n'+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      float sway = bayTime * 1.36 + instanceMatrix[3].x * 0.54 + instanceMatrix[3].z * 0.29;
      float canopy = smoothstep(3.8, 8.6, position.y);
      transformed.x += canopy * (0.105 * sin(sway) + 0.047 * sin(sway * 1.79));
      transformed.y += canopy * smoothstep(1.7, 4.1, length(position.xz - vec2(1.38, 0.25))) * 0.115 * sin(sway * 1.6 + position.z);
    `)
  }
  instances(group,'Coconut palms',coconut(),palmMat,palms)
  instances(group,'Tropical foliage',leaves(),leafMat,greens)
  const detail=new T.Group(); detail.name='Garden · close details'; group.add(detail)
  const floral=finish('plant',{side:T.DoubleSide})
  for (const [i,list] of petals.entries()) instances(detail,i?'Sea daisies':'Plumeria',flower(i?8:5),floral,list)
  const disk=new T.IcosahedronGeometry(.061,0).scale(1,.81,1)
  instances(detail,'Pollen',disk,new T.MeshStandardMaterial({roughness:.88}),centers)
  herbs.mount(detail,'Flower stems',leafMat)
  instances(detail,'Cross stars',crossStar(),finish('grain',{side:T.DoubleSide}),stars)
  // Keep a simplified splash of flower colour for distant sailing shots.
  const far=instances(group,'Flowers · far',new T.IcosahedronGeometry(.188,0).scale(1,.48,1),new T.MeshStandardMaterial({roughness:.88}),petals.flat())
  far.visible=false
  function lod(distance,time) {
    breeze.value=time
    if (distance>74) detail.visible=false
    if (distance<68) detail.visible=true
    far.visible=!detail.visible
  }
  return { clearings,lod }
}
