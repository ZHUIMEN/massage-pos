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
