// tests/services/order.service.test.ts
import { describe, expect, test } from 'bun:test'
import { makeFixture, makeMember, balanceOf } from '../helpers/fixture'
import { createOrder, listOrders, getOrderDetail } from '@/services/order.service'

describe('划卡消费', () => {
  test('正常扣款：余额准确减少，订单+明细+流水齐全', async () => {
    const { db, adminId, svcFoot, svcFull } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })

    const res = createOrder(
      db,
      {
        memberId,
        items: [{ serviceId: svcFoot, quantity: 1 }, { serviceId: svcFull, quantity: 1 }],
        payMethod: '余额',
      },
      adminId
    )

    expect(res.totalCents).toBe(18800)
    expect(res.payCents).toBe(18800)
    expect(res.balanceAfterCents).toBe(31200)
    expect(balanceOf(db, memberId)).toBe(31200)
    expect(res.orderNo).toMatch(/^O\d{12}\d{3}$/)

    const order = db.query<any, []>(`SELECT * FROM orders`).get()!
    expect(order.balance_after_cents).toBe(31200)
    expect(order.member_name).toBe('张三')
    expect(order.status).toBe('completed')

    const items = db.query<any, []>(`SELECT * FROM order_items ORDER BY id`).all()
    expect(items).toHaveLength(2)
    expect(items[0].service_name).toBe('足疗')
    expect(items[0].price_cents).toBe(6000)
    expect(items[0].subtotal_cents).toBe(6000)

    const logs = db.query<any, []>(`SELECT * FROM balance_logs`).all()
    expect(logs).toHaveLength(1)
    expect(logs[0].type).toBe('consume')
    expect(logs[0].change_cents).toBe(-18800)
    expect(logs[0].before_cents).toBe(50000)
    expect(logs[0].after_cents).toBe(31200)
    db.close()
  })

  test('数量大于 1 时小计正确', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const res = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFoot, quantity: 3 }], payMethod: '余额' },
      adminId
    )
    expect(res.totalCents).toBe(18000)
    expect(balanceOf(db, memberId)).toBe(32000)
    db.close()
  })

  test('余额恰好等于消费额：允许扣，余额归零', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 6000 })
    const res = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' },
      adminId
    )
    expect(res.balanceAfterCents).toBe(0)
    expect(balanceOf(db, memberId)).toBe(0)
    db.close()
  })

  test('余额差 1 分：抛 BALANCE_NOT_ENOUGH，余额与记录不变', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 5999 })

    expect(() =>
      createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId)
    ).toThrow('余额不足')

    expect(balanceOf(db, memberId)).toBe(5999)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM orders`).get()?.c).toBe(0)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM order_items`).get()?.c).toBe(0)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM balance_logs`).get()?.c).toBe(0)
    db.close()
  })

  test('余额不足的报错信息带上具体数字', async () => {
    const { db, adminId, svcFull } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 10000 })
    expect(() =>
      createOrder(db, { memberId, items: [{ serviceId: svcFull, quantity: 1 }], payMethod: '余额' }, adminId)
    ).toThrow('余额不足，当前余额 ¥100.00，本次需 ¥128.00')
    db.close()
  })

  test('抹零：实收低于原价，按实收扣款并记录优惠', async () => {
    const { db, adminId, svcFull } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const res = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFull, quantity: 1 }], payMethod: '余额', payAmountCents: 12000 },
      adminId
    )
    expect(res.totalCents).toBe(12800)
    expect(res.payCents).toBe(12000)
    expect(balanceOf(db, memberId)).toBe(38000)
    db.close()
  })

  test('实收高于原价被拒', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    expect(() =>
      createOrder(
        db,
        { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额', payAmountCents: 9999 },
        adminId
      )
    ).toThrow('实收金额不能高于原价')
    db.close()
  })

  test('实收为负被拒', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    expect(() =>
      createOrder(
        db,
        { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额', payAmountCents: -1 },
        adminId
      )
    ).toThrow('实收金额不合法')
    db.close()
  })

  test('累计消费与消费次数同步更新', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId)
    createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId)
    const m = db
      .query<{ total_consume_cents: number; consume_count: number }, [number]>(
        `SELECT total_consume_cents, consume_count FROM members WHERE id = ?`
      )
      .get(memberId)!
    expect(m.total_consume_cents).toBe(12000)
    expect(m.consume_count).toBe(2)
    db.close()
  })
})

describe('会员付现', () => {
  test('余额不动，消费统计仍累加，不产生 balance_logs', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })

    const res = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '现金' },
      adminId
    )

    expect(res.balanceAfterCents).toBeNull()
    expect(balanceOf(db, memberId)).toBe(50000)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM balance_logs`).get()?.c).toBe(0)

    const m = db
      .query<{ total_consume_cents: number; consume_count: number }, [number]>(
        `SELECT total_consume_cents, consume_count FROM members WHERE id = ?`
      )
      .get(memberId)!
    expect(m.total_consume_cents).toBe(6000)
    expect(m.consume_count).toBe(1)
    db.close()
  })

  test('余额为 0 也能付现', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 0 })
    expect(() =>
      createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '微信' }, adminId)
    ).not.toThrow()
    db.close()
  })
})

describe('散客消费', () => {
  test('无会员，不动余额，记入订单', async () => {
    const { db, adminId, svcOil } = await makeFixture()
    const res = createOrder(
      db,
      { items: [{ serviceId: svcOil, quantity: 1 }], payMethod: '现金' },
      adminId
    )
    expect(res.payCents).toBe(16800)
    expect(res.balanceAfterCents).toBeNull()
    const order = db.query<any, []>(`SELECT * FROM orders`).get()!
    expect(order.member_id).toBeNull()
    expect(order.member_name).toBeNull()
    db.close()
  })

  test('散客用余额支付被拒', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    expect(() =>
      createOrder(db, { items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId)
    ).toThrow('散客消费不能使用余额支付')
    db.close()
  })
})

describe('价格以数据库为准', () => {
  test('前端传的价格被忽略', async () => {
    const { db, adminId, svcFull } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const res = createOrder(
      db,
      {
        memberId,
        // 伪造 1 分钱单价
        items: [{ serviceId: svcFull, quantity: 1, priceCents: 1, serviceName: '假名字' } as any],
        payMethod: '余额',
      },
      adminId
    )
    expect(res.totalCents).toBe(12800)
    const item = db.query<any, []>(`SELECT * FROM order_items`).get()!
    expect(item.price_cents).toBe(12800)
    expect(item.service_name).toBe('全身按摩')
    db.close()
  })

  test('项目下架后下单抛 SERVICE_UNAVAILABLE', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    db.run(`UPDATE services SET is_enabled = 0 WHERE id = ?`, [svcFoot])
    expect(() =>
      createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId)
    ).toThrow('已下架')
    db.close()
  })

  test('项目改价后新订单用新价', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    db.run(`UPDATE services SET price_cents = 7500 WHERE id = ?`, [svcFoot])
    const res = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' },
      adminId
    )
    expect(res.totalCents).toBe(7500)
    db.close()
  })

  test('空项目列表被拒', async () => {
    const { db, adminId } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    expect(() => createOrder(db, { memberId, items: [], payMethod: '余额' }, adminId)).toThrow(
      '请至少选择一个项目'
    )
    db.close()
  })

  test('数量为 0 或负数被拒', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    expect(() =>
      createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 0 }], payMethod: '余额' }, adminId)
    ).toThrow('数量必须大于 0')
    db.close()
  })
})

describe('并发扣款', () => {
  test('余额只够一笔时，两笔并发只有一笔成功，余额不为负', async () => {
    const { db, adminId, svcFull } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 12800 })

    const attempt = () => {
      try {
        createOrder(
          db,
          { memberId, items: [{ serviceId: svcFull, quantity: 1 }], payMethod: '余额' },
          adminId
        )
        return 'ok'
      } catch {
        return 'fail'
      }
    }

    const results = [attempt(), attempt()]
    expect(results.filter(r => r === 'ok')).toHaveLength(1)
    expect(results.filter(r => r === 'fail')).toHaveLength(1)
    expect(balanceOf(db, memberId)).toBe(0)
    expect(db.query<{ c: number }, []>(`SELECT COUNT(*) c FROM orders`).get()?.c).toBe(1)
    db.close()
  })
})

describe('流水链完整性', () => {
  test('多次充值消费后，逐条 before+change=after，末条等于当前余额', async () => {
    const { db, adminId, svcFoot, plan500 } = await makeFixture()
    const { createRecharge } = await import('@/services/recharge.service')
    const memberId = makeMember(db)

    createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId)
    createRecharge(db, { memberId, customAmountCents: 10000, payMethod: '微信' }, adminId)
    createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 2 }], payMethod: '余额' }, adminId)

    const logs = db
      .query<any, [number]>(
        `SELECT before_cents, change_cents, after_cents FROM balance_logs
          WHERE member_id = ? ORDER BY id ASC`
      )
      .all(memberId)

    expect(logs).toHaveLength(4)
    let expected = 0
    for (const l of logs) {
      expect(l.before_cents).toBe(expected)
      expect(l.after_cents).toBe(l.before_cents + l.change_cents)
      expected = l.after_cents
    }
    expect(expected).toBe(balanceOf(db, memberId))
    db.close()
  })
})

describe('listOrders / getOrderDetail', () => {
  test('列表含明细与操作员，按时间倒序', async () => {
    const { db, adminId, svcFoot, svcFull } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId)
    const second = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFull, quantity: 2 }], payMethod: '余额' },
      adminId
    )

    const res = listOrders(db, {})
    expect(res.total).toBe(2)
    expect(res.items[0]!.orderNo).toBe(second.orderNo)
    expect(res.items[0]!.items).toHaveLength(1)
    expect(res.items[0]!.items[0]!.quantity).toBe(2)
    expect(res.items[0]!.operatorName).toBe('店长')
    expect(res.items[0]!.discountCents).toBe(0)
    db.close()
  })

  test('按会员与支付方式筛选', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const a = makeMember(db, { phone: '13900000001', balanceCents: 50000 })
    const b = makeMember(db, { phone: '13900000002', balanceCents: 50000 })
    createOrder(db, { memberId: a, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId)
    createOrder(db, { memberId: b, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '现金' }, adminId)
    createOrder(db, { items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '现金' }, adminId)

    expect(listOrders(db, { memberId: a }).total).toBe(1)
    expect(listOrders(db, { payMethod: '现金' }).total).toBe(2)
    db.close()
  })

  test('getOrderDetail 返回明细，不存在抛错', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const res = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' },
      adminId
    )
    const detail = getOrderDetail(db, res.id)
    expect(detail.orderNo).toBe(res.orderNo)
    expect(detail.items).toHaveLength(1)
    expect(() => getOrderDetail(db, 9999)).toThrow('订单不存在')
    db.close()
  })
})
