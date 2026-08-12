// tests/services/cancel.test.ts
import { describe, expect, test } from 'bun:test'
import { makeFixture, makeMember, balanceOf } from '../helpers/fixture'
import { createRecharge, cancelRecharge } from '@/services/recharge.service'
import { createOrder, cancelOrder } from '@/services/order.service'

describe('cancelRecharge', () => {
  test('正常撤销：余额退回、累计实付回滚、原单标记、新增流水', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    const r = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    expect(balanceOf(db, memberId)).toBe(58000)

    cancelRecharge(db, r.id, adminId)

    expect(balanceOf(db, memberId)).toBe(0)
    const m = db
      .query<{ total_recharge_cents: number }, [number]>(
        `SELECT total_recharge_cents FROM members WHERE id = ?`
      )
      .get(memberId)!
    expect(m.total_recharge_cents).toBe(0)

    const row = db
      .query<any, [number]>(`SELECT status, cancelled_at, cancelled_by FROM recharges WHERE id = ?`)
      .get(r.id)!
    expect(row.status).toBe('cancelled')
    expect(row.cancelled_at).toBeGreaterThan(0)
    expect(row.cancelled_by).toBe(adminId)

    const logs = db.query<any, []>(`SELECT * FROM balance_logs ORDER BY id`).all()
    expect(logs).toHaveLength(2)
    expect(logs[1].type).toBe('recharge_cancel')
    expect(logs[1].change_cents).toBe(-58000)
    expect(logs[1].before_cents).toBe(58000)
    expect(logs[1].after_cents).toBe(0)
    expect(logs[1].related_type).toBe('recharge')
    expect(logs[1].related_id).toBe(r.id)
    db.close()
  })

  test('原记录不被物理删除', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    const r = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    cancelRecharge(db, r.id, adminId)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM recharges`).get()?.c).toBe(1)
    db.close()
  })

  test('消费后余额不足退回：拒绝撤销，一切不变', async () => {
    const { db, adminId, plan500, svcFull } = await makeFixture()
    const memberId = makeMember(db)
    const r = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    // 消费 200 元（原价 256 抹零到 200），余额 580 → 380，不足退回 580
    createOrder(
      db,
      { memberId, items: [{ serviceId: svcFull, quantity: 2 }], payMethod: '余额', payAmountCents: 20000 },
      adminId
    )
    expect(balanceOf(db, memberId)).toBe(38000)

    expect(() => cancelRecharge(db, r.id, adminId)).toThrow(
      '该会员余额不足，无法撤销此笔充值（需退回 ¥580.00，当前余额 ¥380.00）'
    )

    expect(balanceOf(db, memberId)).toBe(38000)
    expect(
      db.query<{ status: string }, [number]>(`SELECT status FROM recharges WHERE id = ?`).get(r.id)?.status
    ).toBe('completed')
    // 事务整体回滚：累计实付与流水都不能留下半截写入
    expect(
      db
        .query<{ t: number }, [number]>(`SELECT total_recharge_cents t FROM members WHERE id = ?`)
        .get(memberId)?.t
    ).toBe(50000)
    expect(
      db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM balance_logs WHERE type = 'recharge_cancel'`).get()
        ?.c
    ).toBe(0)
    db.close()
  })

  test('余额恰好等于退回额时允许撤销', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    const r = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    cancelRecharge(db, r.id, adminId)
    expect(balanceOf(db, memberId)).toBe(0)
    db.close()
  })

  test('重复撤销抛 ALREADY_CANCELLED', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    const r = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    cancelRecharge(db, r.id, adminId)
    expect(() => cancelRecharge(db, r.id, adminId)).toThrow('该记录已撤销')
    db.close()
  })

  test('撤销昨天的充值抛 NOT_TODAY', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    const r = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    // 把创建时间改成昨天同一时刻
    db.run(`UPDATE recharges SET created_at = created_at - 86400 WHERE id = ?`, [r.id])
    expect(() => cancelRecharge(db, r.id, adminId)).toThrow('只能撤销当天的记录')
    expect(balanceOf(db, memberId)).toBe(58000)
    db.close()
  })

  test('不存在抛 RECHARGE_NOT_FOUND', async () => {
    const { db, adminId } = await makeFixture()
    expect(() => cancelRecharge(db, 9999, adminId)).toThrow('充值记录不存在')
    db.close()
  })
})

describe('cancelOrder 划卡单', () => {
  test('余额回补、消费统计回滚、原单标记、新增流水', async () => {
    const { db, adminId, svcFull } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const o = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFull, quantity: 1 }], payMethod: '余额' },
      adminId
    )
    expect(balanceOf(db, memberId)).toBe(37200)

    cancelOrder(db, o.id, adminId)

    expect(balanceOf(db, memberId)).toBe(50000)
    const m = db
      .query<{ total_consume_cents: number; consume_count: number }, [number]>(
        `SELECT total_consume_cents, consume_count FROM members WHERE id = ?`
      )
      .get(memberId)!
    expect(m.total_consume_cents).toBe(0)
    expect(m.consume_count).toBe(0)

    const row = db.query<any, [number]>(`SELECT * FROM orders WHERE id = ?`).get(o.id)!
    expect(row.status).toBe('cancelled')
    expect(row.cancelled_by).toBe(adminId)
    expect(row.cancelled_at).toBeGreaterThan(0)

    const logs = db.query<any, []>(`SELECT * FROM balance_logs ORDER BY id`).all()
    expect(logs).toHaveLength(2)
    expect(logs[1].type).toBe('order_cancel')
    expect(logs[1].change_cents).toBe(12800)
    expect(logs[1].before_cents).toBe(37200)
    expect(logs[1].after_cents).toBe(50000)
    expect(logs[1].related_type).toBe('order')
    expect(logs[1].related_id).toBe(o.id)
    db.close()
  })

  test('抹零单按实收退回', async () => {
    const { db, adminId, svcFull } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const o = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFull, quantity: 1 }], payMethod: '余额', payAmountCents: 12000 },
      adminId
    )
    cancelOrder(db, o.id, adminId)
    expect(balanceOf(db, memberId)).toBe(50000)
    db.close()
  })

  test('明细保留，可追溯', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const o = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFoot, quantity: 2 }], payMethod: '余额' },
      adminId
    )
    cancelOrder(db, o.id, adminId)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM order_items`).get()?.c).toBe(1)
    db.close()
  })
})

describe('cancelOrder 会员付现单', () => {
  test('余额不变、消费统计回滚、不产生流水', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const o = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '现金' },
      adminId
    )
    cancelOrder(db, o.id, adminId)

    expect(balanceOf(db, memberId)).toBe(50000)
    const m = db
      .query<{ total_consume_cents: number; consume_count: number }, [number]>(
        `SELECT total_consume_cents, consume_count FROM members WHERE id = ?`
      )
      .get(memberId)!
    expect(m.total_consume_cents).toBe(0)
    expect(m.consume_count).toBe(0)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM balance_logs`).get()?.c).toBe(0)
    db.close()
  })
})

describe('cancelOrder 散客单', () => {
  test('仅标记 cancelled，无余额与流水变化', async () => {
    const { db, adminId, svcOil } = await makeFixture()
    const o = createOrder(db, { items: [{ serviceId: svcOil, quantity: 1 }], payMethod: '现金' }, adminId)
    cancelOrder(db, o.id, adminId)
    expect(
      db.query<{ status: string }, [number]>(`SELECT status FROM orders WHERE id = ?`).get(o.id)?.status
    ).toBe('cancelled')
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM balance_logs`).get()?.c).toBe(0)
    db.close()
  })
})

describe('cancelOrder 边界', () => {
  test('重复撤销抛 ALREADY_CANCELLED', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const o = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' },
      adminId
    )
    cancelOrder(db, o.id, adminId)
    expect(() => cancelOrder(db, o.id, adminId)).toThrow('该记录已撤销')
    db.close()
  })

  test('撤销昨天的订单抛 NOT_TODAY', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const o = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' },
      adminId
    )
    db.run(`UPDATE orders SET created_at = created_at - 86400 WHERE id = ?`, [o.id])
    expect(() => cancelOrder(db, o.id, adminId)).toThrow('只能撤销当天的记录')
    expect(balanceOf(db, memberId)).toBe(44000)
    db.close()
  })

  test('会员已删除时撤销划卡单不报错，余额仍回补', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const o = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' },
      adminId
    )
    db.run(`UPDATE members SET deleted_at = unixepoch() WHERE id = ?`, [memberId])
    expect(() => cancelOrder(db, o.id, adminId)).not.toThrow()
    expect(balanceOf(db, memberId)).toBe(50000)
    const m = db
      .query<{ total_consume_cents: number; consume_count: number }, [number]>(
        `SELECT total_consume_cents, consume_count FROM members WHERE id = ?`
      )
      .get(memberId)!
    expect(m.total_consume_cents).toBe(0)
    expect(m.consume_count).toBe(0)
    db.close()
  })

  test('不存在抛 ORDER_NOT_FOUND', async () => {
    const { db, adminId } = await makeFixture()
    expect(() => cancelOrder(db, 9999, adminId)).toThrow('订单不存在')
    db.close()
  })
})

describe('撤销事务内状态守卫', () => {
  test('并发重复撤销充值：状态声明失败则整笔回滚，不重复扣款', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    // 余额留足两次退回的量，让「状态」成为唯一防线：
    // 若守卫失效，580 会被扣两次而不会被 balance_cents >= ? 顺手挡住。
    const memberId = makeMember(db, { balanceCents: 100000 })
    const r = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    expect(balanceOf(db, memberId)).toBe(158000)

    // 事务外的 assertCancellable 会先拦下已撤销的单，要触发事务内守卫，
    // 必须模拟「前置校验通过之后、本事务开启之前另一路撤销已提交」的时序。
    let injected = false
    const proxy = new Proxy(db, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver)
        if (prop === 'transaction' && typeof value === 'function') {
          return (...args: unknown[]) => {
            if (!injected) {
              injected = true
              cancelRecharge(target, r.id, adminId) // 另一路先提交
            }
            return (value as any).apply(target, args)
          }
        }
        return typeof value === 'function' ? (value as any).bind(target) : value
      },
    })

    expect(() => cancelRecharge(proxy as any, r.id, adminId)).toThrow('该记录已撤销')
    expect(injected).toBe(true)

    // 只退回一次：余额、累计实付、流水都停在首次撤销后的状态
    expect(balanceOf(db, memberId)).toBe(100000)
    const m = db
      .query<{ t: number; tc: number; cc: number }, [number]>(
        `SELECT total_recharge_cents t, total_consume_cents tc, consume_count cc FROM members WHERE id = ?`
      )
      .get(memberId)!
    expect(m.t).toBe(0)
    expect(m.t).toBeGreaterThanOrEqual(0)
    expect(m.tc).toBeGreaterThanOrEqual(0)
    expect(m.cc).toBeGreaterThanOrEqual(0)
    expect(
      db
        .query<{ c: number }, []>(`SELECT COUNT(*) c FROM balance_logs WHERE type = 'recharge_cancel'`)
        .get()?.c
    ).toBe(1)
    db.close()
  })

  test('并发重复撤销订单：状态声明失败则整笔回滚，不重复退款', async () => {
    const { db, adminId, svcFull } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const o = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFull, quantity: 1 }], payMethod: '余额' },
      adminId
    )
    expect(balanceOf(db, memberId)).toBe(37200)

    let injected = false
    const proxy = new Proxy(db, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver)
        if (prop === 'transaction' && typeof value === 'function') {
          return (...args: unknown[]) => {
            if (!injected) {
              injected = true
              cancelOrder(target, o.id, adminId) // 另一路先提交
            }
            return (value as any).apply(target, args)
          }
        }
        return typeof value === 'function' ? (value as any).bind(target) : value
      },
    })

    expect(() => cancelOrder(proxy as any, o.id, adminId)).toThrow('该记录已撤销')
    expect(injected).toBe(true)

    // 退款只发生一次：余额停在首次撤销后的 500 元，统计不能被扣成负数
    expect(balanceOf(db, memberId)).toBe(50000)
    const m = db
      .query<{ total_consume_cents: number; consume_count: number }, [number]>(
        `SELECT total_consume_cents, consume_count FROM members WHERE id = ?`
      )
      .get(memberId)!
    expect(m.total_consume_cents).toBe(0)
    expect(m.consume_count).toBe(0)
    expect(m.total_consume_cents).toBeGreaterThanOrEqual(0)
    expect(m.consume_count).toBeGreaterThanOrEqual(0)
    expect(
      db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM balance_logs WHERE type = 'order_cancel'`).get()?.c
    ).toBe(1)
    expect(
      db.query<{ status: string }, [number]>(`SELECT status FROM orders WHERE id = ?`).get(o.id)?.status
    ).toBe('cancelled')
    db.close()
  })
})

describe('撤销后统计不计入', () => {
  test('撤销的充值与订单不进营收', async () => {
    const { db, adminId, plan500, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const r = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    const o = createOrder(db, { items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '现金' }, adminId)
    cancelRecharge(db, r.id, adminId)
    cancelOrder(db, o.id, adminId)

    const revenue = db
      .query<{ v: number }, []>(
        `SELECT (SELECT COALESCE(SUM(pay_cents),0) FROM recharges WHERE status='completed')
              + (SELECT COALESCE(SUM(pay_cents),0) FROM orders WHERE status='completed' AND pay_method != '余额') v`
      )
      .get()!
    expect(revenue.v).toBe(0)
    db.close()
  })
})
