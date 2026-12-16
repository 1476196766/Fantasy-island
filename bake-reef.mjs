// Bake the shared reef meshes once; no runtime branching or geometry assembly.
import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {writeFileSync} from 'node:fs'
const V=(...a)=>new T.Vector3(...a), tau=2*Math.PI
const meshes={}
function save(id,parts){
  const g=mergeGeometries(parts);g.computeBoundingBox()
  g.translate(0,-g.boundingBox.min.y,0);g.scale(...Array(3).fill(1/g.boundingBox.getSize(V()).y))
  const p=g.attributes.position
  meshes[id]=[Array.from(p.array,n=>Math.round(n*10000)),Array.from(g.index.array)]
}
for(const flat of [false,true]){
  const parts=[]
  function stem(a,b,r,n){
    const mid=a.clone().lerp(b,.5);mid.y+=r*.68
    const geo=new T.TubeGeometry(new T.QuadraticBezierCurve3(a,mid,b),3,r,5,false)
    const p=geo.attributes.position
    for(let j=0;j<p.count;j++){
      const t=Math.floor(j/6)/3,c=geo.parameters.path.getPointAt(t),v=V().fromBufferAttribute(p,j).lerp(c,t*.43)
      p.setXYZ(j,v.x,v.y,v.z)
    }
    parts.push(geo)
    if(!n){parts.push(new T.SphereGeometry(r*.61,5,3).translate(...b.toArray()));return}
    for(let i=0;i<2;i++){
      const dir=b.clone().sub(a).multiplyScalar(.69),angle=parts.length*2.4+i*3.14
      dir.x+=flat?(i-.5)*.24*n:.1*n*Math.cos(angle);dir.z+=flat?.02*Math.sin(angle):.1*n*Math.sin(angle)
      dir.y*=.86+.25*Math.sin(angle);stem(b,b.clone().add(dir),r*.64,n-1)
    }
  }
  for(let i=-1;i<=1;i++)stem(V(),V(i*.2,.36-.08*Math.abs(i),flat?0:.1*Math.cos(i*3)),.079,2)
  save(flat?'fan':'antler',parts)
}
for(const plate of [false,true]){
  const parts=[]
  for(let k=0;k<7;k++){
    const a=2.4*k,r=k?.37:0,h=k?.56+.16*Math.cos(k*4):.96
    const profile=plate?[[.04,0],[.09,h*.66],[.29,h*.87],[.39,h],[.36,h+.035],[.16,h*.96],[0,h*.95]]:[[.14,0],[.155,h*.69],[.115,h*.9],[.16,h],[.12,h+.02],[.083,h*.89],[0,h*.76]]
    const g=new T.LatheGeometry(profile.map(v=>new T.Vector2(...v)),plate?18:10),p=g.attributes.position
    for(let j=0;j<p.count;j++){
      const x=p.getX(j),y=p.getY(j),z=p.getZ(j)
      p.setXYZ(j,x+r*Math.cos(a)*y/h,y+(plate?.038*Math.sin(5*Math.atan2(x,z)+a)*Math.hypot(x,z)*3:0),z+r*Math.sin(a)*y/h)
    }
    parts.push(g)
  }
  save(plate?'plate':'sponge',parts)
}
for(const wide of [false,true]){
  const parts=[]
  for(let i=0;i<(wide?6:8);i++){
    const g=new T.PlaneGeometry(1,1,2,8),p=g.attributes.position,a=i*2.4
    for(let j=0;j<p.count;j++){
      const t=.5-p.getY(j),u=p.getX(j),w=(wide?.28:.12)*Math.sin(.06+t*3.07)**.61
      const twist=t*2.6+i,rad=.08+t*t*(i%3)*.17
      p.setXYZ(j,Math.cos(a)*rad+u*w*Math.cos(twist)+.09*Math.sin(7*t+i),t*(1-i*.065)-Math.abs(u)*w*.45,Math.sin(a)*rad+u*w*Math.sin(twist))
    }
    parts.push(g)
  }
  save(wide?'kelp':'grass',parts)
}
writeFileSync(new URL('./src/game/reefPack.json',import.meta.url),JSON.stringify(meshes))
