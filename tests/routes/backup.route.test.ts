// tests/routes/backup.route.test.ts
import { describe, expect, test, afterEach } from 'bun:test'
import { rmSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { makeApp, jsonReq } from '../helpers/app'
import { authRoute } from '@/routes/auth.route'
import { backupRoute } from '@/routes/backup.route'

const TMP = join(import.meta.dir, '__tmp_backup')
const mount = (app: any) => app.use(authRoute).use(backupRoute)

afterEach(() => {
  if (existsSync(TMP)) rmSync(TMP, { recursive: true, force: true })
})

describe('GET /api/backup', () => {
  test('staff 下载备份返回 403', async () => {
    const { app, token } = await makeApp(mount)
    const staff = await token('staff')
    const res = await app.handle(jsonReq('/api/backup', 'GET', undefined, staff))
    expect(res.status).toBe(403)
  })

  test('admin 下载返回 sqlite 文件与下载头', async () => {
    mkdirSync(TMP, { recursive: true })
    const dbPath = join(TMP, 'store.db')
    // 用真实文件库替换内存库，备份需要读磁盘文件
    const { createDb, setDb } = await import('@/db')
    const fileDb = createDb(dbPath)
    const { hashPassword } = await import('@/db/seed')
    fileDb.run(
      `INSERT INTO admins (username, password_hash, display_name, role) VALUES ('boss', ?, '店长', 'admin')`,
      [await hashPassword('pw123456')]
    )
    setDb(fileDb)

    process.env.DB_PATH = dbPath
    const { Elysia } = await import('elysia')
    const app = mount(new Elysia())

    const login = await app.handle(
      jsonReq('/api/auth/login', 'POST', { username: 'boss', password: 'pw123456' })
    )
    const t = ((await login.json()) as any).data.token

    const res = await app.handle(jsonReq('/api/backup', 'GET', undefined, t))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-disposition')).toContain('attachment')
    expect(res.headers.get('content-disposition')).toMatch(/massage-pos-backup-\d{8}-\d{4}\.db/)

    const buf = await res.arrayBuffer()
    // SQLite 文件头固定为 "SQLite format 3\0"
    expect(new TextDecoder().decode(buf.slice(0, 15))).toBe('SQLite format 3')

    fileDb.close()
    delete process.env.DB_PATH
  })
})

describe('POST /api/restore', () => {
  test('staff 恢复返回 403', async () => {
    const { app, token } = await makeApp(mount)
    const staff = await token('staff')
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array([1, 2, 3])]), 'x.db')
    const res = await app.handle(
      new Request('http://localhost/api/restore', {
        method: 'POST',
        headers: { authorization: `Bearer ${staff}` },
        body: form,
      })
    )
    expect(res.status).toBe(403)
  })

  test('非 SQLite 文件被拒（校验文件头）', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token('admin')
    const form = new FormData()
    form.append('file', new Blob([new TextEncoder().encode('not a database at all')]), 'fake.db')
    const res = await app.handle(
      new Request('http://localhost/api/restore', {
        method: 'POST',
        headers: { authorization: `Bearer ${t}` },
        body: form,
      })
    )
    expect(res.status).toBe(400)
    const body = (await res.json()) as any
    expect(body.error.code).toBe('RESTORE_FAILED')
    expect(body.error.message).toContain('不是有效的数据库文件')
  })
})
