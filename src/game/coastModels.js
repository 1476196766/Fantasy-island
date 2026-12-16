import * as THREE from 'three'
import { harbourBuilding } from './harbour.js'

// All placements are local to the existing collision / interaction frames.
export async function dressCoast(loader, base, home, shop, props, fields, island) {
  const jobs = new Map()
  function place(name, apply) {
    if (!jobs.has(name)) jobs.set(name, [])
    jobs.get(name).push(apply)
  }
  const { group, lampLight, doorLight } = home.villa
  const house = harbourBuilding(false)
  house.position.y = 0.14
  group.clear().add(house, lampLight, doorLight)
  group.userData.building = house
  lampLight.position.set(-3.2, 3.8, -6.45).multiply(house.scale)
  doorLight.position.set(3.1, 2.45, -6.36).multiply(house.scale)
  if (shop) {
    const store = harbourBuilding(true)
    const sign = shop.getObjectByName('shop-sign')
    shop.clear().add(store)
    shop.userData.building = store
    if (sign) {
      sign.scale.setScalar(0.8)
      sign.position.set(0, 4.53, -6.68)
      store.add(sign)
    }
  }
  for (const group of [island, home.group]) {
    for (const palm of group.children.filter(o => o.name === 'palm')) {
      palm.geometry.computeBoundingBox()
      const h = palm.geometry.boundingBox.getSize(new THREE.Vector3()).y
      place('palm-tree', fit => {
        const tree = fit(0, 0, palm.rotation.y, Math.min(10, h))
        tree.position.copy(palm.position)
        tree.position.y -= 0.09
        group.add(tree)
        group.remove(palm)
        palm.geometry?.dispose()
      })
    }
  }
  for (const { name, old, width, depth, yaw, ground, extra } of props) place(name, fit => {
    const obj = fit(width, depth, yaw)
    obj.position.set(old.position.x, ground, old.position.z)
    island.add(obj)
    old.removeFromParent()
    extra?.removeFromParent()
  })
  for (const field of fields) for (const crab of field.children) place('crab', fit => {
    const shell = fit(0.72, 0.58, 0)
    const legs = shell.getObjectByProperty('isMesh', true)
    if (!legs?.morphTargetInfluences?.length) return
    crab.clear().add(shell)
    Object.assign(crab.userData, { legs: [], claws: [], shell, shellBaseY: 0.008, walkingMesh: legs })
  })
  await Promise.all([...jobs].map(async ([name, callbacks]) => {
    try {
      const { scene } = await loader.loadAsync(`${base}coast/${name}.glb`)
      let textured = false
      scene.traverse(o => {
        if (!o.isMesh) return
        if (o.material?.map) textured = true
        o.castShadow = o.receiveShadow = true
      })
      if (!textured) throw Error('模型主体贴图缺失')
      const box = new THREE.Box3().setFromObject(scene, true)
      const size = box.getSize(new THREE.Vector3())
      if (!(size.x > 0 && size.z > 0 && size.y > 0)) throw Error('无效尺寸')
      const center = box.getCenter(new THREE.Vector3())
      function fit(width, depth, yaw, height) {
        const frame = new THREE.Group()
        frame.name = `coast-${name}`
        const model = scene.clone()
        model.position.y -= box.min.y
        if (name !== 'palm-tree') {
          model.position.x -= center.x
          model.position.z -= center.z
        }
        frame.add(model)
        frame.rotation.y = yaw
        const k = height ? height / size.y : Math.min(width / size.x, depth / size.z)
        frame.scale.setScalar(k)
        return frame
      }
      for (const apply of callbacks) apply(fit)
    } catch (err) {
      console.warn(`未替换海岛模型 ${name}`, err)
    }
  }))
}
