// tests/db/seed.test.ts
import { describe, expect, test } from 'bun:test'
import { createDb } from '@/db'
import { seedIfEmpty } from '@/db/seed'

describe('seedIfEmpty', () => {
  test('空库插入默认管理员', async () => {
    const db = createDb(':memory:')
    await seedIfEmpty(db)
    const admin = db
      .query<{ username: string; role: string; must_change_password: number }, []>(
        `SELECT username, role, must_change_password FROM admins`
      )
      .get()
    expect(admin?.username).toBe('admin')
    expect(admin?.role).toBe('admin')
    expect(admin?.must_change_password).toBe(1)
    db.close()
  })

  test('默认密码为 admin123 且已哈希', async () => {
    const db = createDb(':memory:')
    await seedIfEmpty(db)
    const hash = db.query<{ password_hash: string }, []>(`SELECT password_hash FROM admins`).get()!
      .password_hash
    expect(hash).not.toBe('admin123')
    expect(hash.startsWith('$2')).toBe(true)
    expect(await Bun.password.verify('admin123', hash)).toBe(true)
    db.close()
  })

  test('插入三个按摩项目', async () => {
    const db = createDb(':memory:')
    await seedIfEmpty(db)
    const rows = db
      .query<{ name: string; price_cents: number; duration_minutes: number }, []>(
        `SELECT name, price_cents, duration_minutes FROM services ORDER BY sort_order`
      )
      .all()
    expect(rows).toHaveLength(3)
    expect(rows[0]).toEqual({ name: '足疗', price_cents: 6000, duration_minutes: 60 })
    expect(rows[1]).toEqual({ name: '全身按摩', price_cents: 12800, duration_minutes: 90 })
    expect(rows[2]).toEqual({ name: '精油开背', price_cents: 16800, duration_minutes: 60 })
    db.close()
  })

  test('插入三档充值方案', async () => {
    const db = createDb(':memory:')
    await seedIfEmpty(db)
    const rows = db
      .query<{ pay_cents: number; gift_cents: number }, []>(
        `SELECT pay_cents, gift_cents FROM recharge_plans ORDER BY sort_order`
      )
      .all()
    expect(rows).toEqual([
      { pay_cents: 30000, gift_cents: 3000 },
      { pay_cents: 50000, gift_cents: 8000 },
      { pay_cents: 100000, gift_cents: 20000 },
    ])
    db.close()
  })

  test('插入门店设置单行', async () => {
    const db = createDb(':memory:')
    await seedIfEmpty(db)
    const s = db.query<{ id: number; store_name: string }, []>(`SELECT id, store_name FROM settings`).all()
    expect(s).toHaveLength(1)
    expect(s[0]!.id).toBe(1)
    db.close()
  })

  test('已有管理员时不重复插入', async () => {
    const db = createDb(':memory:')
    await seedIfEmpty(db)
    db.run(`UPDATE services SET price_cents = 9999 WHERE name = '足疗'`)
    await seedIfEmpty(db)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM admins`).get()?.c).toBe(2)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM services`).get()?.c).toBe(3)
    // 二次 seed 不覆盖已改的数据
    expect(
      db.query<{ p: number }, []>(`SELECT price_cents p FROM services WHERE name='足疗'`).get()?.p
    ).toBe(9999)
    db.close()
  })
})
