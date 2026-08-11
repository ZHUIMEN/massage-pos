// src/routes/auth.route.ts
// 认证接口：登录、取当前用户、改密码。
import { Elysia, t } from 'elysia'
import { base, authed, ok } from '@/routes/common'
import { BizError } from '@/lib/errors'
import { login, changePassword, getAdminById } from '@/services/admin.service'

export const authRoute = new Elysia({ prefix: '/api/auth' })
  .use(base)
  .post(
    '/login',
    async ({ body, db, jwt }) => {
      const user = await login(db, body.username, body.password)
      // sub 存数字 id（DB 主键，后续查库要用 number）。@elysiajs/jwt 的 claim 类型
      // 把 sub 声明为 string，这里在边界处放宽；验签侧 common.ts 同样按 JwtPayload 还原。
      const token = await jwt.sign({
        sub: user.id,
        username: user.username,
        role: user.role,
      } as unknown as Parameters<typeof jwt.sign>[0])
      return ok({ token, user })
    },
    {
      body: t.Object({
        username: t.String({ minLength: 1 }),
        password: t.String({ minLength: 1 }),
      }),
    }
  )
  .use(authed)
  .get('/me', ({ db, currentUser }) => {
    if (!currentUser) throw new BizError('UNAUTHORIZED', '请先登录')
    return ok(getAdminById(db, currentUser.sub))
  })
  .post(
    '/password',
    async ({ body, db, currentUser }) => {
      if (!currentUser) throw new BizError('UNAUTHORIZED', '请先登录')
      await changePassword(db, currentUser.sub, body.oldPassword, body.newPassword)
      return ok({ changed: true })
    },
    {
      body: t.Object({
        oldPassword: t.String({ minLength: 1 }),
        newPassword: t.String({ minLength: 1 }),
      }),
    }
  )
