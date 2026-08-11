// src/server.ts
import { Elysia } from 'elysia'
import { staticPlugin } from '@elysiajs/static'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createDb, setDb } from '@/db'
import { seedIfEmpty, DEFAULT_ADMIN } from '@/db/seed'
import { authRoute } from '@/routes/auth.route'
import { memberRoute } from '@/routes/member.route'
import { serviceRoute } from '@/routes/service.route'
import { rechargeRoute } from '@/routes/recharge.route'
import { orderRoute } from '@/routes/order.route'
import { statsRoute } from '@/routes/stats.route'
import { settingsRoute } from '@/routes/settings.route'
import { backupRoute, dbFilePath } from '@/routes/backup.route'

const PORT = Number(process.env.PORT ?? 3000)
// 只绑本机：绑 0.0.0.0 会让同一 WiFi 下任何设备都能打开登录页，
// 而门店 WiFi 密码通常是共享的。需要局域网访问时再单独评估。
const HOSTNAME = process.env.HOST ?? '127.0.0.1'

const dbPath = dbFilePath()
mkdirSync(dirname(dbPath), { recursive: true })

const db = createDb(dbPath)
setDb(db)
const isFirstRun = db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM admins`).get()!.c === 0
await seedIfEmpty(db)

const clientDist = join(import.meta.dir, 'client', 'dist')

const app = new Elysia()
  .use(authRoute)
  .use(memberRoute)
  .use(serviceRoute)
  .use(rechargeRoute)
  .use(orderRoute)
  .use(statsRoute)
  .use(settingsRoute)
  .use(backupRoute)

// 从磁盘托管前端产物。这条路径用于未编译运行（bun run src/server.ts），
// 编译成单文件后磁盘上没有这个目录，Task 33 会加上资源内联的分支。
if (existsSync(clientDist)) {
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
  console.log(`  首次运行，默认账号：${DEFAULT_ADMIN.username} / ${DEFAULT_ADMIN.password}`)
  console.log('  登录后会要求立即修改密码')
}
console.log('')
console.log('  关闭此窗口即停止服务，数据已保存在本地')
console.log('')
