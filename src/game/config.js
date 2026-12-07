/**
 * ============================================================
 *  奇幻岛屿 · 数值配置表
 *  所有可调数值集中在这里，方便平衡性调整
 * ============================================================
 */

// ---------- 海洋与场景 ----------
export const OCEAN = {
  seaLevel: 0,          // 海面高度 y
  seaSize: 1900,        // 海面平面尺寸（必须小于相机远裁剪/sky 半径，否则边缘会被切出一条硬岸线）
  waveAmp: 0.42,        // 波浪幅度（柔和涌动，不破坏通透感）
  floorDepth: -5.4,     // 海底深度（浅一些 → 沙底与珊瑚清晰可见）
  floorRadius: 900,     // 海底范围半径
  fogNear: 260,         // 雾近
  fogFar: 1150,         // 雾远
  worldRadius: 700,     // 鱼/生物的游动范围半径
  dayDuration: 300,     // 一天秒数（未使用，固定白天）
}

// ---------- 海岛定位（海面着色器需要知道浅滩位置） ----------
export const ISLAND = {
  x: 0,
  z: 120,
  beachRadius: 40,      // 沙滩半径
  shoalRadius: 96,      // 水下沙洲半径（决定浅滩青绿色的范围）
}

// ---------- 天空配色（固定晴天） ----------
export const SKY = {
  dayTop: '#0f66b8',        // 天空顶部（干净的海蓝）
  dayHorizon: '#bfe7f2',    // 海平线（近水汽的淡青）
  duskTop: '#352a6e',
  duskHorizon: '#ff9e5e',
  nightTop: '#070d2e',
  nightHorizon: '#182550',
  sunColor: '#fff8e1',
  moonColor: '#dbe6ff',
  starCount: 240,
}

// ---------- 海面配色（热带浅海 + 深海过渡） ----------
export const SEA = {
  deep: '#0a4159',      // 深海蓝绿（远海）
  mid: '#0b7893',       // 中层水色
  shallow: '#2fcdb9',   // 浅滩青绿（沙底透出的颜色）
  foam: '#f5feff',      // 泡沫/浪花
  horizon: '#9ecddb',   // 远处融入天际的水色（越接近天空地平线色，衔接越自然）
  caustic: '#d8fcf0',   // 水下焦散光色
}

// ---------- 鱼种类定义 ----------
// size : 1 小鱼（徒手可捕）/ 2 中型 / 3 大型 / 4 稀有巨物
// price: 固定单价（同一种鱼永远是同一个价钱，不再随机浮动）
//       价格严格按体型递增：小鱼 50~155 / 中型 220~500 / 大型 700~1200 / 巨物 1600~2400
// speed: [最低, 最高] 游速 m/s
// scale: [最低, 最高] 体型缩放
// 花纹：stripes 竖条纹 / spots 圆斑，颜色互不重复，避免两条不同的鱼长得一模一样
export const FISH_TYPES = [
  // ----- 小鱼（体型 0.28~0.46，50~155 金币） -----
  { id: 'clown',     name: '小丑鱼',   size: 1, price: 50,   speed: [2.4, 3.4], color: '#ff6a00', accent: '#fff1d6', stripes: true,  scale: [0.34, 0.44] },
  { id: 'yellow',    name: '黄雀鲷',   size: 1, price: 65,   speed: [2.6, 3.6], color: '#ffd400', accent: '#fff6b0', stripes: false, scale: [0.32, 0.42] },
  { id: 'cyan',      name: '青纹灯鱼', size: 1, price: 80,   speed: [3.2, 4.2], color: '#00d5e0', accent: '#c9feff', stripes: true,  scale: [0.30, 0.38] },
  { id: 'tang',      name: '蓝唐鱼',   size: 1, price: 95,   speed: [3.0, 4.0], color: '#1b6dff', accent: '#ffd60a', stripes: false, scale: [0.36, 0.46] },
  { id: 'butterfly', name: '蝴蝶鱼',   size: 1, price: 110,  speed: [2.8, 3.8], color: '#ff4fa3', accent: '#ffffff', stripes: true,  scale: [0.30, 0.40] },
  { id: 'purple',    name: '紫罗兰鱼', size: 1, price: 130,  speed: [2.2, 3.2], color: '#8b4dff', accent: '#d8c4ff', stripes: false, scale: [0.32, 0.42] },
  { id: 'pink',      name: '粉斑鱼',   size: 1, price: 155,  speed: [1.8, 2.6], color: '#ff8ec7', accent: '#ffffff', spots: true,    scale: [0.30, 0.40] },
  // ----- 中型（体型 0.55~0.82，220~500 金币） -----
  { id: 'angel',     name: '神仙鱼',   size: 2, price: 220,  speed: [2.2, 3.0], color: '#ff2e63', accent: '#ffc2d1', stripes: false, scale: [0.58, 0.72] },
  { id: 'parrot',    name: '鹦嘴鱼',   size: 2, price: 300,  speed: [2.4, 3.2], color: '#00d68f', accent: '#b8ffd9', stripes: false, scale: [0.60, 0.75] },
  { id: 'koi',       name: '锦鲤',     size: 2, price: 400,  speed: [1.9, 2.7], color: '#fff6ec', accent: '#e0242c', stripes: true,  stripeColor: '#e0242c', scale: [0.62, 0.80] },
  { id: 'rainbow',   name: '彩虹鱼',   size: 2, price: 500,  speed: [2.6, 3.4], color: '#d81bff', accent: '#00e5ff', spots: true,    scale: [0.55, 0.68] },
  // ----- 大型（体型 0.92~1.28，700~1200 金币） -----
  { id: 'bluefish',  name: '蓝纹鲷',   size: 3, price: 700,  speed: [2.8, 3.8], color: '#0e8fa8', accent: '#c4ecff', stripes: true,  scale: [0.92, 1.10] },
  { id: 'grouper',   name: '石斑鱼',   size: 3, price: 900,  speed: [1.6, 2.3], color: '#5d7482', accent: '#cfe3ec', spots: true,    scale: [1.00, 1.20] },
  { id: 'tuna',      name: '金枪鱼',   size: 3, price: 1200, speed: [4.2, 5.6], color: '#17335f', accent: '#c8d8f0', stripes: false, scale: [1.05, 1.28] },
  // ----- 巨物（体型 1.35~1.80，1600~2400 金币） -----
  { id: 'shark',     name: '大白鲨',   size: 4, price: 1600, speed: [3.2, 4.4], color: '#8a99a6', accent: '#eef6ff', stripes: false, scale: [1.50, 1.80] },
  { id: 'golden',    name: '黄金鱼王', size: 4, price: 2400, speed: [3.6, 4.8], color: '#ffb800', accent: '#fff3b0', stripes: false, scale: [1.35, 1.60], rare: true },
]

// ---------- 渔具升级表（单线：徒手 → 鱼竿 → 鱼饵 → 高级鱼竿 → 渔网） ----------
// radius   : 捕捞范围（船周围光圈）
// maxCatch : 一次最多捕捞条数
// bait     : 是否解锁鱼饵（Z 键）
// cost     : 从上一级升到本级的金币
// 全部渔具都用空格键施放；高级鱼竿比鱼竿抛得更远、比渔网撒得近
export const TOOL_LEVELS = [
  { level: 0, name: '徒手',     radius: 4.5,  maxCatch: 1, bait: false, cost: 0 },
  { level: 1, name: '鱼竿',     radius: 7.0,  maxCatch: 1, bait: false, cost: 600 },
  { level: 2, name: '鱼饵',     radius: 9.0,  maxCatch: 1, bait: true,  cost: 2000 },
  { level: 3, name: '高级鱼竿', radius: 11.5, maxCatch: 1, bait: true,  cost: 5000 },
  { level: 4, name: '渔网',     radius: 14.0, maxCatch: 5, bait: true,  cost: 10000 },
  { level: 5, name: '黄金渔网', radius: 17.0, maxCatch: 8, bait: true,  cost: 20000 },
]

// ---------- 神秘海域（时光胶囊解锁） ----------
// 位置：两座小岛的东侧外海，已到捕鱼范围的边沿
export const MYSTIC = {
  x: 178,
  z: 34,
  r: 46,              // 迷雾圈半径（未解锁时船会被挡在外面）
  promptR: 74,        // 靠近多少米弹出「是否开启」确认框
  enterR: 13,         // 漩涡入口半径（进入即传送到人鱼王国）
  vortexY: 7,         // 漩涡中心离海面高度
  fragmentTotal: 5,   // 时光胶囊碎片总数（= 需要升级的渔具次数）
}

// ---------- 初始状态 ----------
export const START_GOLD = 0
export const START_FISH_COUNT = 0
