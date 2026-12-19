import * as T from 'three'
import { Batch, finish, randomSeries } from './islandMesh.js'

// Dimensions in island metres. All facades face out; the entry faces local -Z.
export const VILLA = { x: 0, z: 7.95, hw: 8.95, hd: 5.8 }
const white=0xfff4d9, stone=0xe4c59e, sand=0xc89e75, teal=0x11676c, deep=0x163b46
const teak=0x87422a, honey=0xbd7446, gold=0xf7be61, tile=0xd93928, ridge=0xf65a36
const sides=[-1,1]

export function createCoralVilla(flowers) {
  const group = new T.Group(), shell = new Batch(), joinery = new Batch(), glass = new Batch()
  const hardware = new Batch(), bulbs = new Batch(), roofs = new Batch(), fine = new Batch()
  const frames = [shell,joinery,glass,hardware,bulbs,roofs,fine]
  const frame = (...args) => frames.forEach(b => b.at(...args))
  const random = randomSeries(5016)
  group.name = 'Coral Bay · Casa Flor'
  const trim = finish('wood',{roughness:.68}), plaster = finish('stone')
  const panes = finish('glass',{metalness:.22,roughness:.16,emissive:0xffa545})
  const lantern = finish('grain',{emissive:0xffad41}), metal = finish('metal',{metalness:.38,roughness:.32})
  const pottery = finish('grain',{side:T.DoubleSide,roughness:.73})
  const arc = new T.TorusGeometry(1, .081, 6, 24, Math.PI)
  const disc = new T.CircleGeometry(1, 24, 0, Math.PI)
  const ring = new T.TorusGeometry(1, .1, 8, 32)
  const rotate = new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),Math.PI)

  // Deep layered Mediterranean pantiles: tapered courses, dark lips, round hips.
  function hip(x,y,z,halfW,halfD,rise,rows) {
    shell.box(teak,x,y-.13,z,2*halfW,.24,2*halfD)
    shell.box(white,x,y-.32,z,2*halfW-.32,.16,2*halfD-.32)
    for (let f=0; f<4; f++) {
      roofs.at(x,y,z, f*Math.PI/2); fine.at(x,y,z, f*Math.PI/2)
      const w=f%2?halfD:halfW, d=f%2?halfW:halfD
      const point=(t,s)=>[s*(w-halfD*t),rise*t,-d+halfD*t]
      for (let i=0;i<rows;i++) {
        const a=i/rows, b=(i+1)/rows
        const l=point(a,-1), r=point(a,1), u=point(b,-1), v=point(b,1)
        const left=[l[0],l[1]+.07,l[2]-.04],right=[r[0],r[1]+.07,r[2]-.04]
        const red=[0xeb4930,0xd93427,0xe64129,0xe53e29][i%4]
        roofs.face([red,0xaa231d,0xaa231d,red],left,u,v,right)
        roofs.face(0x92271e,l,left,right,r)
      }
      for(let j=-Math.floor(w/.35);j<=Math.floor(w/.35);j++) {
        const end=Math.min(1,(w-Math.abs(j*.35))/halfD)
        if(end<.04) continue
        fine.rod(random()<.42 ? ridge : 0xe6482c,[j*.35,.066,-d-.03],[j*.35,rise*end+.066,-d+halfD*end],.057)
      }
      roofs.rod(ridge,point(0,1),point(1,1),.145)
    }
    frame()
    roofs.rod(0xff6741,[x-halfW+halfD-.14,y+rise,z],[x+halfW-halfD+.14,y+rise,z],.16)
  }
  function arch(x,y,r,wood) {
    glass.part(disc,0xffffff,x,y,-.116,r,r,1,rotate)
    shell.part(arc,white,x,y,-.155,r+.135,r+.135,1.7)
    joinery.part(arc,wood,x,y,-.185,r,r,.92)
    for (let i=1;i<6;i++) {
      const a=i*Math.PI/6
      hardware.rod(gold,[x,y,-.19],[x+r*Math.cos(a),y+r*Math.sin(a),-.19],.023)
    }
    shell.box(stone,x,y+r+.145,-.17,.22,.31,.32)
  }
  function windowBay(x,base,w,h,shutters=true) {
    const mid=base+h/2, top=base+h
    shell.box(sand,x,mid,-.035,w+.34,h+.25,.1)
    glass.box(0xffffff,x,mid,-.112,w,h,.06)
    arch(x,top,w/2,teal)
    for(const s of sides) {
      shell.box(white,x+s*(w/2+.13),mid,-.145,.17,h+.06,.26)
      joinery.box(teal,x+s*w/2,mid,-.18,.11,h+.06,.12)
      if(shutters) {
        const edge=x+s*(w/2+.5)
        joinery.box(teal,edge,mid,-.09,.5,h,.145)
        for(let i=0;i<10;i++) fine.box(0x29908b,edge,base+h*(i+.5)/10,-.185,.4,.072,.092,-.35)
        for(const yy of [base+.21,top-.21]) hardware.box(0x573e2d,edge,yy,-.24,.34,.055,.033)
      }
    }
    for(const yy of [base,mid,top]) joinery.box(white,x,yy,-.196,w,.073,.09)
    joinery.box(white,x,mid,-.2,.068,h,.09)
    shell.box(white,x,base-.105,-.18,w+.64,.18,.48)
    shell.box(sand,x,base-.24,-.12,w+.36,.1,.32)
  }
  function light(x,y,z) {
    hardware.box(deep,x,y+.12,z+.17,.135,.62,.14)
    hardware.box(deep,x,y+.36,z,.11,.08,.45)
    bulbs.box(0xffedbe,x,y,z-.12,.31,.48,.31)
    for(const sy of sides) {
      hardware.box(deep,x,y+sy*.26,z-.12,.43,.07,.43)
      for(const sz of sides) hardware.box(deep,x+sy*.16,y,z-.12+sz*.16,.033,.5,.033)
    }
    hardware.part(new T.ConeGeometry(.338,.23,4,1,false,Math.PI/4),deep,x,y+.405,z-.12)
    hardware.oval(gold,x,y+.56,z-.12,.063,.08,.063)
  }
  // Limestone footing; warmer shadows are baked into recessed fascia bands.
  shell.box(sand,0,.22,0,18.16,.55,11.91)
  shell.box(white,0,2.48,0,17.9,4.12,11.6)
  shell.box(stone,0,.58,0,18.12,.18,11.85)
  shell.box(0xcca784,0,4.35,0,18.18,.24,11.87)
  shell.box(white,0,4.57,0,18.64,.25,12.19)
  shell.box(teak,0,4.74,0,18.78,.12,12.32)
  shell.box(white,-1.22,6.91,.78,13.8,4.29,9.46)
  shell.box(stone,-1.22,8.85,.78,14.13,.27,9.72)
  hip(-1.22,9.35,.78,7.79,5.54,3.92,16)
  // Front porch and projecting balcony. Actual walkable stair heights share the ground sampler.
  for(let i=0;i<4;i++) {
    const h=.13*(i+1)
    shell.box(stone,0,h/2,-7.95+i*.39,5.36-i*.24,h,.405)
    shell.box(white,0,h-.023,-7.975+i*.39,5.42-i*.24,.055,.42)
  }
  shell.box(stone,0,.26,-6.16,4.64,.52,.86)
  shell.box(white,0,4.54,-6.3,5.45,.26,2.44)
  joinery.box(teak,0,4.73,-6.3,5.55,.13,2.52)
  for (const s of sides) {
    const x=s*2.22
    shell.rod(white,[x,.38,-6.98],[x,4.5,-6.98],.195)
    for(const y of [.63,4.18,4.35]) shell.box(y===4.18?stone:white,x,y,-6.98,.56,.17,.56)
    for(const y of [4.96,5.88]) joinery.box(teak,x*1.17,y,-5.73,.115,.12,3.44)
    for(let j=0;j<10;j++) hardware.rod(deep,[x*1.17,4.9,-7.4+j*.36],[x*1.17,5.85,-7.4+j*.36],.034)
  }
  for (const y of [4.96,5.88]) joinery.box(teak,0,y,-7.4,5.36,.135,.145)
  for(let j=-8;j<=8;j++) {
    hardware.rod(deep,[j*.32,4.85,-7.4],[j*.32,5.88,-7.4],.033)
    hardware.oval(gold,j*.32,5.42,-7.4,.069,.11,.069,true)
  }
  frame(0,0,-5.8)
  arch(0,3.02,1.11,teak)
  for(const s of sides) {
    joinery.box(teak,s*.55,1.77,-.12,1.094,2.53,.2)
    joinery.box(honey,s*.55,1.16,-.24,.84,.95,.085)
    joinery.box(teak,s*.55,1.16,-.29,.69,.79,.04)
    glass.box(0xffffff,s*.55,2.32,-.24,.84,1.05,.08)
    joinery.box(honey,s*.55,2.32,-.29,.06,1.07,.08)
    joinery.box(honey,s*.55,2.32,-.29,.89,.056,.08)
    hardware.rod(gold,[s*.14,1.42,-.34],[s*.14,1.9,-.34],.042)
    shell.box(white,s*1.245,1.77,-.15,.19,2.55,.29)
    light(s*1.7,2.54,-.19)
    windowBay(s*4.12,1.12,1.86,1.92)
    windowBay(s*7.11,1.12,1.58,1.92,false)
  }
  joinery.box(teak,0,3.02,-.2,2.29,.145,.2)
  frame(0,0,5.8,Math.PI)
  for(let j=-2;j<=2;j++) windowBay(j*3.42,1.08,1.76,2.04)
  for(const s of sides) {
    frame(8.95*s,0,0,-s*Math.PI/2)
    for(const z of [-3.58,0,3.58]) windowBay(z,1.13,1.84,1.92)
    frame(-1.22+6.9*s,0,.78,-s*Math.PI/2)
    for(const z of [-2.68,0,2.68]) windowBay(z,5.54,1.6,2.03,false)
  }
  frame(-1.22,0,5.51,Math.PI)
  for(let i=-1.5;i<=1.5;i++) windowBay(i*3.25,5.5,1.58,2.14)
  frame(0,0,-3.95)
  windowBay(0,5.03,2.26,2.52); windowBay(4.08,5.55,1.55,2.04,false)
  frame()
  // Cross gable, oculus with brass muntins, and a half-round tiled ridge.
  const bay=-5.04
  shell.box(white,bay,6.91,-4.84,5.24,4.37,2.21)
  const triangle=new T.Shape()
  triangle.moveTo(-2.62,0);triangle.lineTo(2.62,0);triangle.lineTo(0,2.71);triangle.closePath()
  shell.part(new T.ExtrudeGeometry(triangle,{depth:6.9,bevelEnabled:false}),white,bay,9.08,-5.945)
  frame(bay,0,-5.945)
  windowBay(0,5.61,2.16,2.01)
  glass.part(new T.CircleGeometry(.59,32),0xffffff,0,9.94,-.045,1,1,1,rotate)
  hardware.part(ring,gold,0,9.94,-.095,.62,.62,1)
  joinery.box(teal,0,9.94,-.095,1.1,.066,.075); joinery.box(teal,0,9.94,-.095,.066,1.1,.075)
  frame()
  for (const s of sides) {
    const pitch=Math.atan(1.035)
    joinery.box(teak,bay+s*1.54,10.23,-2.84,4.47,.21,7.9,0,0,-s*pitch)
    for(let j=0;j<11;j++) roofs.box(j%3 ? tile : ridge,bay+s*(j+.5)*.283,11.975-(j+.5)*.293,-2.84,.473,.15,8.04,0,0,-s*pitch)
    for(let j=0;j<23;j++) fine.rod(0xf55937,[bay,12.07,-6.79+j*.35],[bay+s*3.13,8.83,-6.79+j*.35],.062)
    shell.rod(white,[bay,11.78,-6.83],[bay+s*3.08,8.59,-6.83],.099)
  }
  roofs.rod(ridge,[bay,12.09,-6.94],[bay,12.09,1.25],.155)
  // Open loggia and flowering window boxes on the sea side.
  for(const x of [6.04,8.62]) for(const z of [-5.5,3.76]) joinery.box(teak,x,6.3,z,.19,3.12,.19)
  for(const x of [6.04,8.62]) joinery.box(teak,x,7.77,-.87,.2,.25,10.61)
  for(let j=0;j<19;j++) joinery.box(honey,7.3,7.98,-5.97+j*.55,3.63,.21,.14)
  shell.box(white,3.34,10.71,2.02,1.15,3.68,1.18)
  shell.box(stone,3.34,12.45,2.02,1.38,.19,1.4)
  for(const s of sides) roofs.rod(tile,[3.34+s*.284,12.51,2.02],[3.34+s*.284,13.16,2.02],.22)
  for (const [x,y,z,w] of [[bay,5.23,-6.15,2.94],[-4.12,.78,-6.07,2.26],[4.12,.78,-6.07,2.26],[4.08,5.19,-4.23,2.14],[1.42,5.28,-7.58,1.63],[-1.42,5.28,-7.58,1.63]]) {
    joinery.box(teak,x,y,z,w,.38,.51); joinery.box(honey,x,y+.14,z,w+.12,.1,.61)
    for(let i=0;i<Math.floor(w*6);i++) {
      const px=x-w/2+.11+i*.167
      joinery.oval(0x387030,px,y+.24,z,.25,.23,.24,true)
      flowers.push([px,y+.38+random(0,.16),z-.17,random(0,6.28),random(.54,.8),i%4?0xff487f:0xffefb4,-.8])
    }
  }
  shell.mount(group,'Limestone · stucco & mouldings',plaster)
  joinery.mount(group,'Teak · shutters & loggia',trim)
  roofs.mount(group,'Terracotta · hip & cross gable',pottery)
  glass.mount(group,'Fanlights · sea glass',panes)
  bulbs.mount(group,'Porch lanterns',lantern)
  hardware.mount(group,'Bronze · fittings',metal)
  const close = fine.mount(group,'Tile ribs & louvers',pottery)
  const entry = new T.PointLight(0xffbd70,0,9,1.65), upper = new T.PointLight(0xffc273,0,8,1.6)
  entry.position.set(0,3.35,-7.11); upper.position.set(.2,7.46,-5.23)
  group.add(entry,upper)
  const dayGlass = new T.Color(0x2d879c), nightGlass = new T.Color(0x925223)
  function setNight(k) {
    panes.color.copy(dayGlass).lerp(nightGlass,k)
    panes.emissiveIntensity=k*.96; lantern.emissiveIntensity=.12+k*3.1
    entry.intensity=12*k; upper.intensity=8*k
  }
  setNight(0)
  return { group, setNight, close }
}
