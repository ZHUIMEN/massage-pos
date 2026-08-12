// tests/db/index.test.ts
import { describe, expect, test } from 'bun:test'
import { createDb } from '@/db'

describe('createDb', () => {
  test('内存库建表成功', () => {
    const db = createDb(':memory:')
    const tables = db
      .query<{ name: string }, []>(
        `SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`
      )
      .all()
      .map(r => r.name)
    for (const t of [
      'admins', 'balance_logs', 'members', 'order_items',
      'orders', 'recharge_plans', 'recharges', 'services', 'settings',
    ]) {
      expect(tables).toContain(t)
    }
    db.close()
  })

  test('外键约束已开启', () => {
    const db = createDb(':memory:')
    expect(db.query<{ foreign_keys: number }, []>('PRAGMA foreign_keys').get()?.foreign_keys).toBe(1)
    db.close()
  })

  test('外键真实生效：插入不存在的 member_id 被拒', () => {
    const db = createDb(':memory:')
    db.run(
      `INSERT INTO admins (username, password_hash, display_name, role)
       VALUES ('a', 'h', '店长', 'admin')`
    )
    expect(() =>
      db.run(
        `INSERT INTO recharges
           (recharge_no, member_id, pay_cents, gift_cents, total_cents, pay_method, operator_id)
         VALUES ('R1', 999, 100, 0, 100, '现金', 1)`
      )
    ).toThrow()
    db.close()
  })

  test('余额非负约束生效', () => {
    const db = createDb(':memory:')
    db.run(`INSERT INTO members (card_no, name, phone) VALUES ('M1', '张三', '13800000000')`)
    expect(() => db.run(`UPDATE members SET balance_cents = -1 WHERE id = 1`)).toThrow()
    db.close()
  })

  test('balance_logs 账目自洽约束生效', () => {
    const db = createDb(':memory:')
    db.run(`INSERT INTO admins (username,password_hash,display_name,role) VALUES ('a','h','店长','admin')`)
    db.run(`INSERT INTO members (card_no,name,phone) VALUES ('M1','张三','13800000000')`)
    expect(() =>
      db.run(
        `INSERT INTO balance_logs (member_id,type,change_cents,before_cents,after_cents,operator_id)
         VALUES (1,'recharge',100,0,999,1)`
      )
    ).toThrow()
    db.close()
  })

  test('重复调用不报错（IF NOT EXISTS 幂等）', () => {
    const db = createDb(':memory:')
    expect(() => initSchema(db)).not.toThrow()
    db.close()
  })
})

import { initSchema } from '@/db'
