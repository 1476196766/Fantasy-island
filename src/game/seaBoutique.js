import * as T from 'three'
import { Batch, finish, instances, randomSeries, tau } from './islandMesh.js'
import { crossStar } from './islandGarden.js'

// Text is rendered once, independently of screen resolution. +Z is the reading side.
export function enamel(parent, text, x,y,z, w,h, yaw=0, bg='#07394b') {
  if (typeof document === 'undefined') return
  const c=document.createElement('canvas'); c.width=1024; c.height=Math.round(1024*h/w)
  const ctx=c.getContext('2d'), H=c.height
  ctx.fillStyle=bg; ctx.fillRect(0,0,1024,H)
  ctx.strokeStyle='#efbc66'; ctx.lineWidth=6; ctx.strokeRect(8,8,1008,H-16)
  ctx.fillStyle='#fff2bb'; ctx.font=`bold ${Math.floor(H*.64)}px "Microsoft YaHei",sans-serif`
  ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.fillText(text,512,H*.53,930)
  const map=new T.CanvasTexture(c); map.colorSpace=T.SRGBColorSpace; map.anisotropy=4
  const mat=new T.MeshBasicMaterial({map,toneMapped:false})
  mat.addEventListener('dispose',()=>map.dispose())
  const plate=new T.Mesh(new T.PlaneGeometry(w,h),mat); plate.name=text
  plate.position.set(x,y,z); plate.rotation.y=yaw; parent.add(plate)
}

export function scatterMarketStars(parent,center,ground,palms) {
  const rand=randomSeries(911), poses=[]
  for(let i=0;i<500 && poses.length<46;i++) {
    const a=rand(0,tau),r=rand(26,35),x=center.x+Math.sin(a)*r,z=center.z+Math.cos(a)*r
    if(Math.abs(x+2)<4 && z<center.z || ground(x,z)<.09 || palms.some(t=>Math.hypot(t.x-x,t.z-z)<1.5) || poses.some(([px,,pz])=>Math.hypot(px-x,pz-z)<1.8)) continue
    poses.push([x,ground(x,z)+.021,z,a,rand(.55,.96),[0xf95e38,0xff9639,0xe54940][i%3]])
  }
  return instances(parent,'Market · cushion stars',crossStar(),finish('grain',{side:T.DoubleSide}),poses)
}

export function createBoutique() {
  const group=new T.Group(); group.name='蓝潮 · 海上精品店'
  const b=new Batch(), tile=new Batch(), glass=new Batch(), light=new Batch(), cargo=new Batch()
  const cream=0xffedc4,trim=0xfffcdf,blue=0x104058,oak=0x974925,gold=0xe8a645,cyan=0x19a7bb
  const walls=0xf7deb3, colors=[0x1458b6,0x1078cd,0x1463be,0x1982d0]
  // Hipped courses overlap like glazed shingles. A lantern tower carries the gilded fish.
  function roof(y,w,d,rise,n) {
    const point=(i,s,t)=>[s*(w-d*i/n),y+rise*i/n,t*d*(1-i/n)]
    for(let i=0;i<n;i++) for(const s of [-1,1]) {
      const a=point(i,-1,s),c=point(i,1,s),p=point(i+1,-1,s),q=point(i+1,1,s)
      tile.face(colors[i%4],a,c,q,p); tile.rod(0x114a9c,a,c,.064)
      const l=point(i,s,-1),m=point(i,s,1),u=point(i+1,s,-1),v=point(i+1,s,1)
      tile.face(colors[(i+1)%4],l,m,v,u); tile.rod(0x114a9c,l,m,.06)
      for(const t of [-1,1]) tile.rod(0x62c7ed,point(i,s,t),point(i+1,s,t),.105)
    }
    tile.rod(blue,point(n,-1,1),point(n,1,1),.16)
    for(let x=-w+.26;x<w;x+=.46) for(const s of [-1,1]) {
      const f=Math.min(1,(w-Math.abs(x))/d)
      tile.rod(0x248ddb,[x,y,s*d],[x,y+rise*f,s*d*(1-f)],.034)
    }
  }
  b.box(blue,0,.08,0,19.5,.64,11.6); b.box(walls,0,4.15,0,19,7.9,11.1)
  for(const [y,h,d,c] of [[.5,.24,.2,cream],[4.38,.32,.35,blue],[4.6,.12,.4,gold],[7.85,.42,.55,trim],[8.12,.22,.7,blue]]) b.box(c,0,y,0,19+d,h,11.1+d)
  roof(8.25,10.45,6.5,3.5,14)
  function pane(x,y,w,h,door=false) {
    b.box(blue,x,y,0,w+.35,h+.35,.28); b.box(gold,x,y,-.16,w+.1,h+.12,.08)
    glass.box(0xffffff,x,y,-.22,w,h,.08)
    for(let i=-1;i<=1;i++) b.box(cream,x+w*i/3,y,-.31,.067,h,.085)
    b.box(cream,x,y+h*.2,-.32,w,.08,.09); b.box(trim,x,y-h/2-.09,-.22,w+.48,.16,.4)
    if(door) for(const s of [-1,1]) {
      b.box(oak,x+s*w*.25,.87,-.34,w*.49,1.1,.14); b.box(blue,x+s*w*.25,.87,-.43,w*.4,.77,.06)
      b.rod(gold,[x+s*.18,1.49,-.5],[x+s*.18,2.12,-.5],.052)
    }
  }
  for(const [x,z,a,n] of [[0,-5.56,0,5],[0,5.56,Math.PI,5],[-9.51,0,Math.PI/2,3],[9.51,0,-Math.PI/2,3]]) {
    b.at(x,0,z,a); glass.at(x,0,z,a)
    for(let i=-(n-1)/2;i<=(n-1)/2;i++) {
      const f=i*3.72, entry=a===0 && !i
      pane(f,entry?2.04:2.27,entry?3:2.82,entry?3.4:2.55,entry)
      if(a!==0 || Math.abs(i)>1) pane(f,6.27,2.32,2.02)
      for(const s of [-1,1]) {
        b.box(trim,f+s*1.79,4.18,0,.16,7.2,.34)
        b.box(blue,f+s*1.79,.82,-.06,.24,.83,.46)
      }
    }
  }
  b.at(); glass.at()
  for(const s of [-1,1]) {
    // Scalloped canvas awnings, lanterns and brass support arms
    for(let i=0;i<17;i++) {
      const x=s*(2.03+i*.44),c=i%2?trim:cyan
      b.box(c,x,3.97,-6.58,.445,.11,2.06,-.31)
      b.box(c,x,3.5,-7.56,.445,.37,.1); b.oval(c,x,3.31,-7.56,.224,.15,.053)
    }
    for(const x of [s*1.98,s*9.12]) {
      b.rod(gold,[x,2.94,-5.74],[x,3.57,-7.52],.045)
      b.rod(blue,[x,3.3,-6.68],[x,3.91,-6.68],.04)
      light.box(0xffe3a3,x,3.04,-6.68,.43,.6,.43)
      for(const y of [2.7,3.38]) b.box(blue,x,y,-6.68,.56,.11,.56)
    }
    for(let i=0;i<10;i++) {
      const x=s*(.46+i*.95),y=7.94-.62*Math.sin(Math.PI*(i+.5)/10)
      b.face([gold,0xef5940,cyan,cream][i%4],[x-.42,y,-6.21],[x+.42,y,-6.21],[x,y-.7,-6.21])
      b.rod(blue,[x-.5,y,-6.23],[x+.5,y,-6.23],.022)
    }
  }
  b.box(blue,0,5.58,-5.97,10.28,1.98,.47)
  enamel(group,'蓝 潮 海 上 精 品 店',0,5.58,-6.22,10.15,1.83,Math.PI)
  enamel(group,'FISHING   /   HOME',0,4.1,-6.05,3.59,.52,Math.PI)
  b.box(cream,0,11.47,0,3.8,2.62,3.62)
  for(const s of [-1,1]) {
    glass.box(trim,0,11.97,s*1.84,3.29,1.15,.1); glass.box(trim,s*1.93,11.97,0,.1,1.15,3.29)
    for(const t of [-1,1]) b.box(blue,s*1.76,11.98,t*1.74,.33,1.66,.33)
  }
  roof(12.85,2.55,2.37,1.86,7)
  b.rod(gold,[0,14.4,0],[0,16,0],.097); b.oval(gold,0,15.83,0,1.62,.74,.32)
  b.face(gold,[1,15.83,0],[2.35,16.76,0],[2.35,14.9,0]); b.oval(blue,-.9,16,-.26,.133,.133,.092)
  b.face(0xf5932b,[-.85,16.12,0],[.75,17,0],[.7,16.12,0])
  const obstacles=[]
  for(const s of [-1,1]) {
    obstacles.push([s*6.8,-7.25,1.62,1.03],[s*10.7,-3.4,.95,.96],[s*10.93,-7.71,2.35,1.01],[s*4,-8.4,1.54,1.02])
    for(const a of [-1,1]) cargo.rod(oak,[s*10.93+a*1.75,-.17,-7.71],[s*10.93+a*1.75,2.94,-7.71],.105)
    cargo.rod(oak,[s*10.93-2,2.69,-7.71],[s*10.93+2,2.69,-7.71],.105)
    for(let i=0;i<7;i++) {
      const x=s*10.93+(i-3)*.47,y=1.58+.14*Math.sin(i*3.7)
      cargo.rod(0xc99e68,[x,y,-7.71],[x,2.77,-7.71],.023)
      cargo.oval(i%2?0xcf7538:0xe8b066,x,y,-7.71,.19,.54,.113)
      cargo.face(0xcc6932,[x,y+.33,-7.71],[x-.22,y+.76,-7.71],[x+.22,y+.76,-7.71])
      cargo.oval(blue,x+.035,y-.32,-7.807,.04,.04,.03)
      for(let j=0;j<3;j++) cargo.box(cream,x,y+.14*j-.15,-7.82,.24,.031,.02,0,0,.38)
    }
    for(const [x,y] of [[3.44,.48],[4.55,.48],[4,1.44]]) {
      cargo.box(0xb36532,s*x,y,-8.4,1.07,.96,1.03)
      for(let i=-2;i<=2;i++) cargo.box(i%2?0xca8340:0xe8a460,s*x+i*.2,y,-8.925,.183,.85,.04)
      for(const a of [-1,1]) cargo.box(oak,s*x,y+a*.405,-8.4,1.12,.12,1.13)
      cargo.box(0x914924,s*x,y,-8.97,1.21,.11,.06,0,0,s*.65)
    }
    for(let j=0;j<4;j++) {
      const x=s*(8.36+j*.41),y=.78+Math.cos(j)*.18
      cargo.oval(j%2?0xf24424:0xffb02e,x,y,-7,.2,.36,.2); cargo.oval(trim,x,y,-7,.21,.13,.21)
      cargo.rod(oak,[x,y,-7],[x,2.85,-6.1],.02)
    }
  }
  b.mount(group,'Arcade · enamel and brass',finish('grain',{side:T.DoubleSide}))
  tile.mount(group,'Cobalt glazed roof',finish('stone',{side:T.DoubleSide,roughness:.45}))
  cargo.mount(group,'Market · crates, floats and dried fish',finish('wood',{side:T.DoubleSide}))
  const panes=finish('glass',{roughness:.23,emissive:0xffac3c}), bulbs=finish('glass',{emissive:0xffaf3e})
  glass.mount(group,'Shop windows',panes); light.mount(group,'Arcade lanterns',bulbs)
  const lamp=new T.PointLight(0xffaa45,0,10,1.7); lamp.position.set(0,3.7,-7.45); group.add(lamp)
  const daylight=new T.Color(0x258aa6),evening=new T.Color(0xb06d32)
  group.setNight=k=>{
    panes.color.copy(daylight).lerp(evening,k); panes.emissiveIntensity=k*1.14
    bulbs.emissiveIntensity=.16+3*k; lamp.intensity=k*31
  }
  group.setNight(0); group.obstacles=obstacles
  return group
}
