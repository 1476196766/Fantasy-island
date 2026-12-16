import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Negative Z is the beach side on both islands. Batch architectural parts by finish.
export function harbourBuilding(store) {
  const root = new T.Group(), batches = new Map()
  root.name = store ? 'Tide Arcade' : 'Coral Bay Villa'
  root.scale.set(1.18, store ? 1.24 : 1.28, 1.1)
  const finish = (color, metalness=0, roughness=.68) => new T.MeshStandardMaterial({color,metalness,roughness})
  const chalk=finish(0xffefd2), stone=finish(0xdac6a5), brass=finish(0xe4b970,.55,.29), teak=finish(0x9c5736), dark=finish(0x233d42), jade=finish(0x126165,.2,.34)
  const window=finish(0x346578,.28,.16), lamp=finish(0xffdf93)
  if(!store){
    chalk.color.setHex(0xfff7e5); dark.color.setHex(0x006581)
    window.color.setHex(0x28acca); jade.color.setHex(0x038e75)
  }
  lamp.emissive.setHex(0xffb642); window.emissive.setHex(0xffac55)
  function part(geo,mat,x,y,z,rx=0,ry=0,rz=0){
    geo.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x,y,z)
    if(!batches.has(mat)) batches.set(mat,[])
    batches.get(mat).push(geo.index ? geo.toNonIndexed() : geo)
  }
  const box=(m,x,y,z,w,h,d,rx=0)=>part(new T.BoxGeometry(w,h,d),m,x,y,z,rx)
  function eave(x,y,z,w,d){
    box(teak,x,y,z,w,.18,d);box(brass,x,y+.11,z,w+.04,.07,d+.04)
    box(store?jade:chalk,x,y+.29,z,w+.12,.32,d+.12)
    for(const s of [-1,1]){
      box(lamp,x,y-.12,z+s*(d/2-.16),w-.28,.07,.095)
      box(lamp,x+s*(w/2-.16),y-.12,z,.095,.07,d-.28)
    }
  }
  const w=store?16.4:16, d=store?10.6:11.4, front=-d/2
  box(stone,0,-.12,0,w+.18,.64,d+.18)
  box(chalk,0,2.2,0,w,4,d)
  for(const s of [-1,1]){
    for(let i=-2;i<=2;i++){
      box(dark,s*(w/2+.015),2,i*1.95,.09,2.98,1.66)
      box(window,s*(w/2+.07),2,i*1.95,.05,2.81,1.51)
      box(teak,s*(w/2+.12),2,i*1.95,.09,2.83,.065)
      box(window,i*2.85,2,d/2+.04,2.46,2.8,.1)
    }
  }
  for(let i=-2;i<=2;i++){
    const x=i*3.06
    box(dark,x,1.75,front-.05,2.79,3.15,.12)
    box(window,x,1.75,front-.13,2.61,3,.06)
    box(brass,x,1.75,front-.18,.065,3,.06)
    if(store){
      part(new T.CircleGeometry(1.32,24,0,Math.PI),window,x,3.15,front-.16,0,Math.PI)
      part(new T.TorusGeometry(1.36,.09,6,24,Math.PI),brass,x,3.15,front-.2)
      for(const s of [-1,1])box(brass,x+s*1.36,1.65,front-.2,.12,3,.12)
    }
  }
  for(const s of [-1,1]) box(brass,s*.14,1.55,front-.25,.048,.8,.09)
  if(store){
    box(chalk,0,4.52,0,w,.84,d);eave(0,4.93,0,17.6,12.7)
    box(chalk,0,6.98,0,15.85,3.24,10.16)
    eave(0,8.6,0,17.6,12.7)
    for(const s of [-1,1]){
      for(let i=-3;i<=3;i++){
        box(jade,i*2.16,6.98,s*5.12,1.94,2.53,.13)
        box(window,i*2.16,6.98,s*5.2,1.74,2.33,.07)
        box(brass,i*2.16,6.98,s*5.25,.055,2.35,.06)
        box(chalk,i*2.16,5.72,s*5.26,2.02,.12,.35)
      }
      for(let i=-2;i<=2;i++){
        box(jade,s*7.95,6.98,i*1.9,.15,2.53,1.65)
        box(window,s*8.04,6.98,i*1.9,.07,2.33,1.44)
      }
      box(jade,0,9.84,s*3.12,17.4,.22,6.6,s*.26)
      for(let j=-10;j<=10;j++)box(dark,j*.84,9.96,s*3.12,.045,.055,6.6,s*.26)
      for(let j=0;j<12;j++)box(j%3?jade:chalk,s*(1.85+j*.5),3.12,front-.83,.5,.12,1.58,-.32)
    }
    box(brass,0,10.73,0,17.5,.18,.2)
    const gable = new T.Shape()
    gable.moveTo(-6.27,0);gable.lineTo(6.27,0);gable.lineTo(0,1.68);gable.closePath()
    for(const s of [-1,1]) part(new T.ExtrudeGeometry(gable,{depth:.12,bevelEnabled:false}), jade,s*8.45,9,0,0,s*Math.PI/2)
    box(brass,0,4.53,front-1.18,5.98,1.75,.22);box(dark,0,4.53,front-1.31,5.82,1.59,.08)
    for(let j=-2;j<=2;j++)part(new T.SphereGeometry(.115,10,8),lamp,j*.68,3.47,front-1)
  } else {
    eave(0,4.17,0,17.2,12.8)
    box(chalk,-1.7,6.39,1,12.3,3.66,8.48);eave(-1.7,8.23,1,13.55,9.74)
    // Overlapping terracotta courses taper to a short ridge on all four sides.
    const tile=finish(0xe44432), sunTile=finish(0xff6444), edge=finish(0xb52e28)
    for(let row=0;row<14;row++){
      const t=row/14, halfX=6.88-4.94*t, halfZ=5.02-4.94*t
      const course=new T.CylinderGeometry(1-.354/halfZ,1,.195,4,1,false,Math.PI/4)
      const p=course.attributes.position
      for(let j=0;j<p.count;j++){
        const upper=p.getY(j)>0
        p.setX(j,Math.sign(p.getX(j))*(halfX-(upper?.354:0)))
        p.setZ(j,Math.sign(p.getZ(j))*(halfZ-(upper?.354:0)))
      }
      course.computeVertexNormals()
      part(course,row%3===0?sunTile:tile,-1.7,8.73+row*.176,1)
    }
    box(edge,-1.7,11.14,1,4.14,.2,.28)
    for(const s of [-1,1]){
      for(const z of [-4.06,6.06]){
        const path=new T.LineCurve3(new T.Vector3(-1.7+s*6.88,8.66,z),new T.Vector3(-1.7+s*1.94,11.15,1))
        part(new T.TubeGeometry(path,1,.102,8,false),sunTile,0,0,0)
      }
      box(chalk,s*1.45,1.48,-6.02,.3,2.7,.42)
      box(brass,s*1.45,2.74,-6.02,.42,.15,.49)
      box(dark,s*1.45,1.47,-6.25,.085,2.38,.05)
      for(let j=0;j<3;j++){
        const z=-2+j*2.72
        box(dark,-1.7+s*6.18,6.35,z,.13,2.62,2.16)
        box(window,-1.7+s*6.26,6.35,z,.06,2.4,1.97)
        box(brass,-1.7+s*6.3,6.35,z,.05,2.42,.055)
      }
    }
    part(new T.TorusGeometry(1.45,.16,8,36,Math.PI),chalk,0,2.72,-6.03)
    part(new T.TorusGeometry(1.45,.048,8,36,Math.PI),brass,0,2.72,-6.2)
    for(let i=0;i<6;i++){
      const x=-6.66+i*1.96
      for(const z of [-3.29,5.29]){
        box(dark,x,6.28,z,1.86,3.36,.12);box(window,x,6.28,z+Math.sign(z)*.08,1.72,3.21,.06)
        box(teak,x,6.28,z+Math.sign(z)*.13,.06,3.2,.06)
      }
    }
    for(let i=0;i<15;i++) box(teak,4.73+i*.225,6.79,1.84,.12,.32,7.95)
    for(const x of [4.73,7.88])for(const z of [-2,5.3])box(teak,x,5.55,z,.2,2.4,.2)
    for(let i=0;i<26;i++)box(brass,-7.95+i*.636,5.06,-5.88,.045,1,.045)
    box(dark,0,5.57,-5.88,16.05,.08,.105)
    for(const s of [-1,1]){
      for(let i=0;i<10;i++)box(teak,s*(5.72+i*.207),2.16,-5.99,.105,3.93,.19)
      box(stone,s*5.45,4.84,-5.32,3.1,.56,.67)
      for(let i=0;i<12;i++)part(new T.IcosahedronGeometry(.27+i%3*.037,0),i%4?jade:finishPink,s*5.45-1.35+i*.24,5.15+.09*Math.sin(i),-5.31)
    }
  }
  for(const [mat,parts] of batches){
    const mesh=new T.Mesh(mergeGeometries(parts),mat)
    mesh.castShadow=mesh.receiveShadow=true;root.add(mesh)
    parts.forEach(g=>g.dispose())
  }
  const porch=new T.PointLight(0xffc465,0,9,1.65)
  porch.position.set(0,3.35,front-1.75);root.add(porch)
  root.setNight=k=>{lamp.emissiveIntensity=k*3.5;window.emissiveIntensity=k*.55;porch.intensity=k*12}
  root.setNight(0)
  return root
}
const finishPink=new T.MeshStandardMaterial({color:0xe75d76})
