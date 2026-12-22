import { Box3, Vector3, Matrix4, BufferGeometry, BufferAttribute, Ray, DoubleSide, Line3 } from 'three'
import { MeshBVH } from 'three-mesh-bvh'

// Snapshot the built scene (including merged meshes and instanced treasure) before
// adding the playable character and non-solid guidance/particles. Doors move separately.
export class KingdomSolids {
  constructor(k) {
    // 宫殿外层大门会随剧情转动，单独做动态碰撞盒；其余场景烘成静态 BVH
    const doors = k.gateDoors || []
    const ignored=new Set([k.sea,k.sky,k.rays,k.footShadow,k.curtain,k.princess.root,k.crabs,k.islandStars,...doors.map(d=>d.hinge)])
    const parts=[], m=new Matrix4()
    let n=0
    k.scene.updateMatrixWorld(true)
    function gather(o){
      if(ignored.has(o))return
      if(o.isMesh && !o.isSkinnedMesh){
        const g=o.geometry, count=o.isInstancedMesh?o.count:1
        for(let i=0;i<count;i++){
          if(o.isInstancedMesh){o.getMatrixAt(i,m);m.premultiply(o.matrixWorld)}else m.copy(o.matrixWorld)
          parts.push([g,m.clone()]);n+=g.index?.count??g.attributes.position.count
        }
      }
      o.children.forEach(gather)
    }
    gather(k.scene)
    const vertices=new Float32Array(n*3), v=new Vector3()
    let offset=0
    for(const [g,transform] of parts){
      const p=g.attributes.position, index=g.index
      for(let j=0;j<(index?.count??p.count);j++){
        v.fromBufferAttribute(p,index?index.getX(j):j).applyMatrix4(transform).toArray(vertices,offset);offset+=3
      }
    }
    const geometry=new BufferGeometry().setAttribute('position',new BufferAttribute(vertices,3))
    this.tree=new MeshBVH(geometry,{maxLeafSize:12})
    this.doors=doors.map(({hinge})=>({hinge,box:new Box3()}))
    this.ray=new Ray();this.bounds=new Box3();this.axis=new Line3()
    this.a=new Vector3();this.b=new Vector3();this.normal=new Vector3()
    this.refresh(k)
  }
  refresh(k){
    for(const d of this.doors){
      if(d.angle!==d.hinge.rotation.y){
        d.hinge.updateWorldMatrix(true,true);d.box.setFromObject(d.hinge,true);d.angle=d.hinge.rotation.y
      }
    }
    this.npc=k.princess.root.getWorldPosition(this.npc||new Vector3())
  }
  // Capsule, swept in steps smaller than the radius. Remove only inward velocity.
  move(p,velocity,dt,walking=false){
    const steps=Math.max(1,Math.ceil(velocity.length()*dt/.19))
    const radius=walking?.36:.49, extent=walking?.30:.34
    const {bounds,axis,a,b,normal}=this
    const push=(dist,r=radius)=>{
      if(dist>=r || dist<1e-8)return
      normal.subVectors(b,a).normalize()
      if(walking){normal.y=0;if(normal.lengthSq()<.04)return;normal.normalize()}
      const amount=r-dist+.0002
      p.addScaledVector(normal,amount);axis.start.addScaledVector(normal,amount);axis.end.addScaledVector(normal,amount)
      velocity.addScaledVector(normal,-Math.min(0,velocity.dot(normal)))
      changed=true
    }
    let changed
    const test={intersectsBounds:box=>box.intersectsBox(bounds),intersectsTriangle:tri=>{
      const dist=tri.closestPointToSegment(axis,a,b)
      if(walking && a.y<p.y+.12)return false
      push(dist);return false
    }}
    for(let i=0;i<steps;i++){
      p.addScaledVector(velocity,dt/steps)
      axis.start.copy(p);axis.start.y+=(walking?.69:0)-extent
      axis.end.copy(axis.start);axis.end.y+=2*extent
      for(let pass=0;pass<4;pass++){
        changed=false
        bounds.min.copy(axis.start).addScalar(-radius);bounds.max.copy(axis.end).addScalar(radius)
        this.tree.shapecast(test)
        for(const {box} of this.doors){
          if(!box.intersectsBox(bounds))continue
          box.clampPoint(p,a);axis.closestPointToPoint(a,true,b);push(a.distanceTo(b))
        }
        axis.closestPointToPoint(this.npc,true,b);a.copy(this.npc);push(a.distanceTo(b),radius+.5)
        if(!changed)break
      }
    }
  }
  distance(origin,dir,far){
    this.ray.set(origin,dir)
    let limit=this.tree.raycastFirst(this.ray,DoubleSide,0,far)?.distance??far
    for(const {box} of this.doors)if(this.ray.intersectBox(box,this.a))limit=Math.min(limit,origin.distanceTo(this.a))
    return limit
  }
}
