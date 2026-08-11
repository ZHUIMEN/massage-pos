// tests/services/stats.service.test.ts
import { describe, expect, test } from 'bun:test'
import { makeFixture, makeMember } from '../helpers/fixture'
import { createRecharge, cancelRecharge } from '@/services/recharge.service'
import { createOrder, cancelOrder } from '@/services/order.service'
import { createMember } from '@/services/member.service'
import { todayStats, serviceRanking } from '@/services/stats.service'

describe('todayStats 营收口径', () => {
  test('划卡消费不计营收，计入服务流水', async () => {
    const { db, adminId, svcFull } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    createOrder(db, { memberId, items: [{ serviceId: svcFull, quantity: 1 }], payMethod: '余额' }, adminId)

    const s = todayStats(db)
    expect(s.revenueCents).toBe(0)
    expect(s.serviceFlowCents).toBe(12800)
    expect(s.orderCount).toBe(1)
    db.close()
  })

  test('充值实付计营收，赠送不计', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)

    const s = todayStats(db)
    expect(s.revenueCents).toBe(50000)
    expect(s.rechargeAmountCents).toBe(50000)
    expect(s.giftAmountCents).toBe(8000)
    expect(s.serviceFlowCents).toBe(0)
    db.close()
  })

  test('散客付现计营收', async () => {
    const { db, adminId, svcOil } = await makeFixture()
    createOrder(db, { items: [{ serviceId: svcOil, quantity: 1 }], payMethod: '现金' }, adminId)

    const s = todayStats(db)
    expect(s.revenueCents).toBe(16800)
    expect(s.serviceFlowCents).toBe(16800)
    db.close()
  })

  test('会员付现计营收', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '微信' }, adminId)

    const s = todayStats(db)
    expect(s.revenueCents).toBe(6000)
    expect(s.serviceFlowCents).toBe(6000)
    db.close()
  })

  test('营收 = 充值实付 + 非余额订单实收', async () => {
    const { db, adminId, plan500, svcFoot, svcOil } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)      // +500
    createOrder(db, { items: [{ serviceId: svcOil, quantity: 1 }], payMethod: '现金' }, adminId)  // +168
    createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId) // 不计

    const s = todayStats(db)
    expect(s.revenueCents).toBe(66800)
    expect(s.serviceFlowCents).toBe(22800)
    expect(s.orderCount).toBe(2)
    db.close()
  })

  test('撤销的记录不计入', async () => {
    const { db, adminId, plan500, svcOil } = await makeFixture()
    const memberId = makeMember(db)
    const r = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    const o = createOrder(db, { items: [{ serviceId: svcOil, quantity: 1 }], payMethod: '现金' }, adminId)
    cancelRecharge(db, r.id, adminId)
    cancelOrder(db, o.id, adminId)

    const s = todayStats(db)
    expect(s.revenueCents).toBe(0)
    expect(s.serviceFlowCents).toBe(0)
    expect(s.orderCount).toBe(0)
    db.close()
  })

  test('抹零后按实收统计', async () => {
    const { db, adminId, svcOil } = await makeFixture()
    createOrder(
      db,
      { items: [{ serviceId: svcOil, quantity: 1 }], payMethod: '现金', payAmountCents: 16000 },
      adminId
    )
    expect(todayStats(db).revenueCents).toBe(16000)
    db.close()
  })

  test('今日新增会员数', async () => {
    const { db, adminId } = await makeFixture()
    createMember(db, { name: 'A', phone: '13900000001' }, adminId)
    createMember(db, { name: 'B', phone: '13900000002' }, adminId)
    expect(todayStats(db).newMemberCount).toBe(2)
    db.close()
  })

  test('昨天的数据不计入今日', async () => {
    const { db, adminId, plan500 } = await makeFixture()
    const memberId = makeMember(db)
    const r = createRecharge(db, { memberId, planId: plan500, payMethod: '现金' }, adminId)
    db.run(`UPDATE recharges SET created_at = created_at - 86400 WHERE id = ?`, [r.id])
    expect(todayStats(db).revenueCents).toBe(0)
    db.close()
  })

  test('空库返回全 0', async () => {
    const { db } = await makeFixture()
    const s = todayStats(db)
    expect(s).toEqual({
      revenueCents: 0,
      serviceFlowCents: 0,
      orderCount: 0,
      newMemberCount: 0,
      rechargeAmountCents: 0,
      giftAmountCents: 0,
    })
    db.close()
  })
})

describe('serviceRanking', () => {
  test('按金额倒序，统计次数与金额', async () => {
    const { db, adminId, svcFoot, svcFull } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 200000 })
    createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId)
    createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 2 }], payMethod: '余额' }, adminId)
    createOrder(db, { memberId, items: [{ serviceId: svcFull, quantity: 1 }], payMethod: '余额' }, adminId)

    const rank = serviceRanking(db, {})
    expect(rank).toHaveLength(2)
    expect(rank[0]!.serviceName).toBe('足疗')
    expect(rank[0]!.count).toBe(3)
    expect(rank[0]!.amountCents).toBe(18000)
    expect(rank[1]!.serviceName).toBe('全身按摩')
    expect(rank[1]!.count).toBe(1)
    db.close()
  })

  test('撤销单不计入排行', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    const o = createOrder(
      db,
      { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' },
      adminId
    )
    cancelOrder(db, o.id, adminId)
    expect(serviceRanking(db, {})).toHaveLength(0)
    db.close()
  })

  test('项目删除后仍按名称快照统计', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId)
    db.run(`UPDATE services SET deleted_at = unixepoch() WHERE id = ?`, [svcFoot])
    const rank = serviceRanking(db, {})
    expect(rank[0]!.serviceName).toBe('足疗')
    db.close()
  })

  test('按日期区间筛选', async () => {
    const { db, adminId, svcFoot } = await makeFixture()
    const memberId = makeMember(db, { balanceCents: 50000 })
    createOrder(db, { memberId, items: [{ serviceId: svcFoot, quantity: 1 }], payMethod: '余额' }, adminId)
    expect(serviceRanking(db, { dateFrom: '2020-01-01', dateTo: '2020-01-02' })).toHaveLength(0)
    db.close()
  })
})
