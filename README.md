# 奇幻岛屿 · WebGL 海岛捕鱼游戏

## 游戏简介

《奇幻岛屿》是一个跑在浏览器里的 3D 海岛捕鱼游戏，用 Vue 3 和 three.js 手工搭建，没有用任何游戏引擎。海面由多组方向波叠加，波峰翻出白沫，浅滩青绿随水深沉入深蓝；天空、云、星星、珊瑚与海草全是程序化生成。

玩法是驾船出海、看准鱼群撒网，卖鱼换钱升级渔具；越往深海鱼越大也越危险，傍晚要赶回小岛躲海啸，集齐时光胶囊碎片才能驶入神秘海域。场景里上千个物体都套了自研着色器：鱼身有菱形鳞片，木头有年轮，撒网命中的水面会荡开涟漪。

技术栈：**Vue 3 + Vite + three.js**，全部画面实时渲染，没有用任何游戏引擎。

## 玩法

- 开船在两座小岛之间巡游，用渔具捕捞海里的鱼群
- 把鱼带回岛上商店卖掉，攒钱升级渔具
- 渔具单线升级：徒手 → 鱼竿 → 鱼饵 → 高级鱼竿 → 渔网 → 黄金渔网
- 每次升级获得一枚时光胶囊碎片，集齐后解锁东侧外海的神秘海域

## 操作

| 按键 | 作用 |
| --- | --- |
| `W` `A` `S` `D` | 航行 |
| `Shift` | 加速 |
| `空格` | 捕鱼（撒网 / 抛竿） |
| 鼠标右键拖动 | 转视角 |
| `Z` | 使用鱼饵 |
| `1` ~ `6` | 切换已解锁的渔具 |
| `Tab` | 岛上进商店 / 切换视角 |
| `Esc` | 暂停 |

## 本地运行

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # 产物在 dist/
```

## 目录结构

```
src/
  App.vue                主界面：开始页 / HUD / 商店 / 暂停
  components/
    StartScene.vue       开始界面 3D 场景
    CapsulePuzzle.vue    时光胶囊拼图
  game/
    config.js            全部数值配置（海洋、岛屿、鱼、渔具、神秘海域）
    engine.js            游戏引擎：渲染循环、输入、捕鱼逻辑、昼夜循环
    ocean.js             海水 / 天空 / 云 / 星星 / 海草 / 珊瑚 / 海底
    water.js             海面着色器（波峰白沫、船体切水）
    fishingShader.js     捕鱼涟漪特效着色器
    objectShaders.js     全场景物体着色器（鱼鳞、木纹、沙粒、羽毛…）
    creatures.js         鱼、鱼群、水母、海龟、鲨鱼、海鳗、海鸥
    boat.js / character.js / heroModel.js   船与角色
    homeIsland.js / villa.js / flora.js     岛屿、木屋、植被
    mystic.js            神秘海域与漩涡
    shells.js / audio.js / utils.js         贝壳、音效、工具函数
public/
  models/                glTF 模型与贴图（船、鲨鱼、建筑、植被…）
```

## 渲染上的几个点

整个场景没有一张烘焙好的贴图去"画"材质细节，细节都是着色器实时算出来的：

- **海水**：顶点位移叠加多组方向波，片元按深度混合浅滩青绿与深海蓝，波峰处加白沫；菲涅尔决定反射强度
- **物体着色器**（`objectShaders.js`）：通过 `material.onBeforeCompile` 往 three.js 标准材质里注入 GLSL，不替换材质，所以原有的 PBR、阴影、雾、ACES 色调映射全部照旧，颜色不会偏。注入点分别改 `diffuseColor`（纹理）、`normal`（凹凸）、`roughnessFactor`（各向异性）
- **用到的公式**：Schlick 菲涅尔近似 `F = F0 + (1-F0)(1-cosθ)^5`、值噪声、三平面投影 `w = |n|^4`、屏幕空间导数 bump、用 `fwidth` 做程序化 mipmap 防止远处摩尔纹
- **捕鱼涟漪**：解析的二维圆柱波 `h(r,t) = sin(k(r-ct))·e^(-1.7r)/(1+2.4r)`，法线由解析导数求得，配菲涅尔与 Blinn-Phong 高光

## License

仅用于学习与个人练习。
