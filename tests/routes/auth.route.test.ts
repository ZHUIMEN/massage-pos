// tests/routes/auth.route.test.ts
import { describe, expect, test } from 'bun:test'
import { makeApp, jsonReq } from '../helpers/app'
import { authRoute } from '@/routes/auth.route'

const mount = (app: any) => app.use(authRoute)

describe('POST /api/auth/login', () => {
  test('成功返回 token 与用户信息', async () => {
    const { app } = await makeApp(mount)
    const res = await app.handle(
      jsonReq('/api/auth/login', 'POST', { username: 'boss', password: 'pw123456' })
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.success).toBe(true)
    expect(body.data.token).toBeTruthy()
    expect(body.data.user).toMatchObject({ username: 'boss', role: 'admin', displayName: '店长' })
  })

  test('密码错误返回 401', async () => {
    const { app } = await makeApp(mount)
    const res = await app.handle(
      jsonReq('/api/auth/login', 'POST', { username: 'boss', password: 'wrong' })
    )
    expect(res.status).toBe(401)
    const body = (await res.json()) as any
    expect(body.success).toBe(false)
    expect(body.error.code).toBe('BAD_CREDENTIALS')
  })

  test('缺参数返回 422', async () => {
    const { app } = await makeApp(mount)
    const res = await app.handle(jsonReq('/api/auth/login', 'POST', { username: 'boss' }))
    expect(res.status).toBe(422)
  })
})

describe('GET /api/auth/me', () => {
  test('带 token 返回当前用户', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token('admin')
    const res = await app.handle(jsonReq('/api/auth/me', 'GET', undefined, t))
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.data.username).toBe('boss')
  })

  test('无 token 返回 401', async () => {
    const { app } = await makeApp(mount)
    const res = await app.handle(jsonReq('/api/auth/me', 'GET'))
    expect(res.status).toBe(401)
    const body = (await res.json()) as any
    expect(body.error.code).toBe('UNAUTHORIZED')
  })

  test('伪造 token 返回 401', async () => {
    const { app } = await makeApp(mount)
    const res = await app.handle(jsonReq('/api/auth/me', 'GET', undefined, 'not-a-real-token'))
    expect(res.status).toBe(401)
  })
})

describe('POST /api/auth/password', () => {
  test('改密成功后可用新密码登录', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token('admin')
    const res = await app.handle(
      jsonReq('/api/auth/password', 'POST', { oldPassword: 'pw123456', newPassword: 'newpw8888' }, t)
    )
    expect(res.status).toBe(200)

    const login = await app.handle(
      jsonReq('/api/auth/login', 'POST', { username: 'boss', password: 'newpw8888' })
    )
    expect(login.status).toBe(200)
  })

  test('原密码错误返回 401', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token('admin')
    const res = await app.handle(
      jsonReq('/api/auth/password', 'POST', { oldPassword: 'wrong', newPassword: 'newpw8888' }, t)
    )
    expect(res.status).toBe(401)
  })

  test('新密码太短返回 400', async () => {
    const { app, token } = await makeApp(mount)
    const t = await token('admin')
    const res = await app.handle(
      jsonReq('/api/auth/password', 'POST', { oldPassword: 'pw123456', newPassword: '123' }, t)
    )
    expect(res.status).toBe(400)
    const body = (await res.json()) as any
    expect(body.error.code).toBe('WEAK_PASSWORD')
  })
})
