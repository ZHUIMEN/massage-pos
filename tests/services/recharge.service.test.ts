// tests/services/recharge.service.test.ts
import { describe, expect, test } from 'bun:test'
import { makeFixture, makeMember, balanceOf } from '../helpers/fixture'
import { createRecharge, listRecharges } from '@/services/recharge.service'

describe('createRecharge 按档位', () => {
  test('充 500 送 80：余额 +580，累计实付只 +500', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)

    const res = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)

    expect(res.payCents).toBe(50000)
    expect(res.giftCents).toBe(8000)
    expect(res.totalCents).toBe(58000)
    expect(res.balanceAfterCents).toBe(58000)
    expect(balanceOf(db, memberId)).toBe(58000)

    const m = db
      .query<{ total_recharge_cents: number }, [number]>(
        `SELECT total_recharge_cents FROM members WHERE id = ?`
      )
      .get(memberId)!
    expect(m.total_recharge_cents).toBe(50000)
    db.close()
  })

  test('写入充值记录与余额流水各一条', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    createRecharge(db, { memberId, planId: plan500, payMethod: '微信' }, adminId)

    const r = db
      .query<any, []>(`SELECT * FROM recharges`)
      .all()
    expect(r).toHaveLength(1)
    expect(r[0].pay_method).toBe('微信')
    expect(r[0].status).toBe('completed')
    expect(r[0].recharge_no).toMatch(/^R\d{12}\d{3}$/)

    const logs = db.query<any, []>(`SELECT * FROM balance_logs`).all()
    expect(logs).toHaveLength(1)
    expect(logs[0].type).toBe('recharge')
    expect(logs[0].change_cents).toBe(58000)
    expect(logs[0].before_cents).toBe(0)
    expect(logs[0].after_cents).toBe(58000)
    expect(logs[0].related_type).toBe('recharge')
    expect(logs[0].related_id).toBe(r[0].id)
    db.close()
  })

  test('在已有余额上叠加', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 12000 })
    const res = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    expect(res.balanceAfterCents).toBe(70000)
    db.close()
  })

  test('档位金额不受前端传值影响', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    // 即使多传了 customAmount，选了 planId 就按档位算
    const res = createRecharge(
      db,
      { memberId, planId: plan500, customAmount: 1, payMethod: '现金' } as any,
      adminId
    )
    expect(res.payCents).toBe(50000)
    expect(res.giftCents).toBe(8000)
    db.close()
  })

  test('档位不存在或已停用抛 PLAN_NOT_FOUND', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    expect(() => createRecharge(db, { memberId, planId: 9999, payMethod: '现金' }, adminId)).toThrow(
      '充值档位不存在或已停用'
    )
    db.run(`UPDATE recharge_plans SET is_enabled = 0 WHERE id = ?`, [plan500])
    expect(() => createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)).toThrow(
      '充值档位不存在或已停用'
    )
    db.close()
  })
})

describe('createRecharge 自定义金额', () => {
  test('自定义金额无赠送，plan_id 为 NULL', async () => {
    const { db, adminId } = await makeFixture()
    const memberId = makeMember(db)
    const res = createRecharge(db, { memberId, customAmountCents: 23400, payMethod: '支付宝' }, adminId)
    expect(res.payCents).toBe(23400)
    expect(res.giftCents).toBe(0)
    expect(res.totalCents).toBe(23400)
    expect(balanceOf(db, memberId)).toBe(23400)
    const row = db.query<{ plan_id: number | null }, []>(`SELECT plan_id FROM recharges`).get()!
    expect(row.plan_id).toBeNull()
    db.close()
  })

  test('金额必须大于 0', async () => {
    const { db, adminId } = await makeFixture()
    const memberId = makeMember(db)
    expect(() => createRecharge(db, { memberId, customAmountCents: 0, payMethod: '现金' }, adminId)).toThrow(
      '充值金额必须大于 0'
    )
    db.close()
  })

  test('既没给档位也没给金额被拒', async () => {
    const { db, adminId } = await makeFixture()
    const memberId = makeMember(db)
    expect(() => createRecharge(db, { memberId, payMethod: '现金' }, adminId)).toThrow(
      '请选择充值档位或输入充值金额'
    )
    db.close()
  })
})

describe('createRecharge 前置校验', () => {
  test('会员不存在抛 MEMBER_NOT_FOUND', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    expect(() => createRecharge(db, { memberId: 9999, planId: plan500, payMethod: '现金' }, adminId)).toThrow(
      '会员不存在'
    )
    db.close()
  })

  test('已删除会员不能充值', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    db.run(`UPDATE members SET deleted_at = unixepoch() WHERE id = ?`, [memberId])
    expect(() => createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)).toThrow(
      '会员不存在'
    )
    db.close()
  })

  test('支付方式非法被拒', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    expect(() =>
      createRecharge(db, { memberId, planId: plan500, payMethod: '余额' as any }, adminId)
    ).toThrow('支付方式不合法')
    db.close()
  })

  test('失败时余额与记录均不变（事务回滚）', async () => {
    const { db, adminId } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 10000 })
    expect(() => createRecharge(db, { memberId, customAmountCents: -1, payMethod: '现金' }, adminId)).toThrow()
    expect(balanceOf(db, memberId)).toBe(10000)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM recharges`).get()?.c).toBe(0)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM balance_logs`).get()?.c).toBe(0)
    db.close()
  })
})

describe('createRecharge 事务内余额守卫', () => {
  test('并发软删：UPDATE 匹配零行时整笔回滚，不留幽灵充值', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 10000 })

    // getMemberById 已在事务外拦下「已删除」，所以要触发事务内的 UPDATE 守卫，
    // 必须模拟「前置校验通过之后、UPDATE 之前会员被软删」的并发时序。
    // 这里在 UPDATE members 语句真正准备执行的那一刻插入软删。
    let injected = false
    const proxy = new Proxy(db, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver)
        // 同时挂 query 与 run：不管实现用哪个方法发 UPDATE，时序都能被注入
        if ((prop === 'query' || prop === 'run') && typeof value === 'function') {
          return (sql: string, ...rest: unknown[]) => {
            if (!injected && typeof sql === 'string' && sql.includes('UPDATE members')) {
              injected = true
              target.run(`UPDATE members SET deleted_at = unixepoch() WHERE id = ?`, [memberId])
            }
            return (value as any).call(target, sql, ...rest)
          }
        }
        return typeof value === 'function' ? (value as any).bind(target) : value
      },
    })

    expect(() =>
      createRecharge(proxy as any, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    ).toThrow('会员不存在')
    expect(injected).toBe(true)

    // 钱没进账，就绝不能留下充值记录或流水
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM recharges`).get()?.c).toBe(0)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM balance_logs`).get()?.c).toBe(0)
    expect(balanceOf(db, memberId)).toBe(10000)
    db.close()
  })
})

describe('余额流水链', () => {
  test('两次充值后：末条 after_cents 等于会员当前余额，且逐条 before + change = after', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 3000 })

    createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    const second = createRecharge(db, { memberId, customAmountCents: 12000, payMethod: '微信' }, adminId)

    const logs = db
      .query<{ before_cents: number; change_cents: number; after_cents: number }, [number]>(
        `SELECT before_cents, change_cents, after_cents FROM balance_logs
          WHERE member_id = ? ORDER BY id ASC`
      )
      .all(memberId)

    expect(logs).toHaveLength(2)
    for (const log of logs) {
      expect(log.before_cents + log.change_cents).toBe(log.after_cents)
    }
    // 链条相接：上一条的 after 就是下一条的 before
    expect(logs[1]!.before_cents).toBe(logs[0]!.after_cents)

    const current = balanceOf(db, memberId)
    expect(logs[1]!.after_cents).toBe(current)
    expect(current).toBe(3000 + 58000 + 12000)
    expect(second.balanceAfterCents).toBe(current)
    db.close()
  })
})

describe('listRecharges', () => {
  test('按会员筛选并倒序', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const a = makeMember(db, { phone: '13900000001' })
    const b = makeMember(db, { phone: '13900000002' })
    createRecharge(db, { memberId: a, planId: plan500, payMethod: '现金' }, adminId)
    createRecharge(db, { memberId: b, planId: plan500, payMethod: '现金' }, adminId)
    createRecharge(db, { memberId: a, customAmountCents: 5000, payMethod: '微信' }, adminId)

    const res = listRecharges(db, { memberId: a })
    expect(res.total).toBe(2)
    expect(res.items[0]!.payCents).toBe(5000)
    expect(res.items[0]!.memberName).toBe('张三')
    expect(res.items[0]!.operatorName).toBe('店长')
    db.close()
  })

  test('按支付方式与日期区间筛选', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const m = makeMember(db)
    createRecharge(db, { memberId: m, planId: plan500, payMethod: '现金' }, adminId)
    createRecharge(db, { memberId: m, customAmountCents: 5000, payMethod: '微信' }, adminId)

    expect(listRecharges(db, { payMethod: '微信' }).total).toBe(1)

    const today = new Date()
    const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
      today.getDate()
    ).padStart(2, '0')}`
    expect(listRecharges(db, { dateFrom: ymd, dateTo: ymd }).total).toBe(2)
    expect(listRecharges(db, { dateFrom: '2020-01-01', dateTo: '2020-01-02' }).total).toBe(0)
    db.close()
  })
})
