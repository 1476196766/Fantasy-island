import { TOOL_LEVELS } from './config.js'

// Home coordinates are measured from the centre of the floor. A zero footprint
// means a wall hanging or a walkable textile, not an invisible collider.
export const FURNITURE = [
  ['plant','椰风盆栽','绿植',150, -5.94,3.9, .46,.46],
  ['print','落日帆影挂画','客厅',260, 3.2,-5.24, 0,0],
  ['rug','潮汐编织地毯','客厅',380, 3.2,-2.18, 0,0],
  ['stool','藤编餐椅一对','餐厅',460, -3.65,2.5, .52,.49],
  ['curtain','海盐蓝双开窗帘','卧室',520, -3.6,-5.12, 0,0],
  ['night','黄铜拉手床头柜','卧室',650, -1.55,-4.24, .49,.46],
  ['lamp','暖光落地灯','客厅',720, 5.64,-3.62, .38,.38],
  ['coffee','胡桃木茶几','客厅',850, 3.2,-1.67, 1.02,.53],
  ['table','白橡木餐桌','餐厅',1200, -3.65,2.5, 1.22,.62],
  ['books','航海藏书架','书房',1450, 4.8,4.75, 1.18,.43,Math.PI],
  ['desk','海图写字台','书房',1650, 5.96,1.65, 1.26,.57,-Math.PI/2],
  ['wardrobe','百叶双门衣柜','卧室',2100, -6.15,-2.38, 1.18,.54,Math.PI/2],
  ['sofa','珊瑚湾三人沙发','客厅',2600, 3.2,-3.89, 1.85,.81],
  ['bed','云朵软包双人床','卧室',3200, -3.6,-3.13, 1.38,1.83]
].map(([id,name,category,price,x,z,hw,hd,yaw=0])=>({id,name,category,price,x,z,hw,hd,yaw}))

export function upgradeQuote(current, target) {
  if (!Number.isInteger(current) || current < 0 || !Number.isInteger(target) || target <= current || target >= TOOL_LEVELS.length) return null
  const items = TOOL_LEVELS.slice(current+1,target+1)
  return { items, cost: items.reduce((sum, item) => sum + item.cost, 0) }
}

export function shelfAt(x,z) {
  if (!Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x)>7 || Math.abs(z)>5.5) return ''
  if (Math.abs(x)<1.55 && z>3.52) return 'exit'
  if (z < -4.98 || z > 3.58) return ''
  // Include the two floor markers and the walkable edges of the rear shelves.
  if (x <= -2.12 || (z < -2.38 && x <= -.55)) return 'gear'
  if (x >= 2.12 || (x >= 1.66 && z >= 1.32 && z <= 2.78) || (z < -2.38 && x >= .55)) return 'furniture'
  return ''
}
