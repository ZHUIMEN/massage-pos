// tests/services/service.service.test.ts
import { describe, expect, test } from 'bun:test'
import { makeFixture } from '../helpers/fixture'
import {
  listServices, createService, updateService, deleteService, getEnabledService,
  listRechargePlans, replaceRechargePlans, getRechargePlan,
} from '@/services/service.service'

describe('listServices', () => {
  test('默认只返回启用项目，按 sort_order 升序', async () => {
    const { db, svcFoot } = await makeFixture()
    db.run(`UPDATE services SET is_enabled = 0 WHERE id = ?`, [svcFoot])
    const list = listServices(db, {})
    expect(list).toHaveLength(2)
    expect(list[0]!.name).toBe('全身按摩')
    db.close()
  })

  test('includeDisabled 返回全部（含停用，不含已删）', async () => {
    const { db, svcFoot, svcOil } = await makeFixture()
    db.run(`UPDATE services SET is_enabled = 0 WHERE id = ?`, [svcFoot])
    deleteService(db, svcOil)
    expect(listServices(db, { includeDisabled: true })).toHaveLength(2)
    db.close()
  })
})

describe('createService', () => {
  test('创建成功', async () => {
    const { db } = await makeFixture()
    const s = createService(db, { name: '肩颈理疗', priceCents: 9800, durationMinutes: 45 })
    expect(s.id).toBeGreaterThan(0)
    expect(s.priceCents).toBe(9800)
    expect(s.isEnabled).toBe(true)
    db.close()
  })

  test('价格必须大于 0', async () => {
    const { db } = await makeFixture()
    expect(() => createService(db, { name: 'X', priceCents: 0 })).toThrow('价格必须大于 0')
    expect(() => createService(db, { name: 'X', priceCents: -100 })).toThrow('价格必须大于 0')
    db.close()
  })

  test('名称不能为空', async () => {
    const { db } = await makeFixture()
    expect(() => createService(db, { name: '   ', priceCents: 100 })).toThrow('项目名称不能为空')
    db.close()
  })
})
describe('updateService', () => {
  test('改价不影响已有订单明细（明细为快照）', async () => {
    const { db, svcFoot, adminId } = await makeFixture()
    db.run(
      `INSERT INTO orders (order_no, total_cents, pay_cents, pay_method, operator_id)
       VALUES ('O1', 6000, 6000, '现金', ?)`,
      [adminId]
    )
    db.run(
      `INSERT INTO order_items (order_id, service_id, service_name, price_cents, quantity, subtotal_cents)
       VALUES (1, ?, '足疗', 6000, 1, 6000)`,
      [svcFoot]
    )
    updateService(db, svcFoot, { name: '足疗（升级）', priceCents: 8800 })
    const item = db
      .query<{ service_name: string; price_cents: number }, []>(
        `SELECT service_name, price_cents FROM order_items WHERE order_id = 1`
      )
      .get()!
    expect(item.service_name).toBe('足疗')
    expect(item.price_cents).toBe(6000)
    db.close()
  })

  test('停用项目', async () => {
    const { db, svcFoot } = await makeFixture()
    updateService(db, svcFoot, { name: '足疗', priceCents: 6000, isEnabled: false })
    expect(listServices(db, {})).toHaveLength(2)
    db.close()
  })

  test('不存在抛 SERVICE_NOT_FOUND', async () => {
    const { db } = await makeFixture()
    expect(() => updateService(db, 9999, { name: 'X', priceCents: 100 })).toThrow('项目不存在')
    db.close()
  })
})

describe('getEnabledService', () => {
  test('启用项目返回，停用项目返回 null', async () => {
    const { db, svcFoot } = await makeFixture()
    expect(getEnabledService(db, svcFoot)?.name).toBe('足疗')
    updateService(db, svcFoot, { name: '足疗', priceCents: 6000, isEnabled: false })
    expect(getEnabledService(db, svcFoot)).toBeNull()
    db.close()
  })

  test('已删除项目返回 null', async () => {
    const { db, svcFoot } = await makeFixture()
    deleteService(db, svcFoot)
    expect(getEnabledService(db, svcFoot)).toBeNull()
    db.close()
  })
})
describe('recharge plans', () => {
  test('列出启用档位并计算到账总额', async () => {
    const { db } = await makeFixture()
    const plans = listRechargePlans(db)
    expect(plans).toHaveLength(1)
    expect(plans[0]!.payCents).toBe(50000)
    expect(plans[0]!.giftCents).toBe(8000)
    expect(plans[0]!.totalCents).toBe(58000)
    db.close()
  })

  test('覆盖式保存档位', async () => {
    const { db } = await makeFixture()
    replaceRechargePlans(db, [
      { payCents: 20000, giftCents: 1000 },
      { payCents: 100000, giftCents: 25000 },
    ])
    const plans = listRechargePlans(db)
    expect(plans).toHaveLength(2)
    expect(plans[0]!.payCents).toBe(20000)
    expect(plans[1]!.giftCents).toBe(25000)
    db.close()
  })

  test('保存时校验金额', async () => {
    const { db } = await makeFixture()
    expect(() => replaceRechargePlans(db, [{ payCents: 0, giftCents: 0 }])).toThrow('充值金额必须大于 0')
    expect(() => replaceRechargePlans(db, [{ payCents: 100, giftCents: -1 }])).toThrow('赠送金额不能为负')
    db.close()
  })

  test('已被历史充值引用的旧档位不会被物理删除', async () => {
    const { db, plan500, adminId } = await makeFixture()
    db.run(`INSERT INTO members (card_no, name, phone) VALUES ('M1', '张三', '13800000001')`)
    db.run(
      `INSERT INTO recharges (recharge_no, member_id, plan_id, pay_cents, gift_cents, total_cents, pay_method, operator_id)
       VALUES ('R1', 1, ?, 50000, 8000, 58000, '现金', ?)`,
      [plan500, adminId]
    )
    replaceRechargePlans(db, [{ payCents: 20000, giftCents: 1000 }])
    // 旧档位被停用而非删除，外键不断裂
    const old = db
      .query<{ is_enabled: number }, [number]>(`SELECT is_enabled FROM recharge_plans WHERE id = ?`)
      .get(plan500)
    expect(old?.is_enabled).toBe(0)
    expect(listRechargePlans(db)).toHaveLength(1)
    db.close()
  })

  test('getRechargePlan 只返回启用档位', async () => {
    const { db, plan500 } = await makeFixture()
    expect(getRechargePlan(db, plan500)?.payCents).toBe(50000)
    db.run(`UPDATE recharge_plans SET is_enabled = 0 WHERE id = ?`, [plan500])
    expect(getRechargePlan(db, plan500)).toBeNull()
    db.close()
  })
})
