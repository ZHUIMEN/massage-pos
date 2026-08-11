// tests/routes/cashier.route.test.ts
import { describe, expect, test } from 'bun:test'
import { makeApp, jsonReq } from '../helpers/app'
import { authRoute } from '@/routes/auth.route'
import { rechargeRoute } from '@/routes/recharge.route'
import { orderRoute } from '@/routes/order.route'
import { statsRoute } from '@/routes/stats.route'
import { settingsRoute } from '@/routes/settings.route'
import { makeMember } from '../helpers/fixture'

const mount = (app: any) =>
  app.use(authRoute).use(rechargeRoute).use(orderRoute).use(statsRoute).use(settingsRoute)

describe('POST /api/recharges', () => {
  test('按档位充值,返回元单位', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token()
    const memberId = makeMember(fx.db)

    const res = await app.handle(
      jsonReq('/api/recharges', 'POST', { memberId, planId: fx.plan500, payMethod: '现金' }, t)
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.data.total).toBe(580)
    expect(body.data.balanceAfter).toBe(580)
    expect(body.data.rechargeNo).toMatch(/^R/)
  })

  test('自定义金额充值,元转分正确', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token()
    const memberId = makeMember(fx.db)

    const res = await app.handle(
      jsonReq('/api/recharges', 'POST', { memberId, customAmount: 234.5, payMethod: '微信' }, t)
    )
    expect(((await res.json()) as any).data.total).toBe(234.5)
    const row = fx.db.query<{ pay_cents: number }, []>(`SELECT pay_cents FROM recharges`).get()!
    expect(row.pay_cents).toBe(23450)
  })

  test('会员不存在返回 404', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token()
    const res = await app.handle(
      jsonReq('/api/recharges', 'POST', { memberId: 9999, planId: fx.plan500, payMethod: '现金' }, t)
    )
    expect(res.status).toBe(404)
  })

  test('支付方式非法返回 422', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token()
    const memberId = makeMember(fx.db)
    const res = await app.handle(
      jsonReq('/api/recharges', 'POST', { memberId, planId: fx.plan500, payMethod: '余额' }, t)
    )
    expect(res.status).toBe(422)
  })

  test('staff 可以充值', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token('staff')
    const memberId = makeMember(fx.db)
    const res = await app.handle(
      jsonReq('/api/recharges', 'POST', { memberId, planId: fx.plan500, payMethod: '现金' }, t)
    )
    expect(res.status).toBe(200)
  })
})

describe('POST /api/orders', () => {
  test('划卡消费返回扣后余额', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token()
    const memberId = makeMember(fx.db, { balanceCents: 50000 })

    const res = await app.handle(
      jsonReq(
        '/api/orders',
        'POST',
        { memberId, items: [{ serviceId: fx.svcFull, quantity: 1 }], payMethod: '余额' },
        t
      )
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.data.total).toBe(128)
    expect(body.data.pay).toBe(128)
    expect(body.data.balanceAfter).toBe(372)
  })

  test('余额不足返回 400 且带具体金额', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token()
    const memberId = makeMember(fx.db, { balanceCents: 5999 })

    const res = await app.handle(
      jsonReq(
        '/api/orders',
        'POST',
        { memberId, items: [{ serviceId: fx.svcFoot, quantity: 1 }], payMethod: '余额' },
        t
      )
    )
    expect(res.status).toBe(400)
    const body = (await res.json()) as any
    expect(body.error.code).toBe('BALANCE_NOT_ENOUGH')
    expect(body.error.message).toContain('¥59.99')
  })

  test('散客付现', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token()
    const res = await app.handle(
      jsonReq('/api/orders', 'POST', { items: [{ serviceId: fx.svcOil, quantity: 1 }], payMethod: '现金' }, t)
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.data.pay).toBe(168)
    expect(body.data.balanceAfter).toBeNull()
  })

  test('抹零:实收 120 元,原价 128 元', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token()
    const memberId = makeMember(fx.db, { balanceCents: 50000 })
    const res = await app.handle(
      jsonReq(
        '/api/orders',
        'POST',
        {
          memberId,
          items: [{ serviceId: fx.svcFull, quantity: 1 }],
          payMethod: '余额',
          payAmount: 120,
        },
        t
      )
    )
    const body = (await res.json()) as any
    expect(body.data.total).toBe(128)
    expect(body.data.pay).toBe(120)
  })

  test('空项目返回 422', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token()
    const res = await app.handle(jsonReq('/api/orders', 'POST', { items: [], payMethod: '现金' }, t))
    expect(res.status).toBe(422)
  })
})

describe('撤销权限', () => {
  test('staff 撤销订单返回 403', async () => {
    const { app, token, fx } = await makeApp(mount)
    const admin = await token('admin')
    const staff = await token('staff')
    const memberId = makeMember(fx.db, { balanceCents: 50000 })

    const created = await app.handle(
      jsonReq(
        '/api/orders',
        'POST',
        { memberId, items: [{ serviceId: fx.svcFoot, quantity: 1 }], payMethod: '余额' },
        admin
      )
    )
    const id = ((await created.json()) as any).data.id

    const res = await app.handle(jsonReq(`/api/orders/${id}/cancel`, 'POST', undefined, staff))
    expect(res.status).toBe(403)
  })

  test('admin 撤销订单成功,余额回补', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token('admin')
    const memberId = makeMember(fx.db, { balanceCents: 50000 })

    const created = await app.handle(
      jsonReq(
        '/api/orders',
        'POST',
        { memberId, items: [{ serviceId: fx.svcFoot, quantity: 1 }], payMethod: '余额' },
        t
      )
    )
    const id = ((await created.json()) as any).data.id

    const res = await app.handle(jsonReq(`/api/orders/${id}/cancel`, 'POST', undefined, t))
    expect(res.status).toBe(200)

    const balance = fx.db
      .query<{ b: number }, [number]>(`SELECT balance_cents b FROM members WHERE id = ?`)
      .get(memberId)!.b
    expect(balance).toBe(50000)
  })

  test('staff 撤销充值返回 403', async () => {
    const { app, token, fx } = await makeApp(mount)
    const admin = await token('admin')
    const staff = await token('staff')
    const memberId = makeMember(fx.db)

    const created = await app.handle(
      jsonReq('/api/recharges', 'POST', { memberId, planId: fx.plan500, payMethod: '现金' }, admin)
    )
    const id = ((await created.json()) as any).data.id

    const res = await app.handle(jsonReq(`/api/recharges/${id}/cancel`, 'POST', undefined, staff))
    expect(res.status).toBe(403)
  })
})

describe('GET /api/stats/today', () => {
  test('营收口径正确:充值计入,划卡不计入', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token()
    const memberId = makeMember(fx.db, { balanceCents: 50000 })

    await app.handle(jsonReq('/api/recharges', 'POST', { memberId, planId: fx.plan500, payMethod: '现金' }, t))
    await app.handle(
      jsonReq(
        '/api/orders',
        'POST',
        { memberId, items: [{ serviceId: fx.svcFoot, quantity: 1 }], payMethod: '余额' },
        t
      )
    )

    const res = await app.handle(jsonReq('/api/stats/today', 'GET', undefined, t))
    const body = (await res.json()) as any
    expect(body.data.revenue).toBe(500)
    expect(body.data.serviceFlow).toBe(60)
    expect(body.data.giftAmount).toBe(80)
    expect(body.data.orderCount).toBe(1)
  })

  test('项目排行以元返回', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token()
    const memberId = makeMember(fx.db, { balanceCents: 50000 })
    await app.handle(
      jsonReq(
        '/api/orders',
        'POST',
        { memberId, items: [{ serviceId: fx.svcFoot, quantity: 2 }], payMethod: '余额' },
        t
      )
    )
    const res = await app.handle(jsonReq('/api/stats/services', 'GET', undefined, t))
    const body = (await res.json()) as any
    expect(body.data[0]).toMatchObject({ serviceName: '足疗', count: 2, amount: 120 })
  })
})

describe('设置接口', () => {
  test('staff 读取设置可以,修改返回 403', async () => {
    const { app, token } = await makeApp(mount)
    const staff = await token('staff')
    expect((await app.handle(jsonReq('/api/settings', 'GET', undefined, staff))).status).toBe(200)
    const res = await app.handle(
      jsonReq('/api/settings', 'PUT', { storeName: 'X', lowBalanceThreshold: 50 }, staff)
    )
    expect(res.status).toBe(403)
  })

  test('admin 修改设置,阈值元转分', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token('admin')
    const res = await app.handle(
      jsonReq('/api/settings', 'PUT', { storeName: '康泰按摩', lowBalanceThreshold: 100 }, t)
    )
    expect(res.status).toBe(200)
    expect(((await res.json()) as any).data.lowBalanceThreshold).toBe(100)
    const row = fx.db
      .query<{ low_balance_threshold_cents: number }, []>(
        `SELECT low_balance_threshold_cents FROM settings WHERE id = 1`
      )
      .get()!
    expect(row.low_balance_threshold_cents).toBe(10000)
  })
})
