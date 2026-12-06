// 海岛捕鱼 · 本地启动服务
// 双击桌面快捷方式时由「启动游戏.vbs」在后台静默调用。
// 作用：把 dist 目录用 HTTP 服务起来（浏览器不允许 file:// 直接加载 3D 模型），
//      再把游戏页面在浏览器里打开。
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(HERE, 'dist')
const PORT = Number(process.env.GAME_PORT || 4173)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
}

if (!fs.existsSync(path.join(ROOT, 'index.html'))) {
  console.error('找不到 dist/index.html —— 请先在项目里执行：npm run build')
  process.exit(1)
}

const server = http.createServer((req, res) => {
  try {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0])
    let filePath = path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath)
    // 防目录穿越
    if (!path.resolve(filePath).startsWith(path.resolve(ROOT))) {
      res.writeHead(403).end('forbidden')
      return
    }
    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
      filePath = path.join(filePath, 'index.html')
    }
    if (!fs.existsSync(filePath)) {
      // 前端路由兜底
      filePath = path.join(ROOT, 'index.html')
    }
    const ext = path.extname(filePath).toLowerCase()
    const type = MIME[ext] || 'application/octet-stream'
    const stat = fs.statSync(filePath)
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': stat.size,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400',
    })
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    fs.createReadStream(filePath).pipe(res)
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('server error: ' + err.message)
  }
})

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    // 已经开着游戏了，不重复起服务，直接退出（启动器随后会打开页面）
    console.log('游戏服务已在运行： http://127.0.0.1:' + PORT + '/')
    process.exit(0)
  }
  console.error(err)
  process.exit(1)
})

server.listen(PORT, '127.0.0.1', () => {
  console.log('海岛捕鱼已启动： http://127.0.0.1:' + PORT + '/')
  console.log('关闭游戏：关掉浏览器标签页即可；后台服务可留着重开秒进。')
})
