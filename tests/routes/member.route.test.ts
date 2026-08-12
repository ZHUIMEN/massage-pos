// tests/routes/member.route.test.ts
import { describe, expect, test } from 'bun:test'
import { makeApp, jsonReq } from '../helpers/app'
import { authRoute } from '@/routes/auth.route'
import { memberRoute } from '@/routes/member.route'
import { serviceRoute } from '@/routes/service.route'

const mount = (app: any) => app.use(authRoute).use(memberRoute).use(serviceRoute)

describe('会员接口', () => {
  test('新建会员，金额以元返回', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token()
    const res = await app.handle(
      jsonReq('/api/members', 'POST', { name: '王五', phone: '13900000001' }, t)
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.data.balance).toBe(0)
    expect(body.data.cardNo).toMatch(/^M/)
    expect(body.data.lowBalance).toBe(true)
  })

  test('手机号重复返回 400', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token()
    await app.handle(jsonReq('/api/members', 'POST', { name: 'A', phone: '13900000001' }, t))
    const res = await app.handle(jsonReq('/api/members', 'POST', { name: 'B', phone: '13900000001' }, t))
    expect(res.status).toBe(400)
    expect(((await res.json()) as any).error.code).toBe('PHONE_DUPLICATED')
  })

  test('手机号格式非法返回 422', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token()
    const res = await app.handle(jsonReq('/api/members', 'POST', { name: 'A', phone: '139' }, t))
    expect(res.status).toBe(422)
  })

  test('列表分页与搜索', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token()
    await app.handle(jsonReq('/api/members', 'POST', { name: '张伟', phone: '13911112222' }, t))
    await app.handle(jsonReq('/api/members', 'POST', { name: '李娜', phone: '13833334444' }, t))

    const all = await app.handle(jsonReq('/api/members?page=1&pageSize=10', 'GET', undefined, t))
    expect(((await all.json()) as any).data.total).toBe(2)

    const q = await app.handle(jsonReq('/api/members?q=张', 'GET', undefined, t))
    expect(((await q.json()) as any).data.items).toHaveLength(1)
  })

  test('余额以元返回（分转元正确）', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token()
    const created = await app.handle(
      jsonReq('/api/members', 'POST', { name: 'A', phone: '13900000001' }, t)
    )
    const id = ((await created.json()) as any).data.id
    fx.db.run(`UPDATE members SET balance_cents = 12345 WHERE id = ?`, [id])

    const res = await app.handle(jsonReq(`/api/members/${id}`, 'GET', undefined, t))
    expect(((await res.json()) as any).data.balance).toBe(123.45)
  })

  test('staff 不能删除会员（403）', async () => {
    const { app, token } = await makeApp(mount)
    const admin = await token('admin')
    const staff = await token('staff')
    const created = await app.handle(
      jsonReq('/api/members', 'POST', { name: 'A', phone: '13900000001' }, admin)
    )
    const id = ((await created.json()) as any).data.id

    const res = await app.handle(jsonReq(`/api/members/${id}`, 'DELETE', undefined, staff))
    expect(res.status).toBe(403)
    expect(((await res.json()) as any).error.code).toBe('FORBIDDEN')
  })

  test('admin 删除会员返回余额提示', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token('admin')
    const created = await app.handle(
      jsonReq('/api/members', 'POST', { name: 'A', phone: '13900000001' }, t)
    )
    const id = ((await created.json()) as any).data.id
    fx.db.run(`UPDATE members SET balance_cents = 38000 WHERE id = ?`, [id])

    const res = await app.handle(jsonReq(`/api/members/${id}`, 'DELETE', undefined, t))
    expect(res.status).toBe(200)
    expect(((await res.json()) as any).data.hadBalance).toBe(380)
  })

  test('未登录访问返回 401', async () => {
    const { app } = await makeApp(mount)
    const res = await app.handle(jsonReq('/api/members', 'GET'))
    expect(res.status).toBe(401)
  })
})

describe('项目接口', () => {
  test('列表以元返回价格', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token()
    const res = await app.handle(jsonReq('/api/services', 'GET', undefined, t))
    const body = (await res.json()) as any
    expect(body.data).toHaveLength(3)
    expect(body.data[0].price).toBe(60)
    expect(body.data[0].name).toBe('足疗')
  })

  test('staff 不能新建项目（403）', async () => {
    const { app, token } = await makeApp(mount)
    const staff = await token('staff')
    const res = await app.handle(
      jsonReq('/api/services', 'POST', { name: 'X', price: 88 }, staff)
    )
    expect(res.status).toBe(403)
  })

  test('admin 新建项目，元转分正确', async () => {
    const { app, token, fx } = await makeApp(mount)
    const t = await token('admin')
    const res = await app.handle(
      jsonReq('/api/services', 'POST', { name: '肩颈理疗', price: 98.5, durationMinutes: 45 }, t)
    )
    expect(res.status).toBe(200)
    expect(((await res.json()) as any).data.price).toBe(98.5)
    const row = fx.db
      .query<{ price_cents: number }, []>(`SELECT price_cents FROM services WHERE name='肩颈理疗'`)
      .get()!
    expect(row.price_cents).toBe(9850)
  })

  test('价格为 0 返回 422', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token('admin')
    const res = await app.handle(jsonReq('/api/services', 'POST', { name: 'X', price: 0 }, t))
    expect(res.status).toBe(422)
  })

  test('充值档位返回到账总额', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token()
    const res = await app.handle(jsonReq('/api/recharge-plans', 'GET', undefined, t))
    const body = (await res.json()) as any
    expect(body.data[0]).toMatchObject({ pay: 500, gift: 80, total: 580 })
  })

  test('admin 覆盖保存档位', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token('admin')
    const res = await app.handle(
      jsonReq('/api/recharge-plans', 'PUT', { plans: [{ pay: 200, gift: 10 }] }, t)
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.data).toHaveLength(1)
    expect(body.data[0].total).toBe(210)
  })
})
