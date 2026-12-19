// Small indexed, vertex-coloured batches. Reuse unit meshes during construction;
// no Object3D, material or draw call per tile, petal, picket or window bar.
import * as T from 'three'

const cube = new T.BoxGeometry()
const sphere = new T.SphereGeometry(1, 10, 7)
const bud = new T.IcosahedronGeometry(1, 0)
const pipe = new T.CylinderGeometry(1, 1, 1, 8)
const up = new T.Vector3(0, 1, 0)
const colors = new Map()
function tint(c) {
  if (c.isColor) return c
  if (!colors.has(c)) colors.set(c, new T.Color(c))
  return colors.get(c)
}
export const tau = Math.PI * 2
export function randomSeries(seed) {
  return (lo = 0, hi = 1) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return lo + (hi - lo) * seed / 4294967296
  }
}
export function finish(kind = 'grain', props = {}) {
  const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: .8, ...props })
  mat.userData.oshKind = kind
  return mat
}
export class Batch {
  constructor() {
    this.xyz = []; this.rgb = []; this.indices = []; this.frame = new T.Matrix4()
    this.p = new T.Vector3(); this.m = new T.Matrix4(); this.q = new T.Quaternion()
  }
  // Local facade frame, default normal faces -Z (the landing beach).
  at(x = 0, y = 0, z = 0, yaw = 0) {
    this.frame.makeRotationY(yaw).setPosition(x, y, z)
  }
  part(g, color, x, y, z, w = 1, h = 1, d = 1, rotation) {
    const a = g.attributes.position, index = g.index, c = tint(color)
    const base = this.xyz.length / 3
    this.m.compose(this.p.set(x,y,z), rotation || this.q.identity(), new T.Vector3(w,h,d)).premultiply(this.frame)
    for (let i = 0; i < a.count; ++i) {
      this.p.fromBufferAttribute(a,i).applyMatrix4(this.m)
      this.xyz.push(this.p.x,this.p.y,this.p.z)
      this.rgb.push(c.r,c.g,c.b)
    }
    for (let i = 0; i < (index?.count ?? a.count); i++) this.indices.push(base + (index ? index.getX(i) : i))
  }
  box(c,x,y,z,w,h,d,rx=0,ry=0,rz=0) {
    this.part(cube,c,x,y,z,w,h,d,this.q.setFromEuler(new T.Euler(rx,ry,rz)))
  }
  oval(c,x,y,z,w,h,d,low=false) { this.part(low ? bud : sphere,c,x,y,z,w,h,d) }
  rod(c,a,b,r) {
    const v = new T.Vector3(b[0]-a[0],b[1]-a[1],b[2]-a[2]), len = v.length()
    this.part(pipe,c,(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2,r,len,r,this.q.setFromUnitVectors(up,v.normalize()))
  }
  face(c,...points) {
    const base = this.xyz.length / 3
    for (let i = 0; i < points.length; i++) {
      const col = tint(Array.isArray(c) ? c[i] : c)
      this.p.fromArray(points[i]).applyMatrix4(this.frame)
      this.xyz.push(this.p.x,this.p.y,this.p.z); this.rgb.push(col.r,col.g,col.b)
      if (i >= 2) this.indices.push(base,base+i-1,base+i)
    }
  }
  geometry() {
    const g = new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(this.xyz,3))
    g.setAttribute('color',new T.Float32BufferAttribute(this.rgb,3))
    g.setIndex(this.indices); g.computeVertexNormals(); g.computeBoundingSphere()
    return g
  }
  mount(parent,name,material) {
    const mesh = new T.Mesh(this.geometry(),material)
    mesh.name = name; mesh.castShadow = mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }
}
export function instances(parent,name,geometry,material,poses) {
  const mesh = new T.InstancedMesh(geometry,material,poses.length)
  mesh.name = name
  const transform = new T.Object3D()
  for (const [i, [x,y,z,yaw,scale,color,pitch=0,roll=0]] of poses.entries()) {
    transform.position.set(x,y,z); transform.rotation.set(pitch,yaw,roll,'YXZ')
    transform.scale.setScalar(scale); transform.updateMatrix()
    mesh.setMatrixAt(i,transform.matrix)
    if (color != null) mesh.setColorAt(i,tint(color))
  }
  mesh.computeBoundingSphere(); parent.add(mesh)
  return mesh
}
