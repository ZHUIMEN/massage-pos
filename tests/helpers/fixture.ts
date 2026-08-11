// tests/helpers/fixture.ts
import type { Database } from 'bun:sqlite'
import { createDb } from '@/db'
import { hashPassword } from '@/db/seed'

export interface Fixture {
  db: Database
  adminId: number
  staffId: number
  /** 足疗 ¥60 */
  svcFoot: number
  /** 全身按摩 ¥128 */
  svcFull: number
  /** 精油开背 ¥168 */
  svcOil: number
  /** 充 500 送 80 */
  plan500: number
}

/** 建内存库并插入测试基础数据。每个用例独立调用，互不干扰。 */
export async function makeFixture(): Promise<Fixture> {
  const db = createDb(':memory:')
  const hash = await hashPassword('pw123456')

  const adminId = Number(
    db.run(
      `INSERT INTO admins (username, password_hash, display_name, role) VALUES ('boss', ?, '店长', 'admin')`,
      [hash]
    ).lastInsertRowid
  )
  const staffId = Number(
    db.run(
      `INSERT INTO admins (username, password_hash, display_name, role) VALUES ('qt', ?, '前台小李', 'staff')`,
      [hash]
    ).lastInsertRowid
  )

  const svcFoot = Number(
    db.run(`INSERT INTO services (name, price_cents, duration_minutes, sort_order) VALUES ('足疗', 6000, 60, 1)`)
      .lastInsertRowid
  )
  const svcFull = Number(
    db.run(`INSERT INTO services (name, price_cents, duration_minutes, sort_order) VALUES ('全身按摩', 12800, 90, 2)`)
      .lastInsertRowid
  )
  const svcOil = Number(
    db.run(`INSERT INTO services (name, price_cents, duration_minutes, sort_order) VALUES ('精油开背', 16800, 60, 3)`)
      .lastInsertRowid
  )

  const plan500 = Number(
    db.run(`INSERT INTO recharge_plans (pay_cents, gift_cents, sort_order) VALUES (50000, 8000, 1)`)
      .lastInsertRowid
  )

  db.run(`INSERT INTO settings (id) VALUES (1)`)

  return { db, adminId, staffId, svcFoot, svcFull, svcOil, plan500 }
}

/** 插一个会员，可指定初始余额（分）。 */
export function makeMember(
  db: Database,
  opts: { name?: string; phone?: string; balanceCents?: number } = {}
): number {
  const name = opts.name ?? '张三'
  const phone = opts.phone ?? '13800000001'
  const balance = opts.balanceCents ?? 0
  const id = Number(
    db.run(
      `INSERT INTO members (card_no, name, phone, balance_cents) VALUES (?, ?, ?, ?)`,
      [`M-${phone}`, name, phone, balance]
    ).lastInsertRowid
  )
  return id
}

/** 读会员当前余额（分）。 */
export function balanceOf(db: Database, memberId: number): number {
  return db
    .query<{ b: number }, [number]>(`SELECT balance_cents b FROM members WHERE id = ?`)
    .get(memberId)!.b
}
