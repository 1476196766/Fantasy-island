import * as T from 'three'
import { Batch, finish, randomSeries, tau } from './islandMesh.js'

// Each articulation is one draw for the entire colony, not one draw per limb.
export function shoreCrabs(parent, ground, trunks) {
  const rand=randomSeries(7964), body=new Batch(), feet=[new Batch(),new Batch()], claws=new Batch()
  const red=0xe03c21, ruby=0xbf3018, coral=0xff6739, pearl=0xffdaac
  body.oval(ruby,0,.194,0,.352,.148,.266)
  body.oval(coral,0,.247,0,.327,.129,.249)
  body.oval(pearl,0,.154,.041,.279,.078,.235)
  for(const s of [-1,1]) {
    body.rod(ruby,[s*.128,.27,.145],[s*.15,.41,.194],.04)
    body.oval(0x422729,s*.15,.421,.198,.067,.082,.066)
    body.oval(0xfff9e8,s*.145,.455,.248,.023,.026,.019)
    for(let j=0;j<3;j++) {
      body.oval(0xffb85b,s*(.091+j*.055),.368-j*.017,-.016-j*.028,.031,.014,.022)
      const z=(j-1)*.157, joint=[s*(.47-.023*j),.224,z*1.5]
      const leg=feet[(j+(s>0?1:0))%2]
      leg.rod(red,[s*.194,.159,z*.64],joint,.041)
      leg.rod(ruby,joint,[s*(.548-j*.019),.026,z*1.78],.026)
    }
    claws.rod(red,[s*.233,0,.099],[s*.42,.04,.259],.051)
    claws.oval(coral,s*.42,.103,.326,.12,.107,.118)
    claws.rod(coral,[s*.44,.104,.341],[s*.34,.231,.413],.044)
    claws.rod(pearl,[s*.394,.066,.36],[s*.291,.102,.44],.039)
  }
  const colony=new T.Group(), material=finish('grain',{roughness:.56})
  colony.name='Fiddler crabs'; parent.add(colony)
  const starts=[[3.74,-27.58],[-3.16,-29.54],[-5.21,-22.34],[6.24,-24.13],[16,-22],[-22,-17],[-26,3],[27,-7],[24,15],[-21,19],[9,27],[-8,28]]
  const crabs=starts.map(([x,z])=>({x,z,yaw:rand(0,tau),phase:rand(0,tau),size:rand(.8,1.17),speed:rand(.24,.52),turn:rand(1,4)}))
  function batch(b,name) {
    const m=new T.InstancedMesh(b.geometry(),material,crabs.length)
    m.instanceMatrix.setUsage(T.DynamicDrawUsage);m.name=name
    m.boundingSphere=new T.Sphere(new T.Vector3(),34)
    colony.add(m);return m
  }
  const parts=[batch(body,'Carapace'),batch(feet[0],'Stride A'),batch(feet[1],'Stride B'),batch(claws,'Pincers')]
  const p=new T.Object3D()
  function update(dt,time,distance) {
    colony.visible=distance<77
    if (!colony.visible) return
    crabs.forEach((c,i)=>{
      const walking=Math.sin(time*.83+c.phase)>-.44
      c.turn-=dt
      if(c.turn<0) {c.yaw+=rand(-1.3,1.3); c.turn=rand(2,6)}
      if(walking) {
        const x=c.x+Math.cos(c.yaw)*c.speed*dt, z=c.z-Math.sin(c.yaw)*c.speed*dt
        const r=Math.hypot(x,z)
        if(r>32.7||r<22.3||ground(x,z)>.17||(z<0 && Math.abs(x)<2.25)||trunks.some(t=>Math.hypot(t.x-x,t.z-z)<t.r+1.3)) c.yaw+=Math.PI
        else {c.x=x;c.z=z}
      }
      const y=ground(c.x,c.z), k=walking?Math.sin(time*15+c.phase):0
      p.scale.setScalar(c.size)
      for(let j=0;j<4;j++) {
        const h = j===0 ? .012+Math.abs(k)*.012 : j===3 ? .194+.028*Math.sin(3*time+c.phase) : .012
        p.position.set(c.x,y+h*c.size,c.z)
        p.rotation.set(j===3?.15*Math.sin(time*3+c.phase):0,c.yaw,j===1?.056*k:j===2?-.056*k:0,'YXZ')
        p.updateMatrix();parts[j].setMatrixAt(i,p.matrix)
      }
    })
    for(const m of parts) m.instanceMatrix.needsUpdate=true
  }
  update(0,0,0)
  return update
}
