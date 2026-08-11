// src/routes/backup.route.ts
import { Elysia, t } from 'elysia'
import { copyFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { adminOnly, ok } from '@/routes/common'
import { BizError } from '@/lib/errors'

/** SQLite 文件头，用于校验上传的确实是数据库文件。 */
const SQLITE_MAGIC = 'SQLite format 3'

export const dbFilePath = (): string => process.env.DB_PATH ?? join(process.cwd(), 'data', 'store.db')

const stamp = (): string => {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
}

export const backupRoute = new Elysia()
  .use(adminOnly)
  .get('/api/backup', async ({ set }) => {
    const path = dbFilePath()
    if (!existsSync(path)) throw new BizError('BACKUP_FAILED', '数据库文件不存在，无法备份')

    // WAL 模式下部分数据可能还在 -wal 文件里，先 checkpoint 落盘再拷贝
    const { getDb } = await import('@/db')
    try {
      getDb().run('PRAGMA wal_checkpoint(TRUNCATE)')
    } catch {
      // 内存库或 checkpoint 失败不阻断备份
    }

    const file = Bun.file(path)
    set.headers['content-type'] = 'application/octet-stream'
    set.headers['content-disposition'] = `attachment; filename="massage-pos-backup-${stamp()}.db"`
    return file
  })
  .post(
    '/api/restore',
    async ({ body }) => {
      const upload = body.file
      if (!upload) throw new BizError('RESTORE_FAILED', '请选择要恢复的备份文件')

      const bytes = new Uint8Array(await upload.arrayBuffer())
      const head = new TextDecoder().decode(bytes.slice(0, SQLITE_MAGIC.length))
      if (head !== SQLITE_MAGIC) {
        throw new BizError('RESTORE_FAILED', '所选文件不是有效的数据库文件')
      }

      const target = dbFilePath()
      if (existsSync(target)) {
        // 覆盖前自动备份当前库，误操作可回退
        const safety = join(dirname(target), `store.backup.${stamp()}.db`)
        copyFileSync(target, safety)
      }

      await Bun.write(target, bytes)

      return ok({
        restored: true,
        message: '恢复成功，请重启程序使新数据生效',
      })
    },
    { body: t.Object({ file: t.File() }) }
  )
