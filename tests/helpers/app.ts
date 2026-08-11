// tests/helpers/app.ts
import { Elysia } from 'elysia'
import { setDb } from '@/db'
import { makeFixture, type Fixture } from './fixture'

/**
 * 建内存库 + 挂路由，返回可用 app.handle() 发模拟请求的实例。
 * routes 层通过 getDb() 单例取库，所以要先 setDb。
 */
export async function makeApp(
  mount: (app: Elysia) => Elysia
): Promise<{ app: Elysia; fx: Fixture; token: (role?: 'admin' | 'staff') => Promise<string> }> {
  const fx = await makeFixture()
  setDb(fx.db)

  const app = mount(new Elysia())

  const token = async (role: 'admin' | 'staff' = 'admin') => {
    const res = await app.handle(
      new Request('http://localhost/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          username: role === 'admin' ? 'boss' : 'qt',
          password: 'pw123456',
        }),
      })
    )
    const body = (await res.json()) as any
    if (!body?.success) throw new Error(`登录失败(${res.status}): ${JSON.stringify(body)}`)
    return body.data.token as string
  }

  return { app, fx, token }
}

export const jsonReq = (url: string, method: string, body?: unknown, token?: string) =>
  new Request(`http://localhost${url}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
