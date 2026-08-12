// src/server.ts
import { Elysia } from 'elysia'
import { staticPlugin } from '@elysiajs/static'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { dlopen } from 'bun:ffi'
import { createDb, setDb } from '@/db'
import { seedIfEmpty, DEFAULT_ADMIN, DEFAULT_STAFF } from '@/db/seed'
import { authRoute } from '@/routes/auth.route'
import { adminRoute } from '@/routes/admin.route'
import { memberRoute } from '@/routes/member.route'
import { serviceRoute } from '@/routes/service.route'
import { rechargeRoute } from '@/routes/recharge.route'
import { orderRoute } from '@/routes/order.route'
import { statsRoute } from '@/routes/stats.route'
import { settingsRoute } from '@/routes/settings.route'
import { backupRoute, dbFilePath } from '@/routes/backup.route'
import { embeddedResponse, hasEmbedded } from '@/client/embedded'

const PORT = Number(process.env.PORT ?? 3000)
// 只绑本机：绑 0.0.0.0 会让同一 WiFi 下任何设备都能打开登录页，
// 而门店 WiFi 密码通常是共享的。需要局域网访问时再单独评估。
const HOSTNAME = process.env.HOST ?? '127.0.0.1'

const dbPath = dbFilePath()
const dataDir = dirname(dbPath)
mkdirSync(dataDir, { recursive: true })

// ===== 配置文件：放在 data/ 目录下，与 exe 同级 =====
interface AppConfig {
  /** 启动后自动打开浏览器 */
  autoOpenBrowser: boolean
  /** 隐藏 Windows 终端黑框 */
  hideConsole: boolean
}

const configPath = join(dataDir, 'config.json')
const DEFAULT_CONFIG: AppConfig = { autoOpenBrowser: true, hideConsole: false }

function loadConfig(): AppConfig {
  try {
    if (existsSync(configPath)) {
      return { ...DEFAULT_CONFIG, ...JSON.parse(readFileSync(configPath, 'utf-8')) }
    }
  } catch {}
  // 首次运行：写出默认配置文件，方便用户修改
  try {
    writeFileSync(configPath, JSON.stringify(DEFAULT_CONFIG, null, 2), 'utf-8')
  } catch {}
  return DEFAULT_CONFIG
}

const config = loadConfig()

const db = createDb(dbPath)
setDb(db)
const isFirstRun = db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM admins`).get()!.c === 0
await seedIfEmpty(db)

const clientDist = join(import.meta.dir, 'client', 'dist')


const app = new Elysia()
  .use(authRoute)
  .use(adminRoute)
  .use(memberRoute)
  .use(serviceRoute)
  .use(rechargeRoute)
  .use(orderRoute)
  .use(statsRoute)
  .use(settingsRoute)
  .use(backupRoute)

// 从磁盘托管前端产物。这条路径用于未编译运行（bun run src/server.ts），
// 编译成单文件后磁盘上没有这个目录，此时走内联资源分支。
// 注意：路由必须在 .listen() 之前注册。
if (hasEmbedded) {
  // 编译后的单文件：前端资源已内联进二进制
  app.get('/*', ({ path, set }) => {
    if (path.startsWith('/api')) {
      set.status = 404
      return { success: false, error: { code: 'NOT_FOUND', message: '接口不存在' } }
    }
    // 命中静态资源直接返回，否则回落 index.html 交前端路由
    return embeddedResponse(path) ?? embeddedResponse('/index.html')!
  })
} else if (existsSync(clientDist)) {
  // 开发模式：从磁盘托管前端产物
  app.use(staticPlugin({ assets: clientDist, prefix: '/', indexHTML: true }))
  // SPA 回落：非 /api 的未匹配路径交给前端路由
  app.get('/*', ({ path, set }) => {
    if (path.startsWith('/api')) {
      set.status = 404
      return { success: false, error: { code: 'NOT_FOUND', message: '接口不存在' } }
    }
    return Bun.file(join(clientDist, 'index.html'))
  })
}

app.listen({ port: PORT, hostname: HOSTNAME })

console.log('')
console.log('  按摩店会员收银系统已启动')
console.log(`  访问地址：http://localhost:${PORT}`)
console.log(`  数据文件：${dbPath}`)
if (isFirstRun) {
  console.log('')
  console.log(`  首次运行，默认账号：`)
  console.log(`    店长 ${DEFAULT_ADMIN.username} / ${DEFAULT_ADMIN.password}`)
  console.log(`    前台 ${DEFAULT_STAFF.username} / ${DEFAULT_STAFF.password}`)
  console.log('  登录后会要求立即修改密码')
}
console.log('')
console.log('  关闭此窗口即停止服务，数据已保存在本地')
if (config.hideConsole) {
  console.log('  （终端已隐藏，停止服务请用任务管理器结束进程）')
}
console.log('')

// ===== 启动后行为：隐藏终端 / 自动打开浏览器 =====

if (config.hideConsole && process.platform === 'win32') {
  try {
    const kernel32 = dlopen('kernel32.dll', {
      GetConsoleWindow: { args: [], returns: 'pointer' },
    })
    const user32 = dlopen('user32.dll', {
      ShowWindowAsync: { args: ['pointer', 'i32'], returns: 'i32' },
    })
    const SW_HIDE = 0
    // 轮询等待控制台窗口句柄就绪（编译后的 exe 启动时窗口可能还没创建）
    for (let i = 0; i < 50; i++) {
      const hwnd = kernel32.symbols.GetConsoleWindow()
      if (hwnd !== null && Number(hwnd) !== 0) {
        user32.symbols.ShowWindowAsync(hwnd, SW_HIDE)
        break
      }
      // 阻塞等待 20ms
      await new Promise((r) => setTimeout(r, 20))
    }
  } catch {
    // 非 Windows 或 DLL 不可用，忽略
  }
}

if (config.autoOpenBrowser) {
  const url = `http://localhost:${PORT}`
  try {
    if (process.platform === 'win32') {
      Bun.spawn(['cmd', '/c', 'start', '', url], { stdio: ['ignore', 'ignore', 'ignore'] })
    } else if (process.platform === 'darwin') {
      Bun.spawn(['open', url], { stdio: ['ignore', 'ignore', 'ignore'] })
    } else {
      Bun.spawn(['xdg-open', url], { stdio: ['ignore', 'ignore', 'ignore'] })
    }
  } catch {
    // 自动打开失败不影响服务，用户手动访问即可
  }
}
