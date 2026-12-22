/**
 * ============================================================
 *  人鱼王国 · 数值与内容配置
 * ------------------------------------------------------------
 *  所有可调数值集中在这里：水下沉睡之城的坐标、珠宝种类、
 *  钥匙碎片目标、对白文本。
 *  场景与玩法代码（mermaidKingdom.js / mermaid.js）只读这份表。
 * ============================================================
 */

// ---------- 场景布局（单位：米） ----------
export const KINGDOM = {
  seaLevel: 0,
  seabedY: -40,            // 海底基准高度
  island: { x: 0, z: 150, r: 18, top: 2.0 },   // 出生的小海岸岛（r=半径, top=岛顶高度）
  city: { x: 0, z: -10, r: 190 },    // 城中心（广场）：把城摊开，房子才排得开
  palace: { x: 0, z: -74 },          // 公主宫殿（最豪华的那座）
  cage: { x: 0, y: -30.5, z: -74 },  // 囚禁公主的笼子（宫殿前的祭坛上）
  diveLine: 10,            // 入水多少秒后触发第二段剧情
  spawnFacing: Math.PI,    // 出生朝向（面向城市）
}

// ---------- 钥匙碎片 ----------
export const KEY = {
  target: 20000,           // 集满换钥匙（与黄金渔网同价位）
  pickupRadius: 4.2,       // 空格拾取半径
  magnetRadius: 9,         // 靠近时珠宝会主动飘向玩家
}

// ---------- 珠宝种类 ----------
// value : 拾取后折算的钥匙碎片
// shape : gem 刻面宝石 / pearl 珍珠 / necklace 项链 / shell 贝壳币 / crown 王冠碎片
// weight: 在海底随机分布里的权重（越大越多）
export const JEWELS = [
  { id: 'shellcoin', name: '贝壳币',     value: 25,  color: '#ffe6c8', emissive: '#ffd8a8', shape: 'shell',    size: 0.42, weight: 18 },
  { id: 'pearl',     name: '珍珠',       value: 60,  color: '#fffaf0', emissive: '#ffe9c9', shape: 'pearl',    size: 0.30, weight: 22 },
  { id: 'aqua',      name: '海蓝宝',     value: 90,  color: '#8fe8ff', emissive: '#4fd4ff', shape: 'gem',      size: 0.34, weight: 16 },
  { id: 'amethyst',  name: '紫水晶',     value: 120, color: '#c8a6ff', emissive: '#a06bff', shape: 'gem',      size: 0.34, weight: 13 },
  { id: 'emerald',   name: '祖母绿',     value: 160, color: '#7dffc4', emissive: '#20e08c', shape: 'gem',      size: 0.36, weight: 10 },
  { id: 'ruby',      name: '红宝石',     value: 200, color: '#ff8fa3', emissive: '#ff2f5e', shape: 'gem',      size: 0.36, weight: 9 },
  { id: 'sapphire',  name: '蓝宝石',     value: 240, color: '#8fb8ff', emissive: '#2f6bff', shape: 'gem',      size: 0.36, weight: 8 },
  { id: 'moonstone', name: '月光石',     value: 300, color: '#dfe9ff', emissive: '#9ec6ff', shape: 'gem',      size: 0.32, weight: 5 },
  { id: 'goldpearl', name: '金珍珠',     value: 380, color: '#ffe08a', emissive: '#ffb300', shape: 'pearl',    size: 0.34, weight: 4 },
  { id: 'diamond',   name: '钻石',       value: 520, color: '#eafcff', emissive: '#7fe4ff', shape: 'gem',      size: 0.38, weight: 3 },
  { id: 'necklace',  name: '珍珠项链',   value: 700, color: '#fff3d6', emissive: '#ffd27a', shape: 'necklace', size: 0.55, weight: 2 },
  { id: 'crown',     name: '王冠碎片',   value: 1200, color: '#ffe9a8', emissive: '#ffc233', shape: 'crown',   size: 0.46, weight: 1 },
]

/** 海底一共铺多少件珠宝（按 weight 分配，凑不满的补贝壳币） */
export const JEWEL_COUNT = 900

/** 人鱼王国岛屿周边海底额外多铺的珠宝数量（环岛一圈，刚下潜就能看到成片宝光） */
export const ISLAND_JEWELS = 130

// ---------- 对白 ----------
// 第一段：刚踏上人鱼王国的海岸
export const DIALOGUE_INTRO = [
  '欢迎您进入大海深处，人鱼王国。',
  '你会迎来许多不一样的体验。',
  '你获得了一项潜水技能。',
  '鼠标点击即可收下这张技能卡，并应用它。',
  '你将能够进入海底深处游玩，说不定会有什么奇遇呢。',
]

// 第二段：入水十秒后
export const DIALOGUE_QUEST = [
  '人鱼王国的公主被掳走了，现在被困在海底宫殿最中间的寝殿里。',
  '希望你能帮忙救出她。',
  '拾取人鱼王国的贝壳、珍珠以及钻石等珠宝，会自动兑换为钥匙碎片。',
  '游近珠宝，按住空格就能连续拾取。凑齐碎片就能换到打开宫殿大门的钥匙。',
]

// ---------- 技能卡 ----------
export const SKILL = {
  name: '潜水技能',
  sub: 'MERMAID DIVE',
  desc: '穿戴上潜水装备，自由潜入深海',
  hint: '按 Tab 潜入海底',
}
