// src/routes/common.ts
// 路由层公共设施：响应封装、金额转换、共用校验片段、基础插件（JWT / DB / 错误处理 / 鉴权）。
import { Elysia, t } from 'elysia'
import jwt from '@elysiajs/jwt'
import { BizError, httpStatusForCode } from '@/lib/errors'
import { JWT_SECRET, JWT_EXP, type JwtPayload } from '@/lib/auth'
import { getDb } from '@/db'
import { centsToYuan, yuanToCents } from '@/lib/money'
import type { ApiErr, ApiOk } from '@/shared/types'

export const ok = <T>(data: T): ApiOk<T> => ({ success: true, data })
export const fail = (code: string, message: string): ApiErr => ({
  success: false,
  error: { code, message },
})

/** 元 → 分，输入非法时抛业务错误而非 Error，避免 500。 */
export function toCents(yuan: number, label = '金额'): number {
  try {
    return yuanToCents(yuan)
  } catch {
    throw new BizError('INVALID_INPUT', `${label}不合法`)
  }
}

export const toYuan = centsToYuan

/** 分页查询参数，所有列表接口共用。 */
export const pageQuery = {
  page: t.Optional(t.Numeric({ minimum: 1 })),
  pageSize: t.Optional(t.Numeric({ minimum: 1, maximum: 100 })),
}

export const dateQuery = {
  dateFrom: t.Optional(t.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' })),
  dateTo: t.Optional(t.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' })),
}

/**
 * 基础插件：JWT、数据库、统一错误处理。
 * 所有路由模块都 .use(base) 以获得 db / jwt / 错误格式。
 *
 * db 用 derive 而非 decorate：decorate 会在模块导入时就调用 getDb()，
 * 而单例要等 server.ts / 测试工厂调用 setDb() 才有值，导入即抛错。
 * derive 延迟到每次请求再取，导入期零副作用。
 *
 * derive 与 onError 都用 as: 'global'。scoped 只向上传播一层，而实际结构是
 * base → authed → memberRoute → app 共三层：用 scoped 时嵌套路由里 db 为
 * undefined，鉴权异常也不过 onError（返回 500 纯文本而非 401 结构化 JSON），
 * 根实例的 404 同样漏出。global 覆盖全部层级。
 */
export const base = new Elysia({ name: 'base' })
  .use(jwt({ name: 'jwt', secret: JWT_SECRET, exp: JWT_EXP }))
  .derive({ as: 'global' }, () => ({ db: getDb() }))
  .onError({ as: 'global' }, ({ code, error, set }) => {
    if (error instanceof BizError) {
      set.status = httpStatusForCode(error.code)
      return fail(error.code, error.message)
    }
    if (code === 'VALIDATION') {
      set.status = 422
      return fail('VALIDATION', '请求参数不合法')
    }
    if (code === 'NOT_FOUND') {
      set.status = 404
      return fail('NOT_FOUND', '接口不存在')
    }
    // 未预期异常：服务端打完整堆栈，返回给前端的信息不泄露内部细节
    console.error('[unhandled]', error)
    set.status = 500
    return fail('INTERNAL', '系统繁忙，请重试')
  })

/**
 * 需要登录的路由用它派生 currentUser。
 *
 * token 解析用 derive（as: global），每个请求都会尝试解析但不会 throw。
 * 未过鉴权的路由拿到 currentUser === null，由具体路由自行处理。
 * 需要强制鉴权的路由必须 .use(authed)——它的 onBeforeHandle 会在请求进入
 * 处理器前抛 UNAUTHORIZED。
 *
 * 之所以把 throw 移出 derive：derive as:global 会在所有路由（包括 / 等
 * 公开路由）上运行。之前 derive 里 throw 会让对 / 的静态资源请求也返回 401。
 */
export const authed = new Elysia({ name: 'authed' })
  .use(base)
  .derive({ as: 'global' }, async ({ jwt, headers }) => {
    const raw = headers.authorization
    const token = raw?.startsWith('Bearer ') ? raw.slice(7) : null
    if (!token) return { currentUser: null }
    const payload = (await jwt.verify(token)) as unknown as JwtPayload | false
    return { currentUser: payload || null }
  })
  .onBeforeHandle({ as: 'scoped' }, ({ currentUser }) => {
    if (!currentUser) throw new BizError('UNAUTHORIZED', '请先登录')
  })

/**
 * 需要 admin 角色的路由用它。撤销、改项目、改设置都走这里。
 * currentUser 在 authed 的 derive 里产生，derive 早于 beforeHandle 执行，
 * 正常请求必然有值；缺失只可能是未过鉴权，按未登录处理。
 */
export const adminOnly = new Elysia({ name: 'adminOnly' })
  .use(authed)
  .onBeforeHandle({ as: 'scoped' }, ({ currentUser }) => {
    if (!currentUser) throw new BizError('UNAUTHORIZED', '请先登录')
    if (currentUser.role !== 'admin') throw new BizError('FORBIDDEN', '仅店长可执行此操作')
  })
