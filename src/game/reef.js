import * as T from 'three'
import pack from './reefPack.json' with {type:'json'}
const cache = new Map()
export function reef(id,h=1){
  if(!cache.has(id)){
    const [points,indices]=pack[id]
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(points.map(n=>n*.0001),3))
    g.setIndex(indices);g.computeVertexNormals()
    const uv=[]
    for(let i=0;i<points.length;i+=3) uv.push(points[i]*.0001,points[i+1]*.0001)
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.name=id
    cache.set(id,g)
  }
  return h===1?cache.get(id):cache.get(id).clone().scale(h,h,h)
}
export function shellRoof(radius,flutes){
  const g=new T.SphereGeometry(radius,flutes*6,17,0,Math.PI*2,0,Math.PI/2),p=g.attributes.position
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),z=p.getZ(i),t=p.getY(i)/radius
    const f=1+.105*Math.cos(flutes*Math.atan2(z,x))*(1-t)+.07*Math.sin(2*Math.PI*t)
    p.setXYZ(i,x*f,radius*(.78*t+.22*t**4),z*f)
  }
  g.computeVertexNormals();return g
}
