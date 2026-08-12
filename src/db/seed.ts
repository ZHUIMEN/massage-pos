// src/db/seed.ts
import type { Database } from 'bun:sqlite'

export const DEFAULT_ADMIN = { username: 'admin', password: 'admin123' } as const
export const DEFAULT_STAFF = { username: 'staff', password: 'staff123' } as const

/** 密码哈希。bcrypt cost 10，单机场景下约 50-80ms，够安全也不卡。 */
export function hashPassword(plain: string): Promise<string> {
  return Bun.password.hash(plain, { algorithm: 'bcrypt', cost: 10 })
}

/**
 * 首次启动预置数据。以 admins 表是否为空判断是否已初始化，
 * 已初始化则整体跳过，不覆盖店主改过的项目和档位。
 */
export async function seedIfEmpty(db: Database): Promise<void> {
  const { c } = db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM admins`).get()!
  if (c > 0) return

  const hash = await hashPassword(DEFAULT_ADMIN.password)
  const staffHash = await hashPassword(DEFAULT_STAFF.password)

  db.transaction(() => {
    db.run(
      `INSERT INTO admins (username, password_hash, display_name, role, must_change_password)
       VALUES (?, ?, ?, 'admin', 1)`,
      [DEFAULT_ADMIN.username, hash, '店长']
    )
    db.run(
      `INSERT INTO admins (username, password_hash, display_name, role, must_change_password)
       VALUES (?, ?, ?, 'staff', 1)`,
      [DEFAULT_STAFF.username, staffHash, '前台']
    )

    const insertService = db.prepare(
      `INSERT INTO services (name, price_cents, duration_minutes, sort_order) VALUES (?, ?, ?, ?)`
    )
    insertService.run('足疗', 6000, 60, 1)
    insertService.run('全身按摩', 12800, 90, 2)
    insertService.run('精油开背', 16800, 60, 3)

    const insertPlan = db.prepare(
      `INSERT INTO recharge_plans (pay_cents, gift_cents, sort_order) VALUES (?, ?, ?)`
    )
    insertPlan.run(30000, 3000, 1)
    insertPlan.run(50000, 8000, 2)
    insertPlan.run(100000, 20000, 3)

    db.run(`INSERT INTO settings (id) VALUES (1)`)
  }).immediate()
}
