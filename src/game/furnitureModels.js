import * as T from 'three'
import { Batch, finish, tau } from './islandMesh.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

const wood=0xa45b32, honey=0xde9954, trim=0xffeaca, brass=0xffbd50, deep=0x145267, sea=0x218e99, coral=0xe6644c
const cushion=new RoundedBoxGeometry(1,1,1,2,.17)
const shade=new T.CylinderGeometry(.27,.44,.51,24)
const pot=new T.CylinderGeometry(.39,.26,.56,16)
const rim=new T.TorusGeometry(.38,.035,6,24)
const flat=new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),Math.PI/2)
const colors=[coral,brass,0x3984b7,trim,sea,0x953e38]

// Both the miniature showroom and the villa use this same model library.
export function furnitureModel(id) {
  const b=new Batch(), pair=[-1,1]
  const pad=(c,x,y,z,w,h,d)=>b.part(cushion,c,x,y,z,w,h,d)
  const legs=(w,d,h,r=.065)=>{
    for(const i of pair) for(const j of pair) {
      const x=w*i,z=d*j
      b.rod(wood,[x,.02,z],[x*.94,h,z*.94],r)
      b.rod(brass,[x,.02,z],[x,.09,z],r+.008)
    }
  }
  const drawer=(x,y,z,w,h)=>{
    b.box(honey,x,y,z,w,h,.06); b.box(wood,x,y,z+.033,w-.12,h-.09,.016)
    b.oval(brass,x,y,z+.09,.065,.055,.075)
  }
  switch(id) {
    case 'plant':
      b.part(pot,coral,0,.29,0); b.part(rim,trim,0,.55,0,1,1,1,flat)
      b.oval(wood,0,.55,0,.36,.05,.36)
      for(let i=0;i<13;i++) {
        b.at(0,0,0,i*2.4); const h=.52+i%4*.16, d=.31+.1*(i%3)
        b.rod(0x367b3f,[0,.5,0],[0,h+.48,d],.016)
        b.part(cushion,[0x319966,0x689b38,0x187453][i%3],0,h+.4,d*.8,.19,.54,.067,new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),.42+i%3*.44))
      }
      break
    case 'rug':
      for(const [i,c] of [deep,trim,sea,trim,deep].entries()) b.box(c,0,.01+i*.004,0,4.24-i*.21,.012,3.31-i*.21)
      for(let i=-6;i<=6;i++) b.box(i%2?sea:trim,i*.236,.037,0,.16,.01,.16,0,.785)
      for(const s of pair) for(let j=-14;j<=14;j++) b.box(trim,j*.14,.02,s*1.69,.06,.02,.14)
      break
    case 'print':
      b.box(wood,0,2.16,0,2.36,1.48,.09); b.box(brass,0,2.16,.05,2.28,1.4,.03)
      b.box(0xff9870,0,2.16,.08,2.14,1.28,.03); b.oval(0xffdf8b,.39,2.38,.111,.26,.26,.018)
      for(let i=0;i<5;i++) b.box([sea,0x24bcc1,deep,sea,deep][i],0,2.02-i*.11,.113,2.14,.114,.03)
      b.face(trim,[-.64,2.1,.14],[-.17,2.1,.14],[-.17,2.71,.14]); b.box(wood,-.26,2.03,.15,.92,.11,.04)
      break
    case 'curtain':
      b.rod(brass,[-1.85,3.14,0],[1.85,3.14,0],.045)
      for(const s of pair){
        b.oval(brass,1.85*s,3.14,0,.103,.103,.103)
        for(let j=0;j<8;j++) {
          const x=s*(.88+j*.104),z=.048*Math.cos(j*Math.PI)
          b.oval(brass,x,3.12,z,.042,.087,.045)
          b.box(j%2?0x358eb7:0x65c4d7,x,1.74,z,.132,2.68,.095)
          b.box(trim,x,.56,z+.05,.132,.1,.034)
        }
        b.box(brass,s*1.245,1.52,.11,.86,.084,.06)
      }
      break
    case 'bed':
      legs(1.19,1.56,.38,.11); pad(wood,0,.37,0,2.71,.36,3.5)
      pad(sea,0,.97,-1.66,2.73,1.65,.23)
      for(let i=-4;i<=4;i++) pad(0x58b6b6,i*.286,1.23,-1.52,.266,.94,.14)
      pad(trim,0,.69,.08,2.62,.37,3.22); pad(0xe28163,0,.87,.48,2.66,.26,2.48)
      pad(trim,0,.99,-.62,2.66,.095,.36)
      for(const s of pair) pad(0xfff3d5,s*.637,1,-1.08,1.14,.3,.62)
      for(let i=-3;i<=3;i++) b.box(0xffbf87,i*.3,1.005,1.03,.16,.012,.16,0,.785)
      break
    case 'sofa':
      legs(1.58,.61,.29,.09); pad(deep,0,.37,0,3.62,.42,1.46)
      for(let i=-1;i<=1;i++) {pad(sea,i,1,-.52,.99,1.18,.44);pad(0x48b3b9,i,.672,.16,.99,.32,1.05)}
      for(const s of pair){pad(sea,s*1.632,.75,.02,.38,.87,1.51); b.box(s<0?brass:coral,s*1.1,1.11,-.04,.62,.63,.23,-.2,0,s*-.2)}
      break
    case 'lamp':
      b.oval(deep,0,.065,0,.35,.066,.35); b.rod(brass,[0,.04,0],[0,2.08,0],.042)
      b.part(shade,0xffd679,0,1.94,0); b.part(rim,brass,0,1.7,0,1.14,1.14,1,flat)
      b.oval(trim,0,1.72,0,.147,.14,.147); break
    case 'stool':
      for(const s of pair){
        b.at(s*1.81,0,0,-s*Math.PI/2); legs(.32,.31,.53)
        pad(honey,0,.53,0,.84,.12,.83);pad(sea,0,.63,0,.79,.13,.79)
        for(let i=-2;i<=2;i++) b.rod(wood,[i*.15,.53,-.34],[i*.15,1.29,-.41],.044)
        pad(honey,0,1.29,-.41,.88,.17,.14)
      }
      break
    case 'coffee': case 'table': case 'desk': {
      const low=id==='coffee', w=low?1.98:2.41,d=low?.98:1.12,h=low?.54:1.01
      legs(w*.41,d*.38,h,.076);pad(wood,0,h-.12,0,w-.16,.19,d-.14);pad(low?wood:honey,0,h,0,w,.14,d)
      if(low){pad(honey,0,.21,0,1.72,.088,.79);for(let i=0;i<3;i++) b.box(colors[i],-.39,.64+i*.055,0,.57,.053,.36,0,i*.13)}
      if(id==='desk') {
        for(const s of pair)drawer(s*.53,.84,.5,1,.21)
        b.box(trim,0,1.09,0,1.48,.019,.84); for(let i=0;i<6;i++) b.oval(sea,.43*Math.sin(i*1.2),1.108,i*.109-.26,.12,.012,.074,true)
      }
      break
    }
    case 'night':
      legs(.34,.32,.21); b.box(wood,0,.5,0,.9,.65,.81);pad(honey,0,.86,0,.96,.11,.88)
      for(const y of [.34,.65]) drawer(0,y,.412,.83,.28)
      break
    case 'wardrobe': case 'books': {
      const closet=id==='wardrobe',d=closet?.96:.72
      b.box(wood,0,1.35,-d/2,2.24,2.68,.08)
      for(const s of pair)b.box(honey,s*1.08,1.36,0,.13,2.7,d)
      for(const y of [.13,2.69])pad(wood,0,y,0,2.36,.19,d+.13)
      if(closet) for(const s of pair){
        b.box(0xf7cf8c,s*.506,1.38,.43,.99,2.43,.13)
        for(let j=0;j<14;j++)b.box(honey,s*.506,.92+j*.11,.516,.78,.071,.071,.22)
        b.oval(brass,s*.117,1.22,.57,.06,.13,.08); drawer(.506*s,.54,.5,.82,.41)
      } else for(let j=0;j<4;j++) {
        const y=.22+j*.6;b.box(honey,0,y,0,2.12,.074,d)
        for(let i=0;i<11;i++) {
          const x=i*.175-.875,h=.3+((i+j*2)%4)*.06
          b.box(colors[(i+2*j)%6],x,y+h/2+.04,.06,.154,h,.46);b.box(trim,x,y+.13,.3,.146,.024,.018)
        }
      }
      break
    }
    default: throw Error(`Unknown furniture: ${id}`)
  }
  const mesh=new T.Mesh(b.geometry(),finish('grain'))
  mesh.name='furniture:'+id
  return mesh
}

// The rods have tapered blanks, grips and reels; the two grades of nets have
// a diamond lattice trimmed to the circular hoop instead of a solid disc.
export function gearDisplay(parent) {
  const b=new Batch()
  for(const s of [-1,1]){
    const x=s*1.49
    b.box(deep,x,1.44,-.37,2.96,2.83,.13)
    for(const t of [-1,1])b.box(wood,x+t*1.41,1.41,0,.13,2.86,.94)
  }
  for(const y of [.11,.84,2.84]) {b.box(honey,0,y,0,6,.14,.96);b.box(brass,0,y,.49,6,.059,.05)}
  for(let i=0;i<6;i++) {
    const x=-2.59+i*.396,c=i<3?coral:brass
    b.rod(wood,[x,.89,.13],[x+.11,1.39,.13],.057)
    b.rod(c,[x+.11,1.36,.13],[x+.44,2.68,.13],.027)
    b.oval(trim,x+.04,1.34,.187,.116,.116,.061);b.oval(deep,x+.04,1.34,.24,.071,.071,.047)
    b.rod(trim,[x+.44,2.68,.13],[x+.22,1.49,.13],.008)
  }
  for(let i=0;i<15;i++) {
    const x=-2.62+i*.374
    b.rod(colors[i%6],[x,.18,.19],[x,.58,.19],.151);b.rod(trim,[x,.33,.19],[x,.46,.19],.154);b.rod(brass,[x,.57,.19],[x,.64,.19],.164)
  }
  for(const [x,c] of [[.81,0xb5edf4],[2.12,brass]]) {
    b.rod(wood,[x-.24,.89,.13],[x,1.59,.13],.046)
    for(let i=0;i<28;i++) {
      const p=a=>[x+.552*Math.cos(a),2.08+.552*Math.sin(a),.13]
      b.rod(c,p(i*tau/28),p((i+1)*tau/28),.037)
    }
    for(let j=-4;j<=4;j++)for(const s of [-1,1]) {
      const a=j*.08,d=Math.sqrt(.552**2/2-a*a)
      b.rod(c,[x+a-d,2.08+s*(a+d),.13],[x+a+d,2.08+s*(a-d),.13],.009)
    }
  }
  return b.mount(parent,'钓竿、鱼饵与网具',finish())
}
