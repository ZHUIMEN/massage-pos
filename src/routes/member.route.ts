// src/routes/member.route.ts
import { Elysia, t } from 'elysia'
import { authed, adminOnly, ok, toYuan, pageQuery } from '@/routes/common'
import { BizError } from '@/lib/errors'
import { toMemberDto, toOrderDto, toRechargeDto, toBalanceLogDto } from '@/routes/dto'
import {
  createMember, updateMember, deleteMember, getMemberById, listMembers,
  listBalanceLogs, getLowBalanceThreshold,
} from '@/services/member.service'
import { listRecharges } from '@/services/recharge.service'
import { listOrders } from '@/services/order.service'

const memberBody = t.Object({
  name: t.String({ minLength: 1, maxLength: 50 }),
  phone: t.String({ pattern: '^\\d{11}$' }),
  gender: t.Optional(t.Union([t.Literal('男'), t.Literal('女'), t.Literal('未知')])),
  birthday: t.Optional(t.Nullable(t.String())),
  remark: t.Optional(t.Nullable(t.String({ maxLength: 200 }))),
})

export const memberRoute = new Elysia({ prefix: '/api/members' })
  .use(authed)
  .get(
    '/',
    ({ db, query }) => {
      const threshold = getLowBalanceThreshold(db)
      const res = listMembers(db, {
        q: query.q,
        page: query.page,
        pageSize: query.pageSize,
        lowBalance: query.lowBalance === 'true',
      })
      return ok({ ...res, items: res.items.map(m => toMemberDto(m, threshold)) })
    },
    { query: t.Object({ q: t.Optional(t.String()), lowBalance: t.Optional(t.String()), ...pageQuery }) }
  )
  .post(
    '/',
    ({ db, body, currentUser }) => {
      if (!currentUser) throw new BizError('UNAUTHORIZED', '请先登录')
      return ok(toMemberDto(createMember(db, body, currentUser.sub), getLowBalanceThreshold(db)))
    },
    { body: memberBody }
  )
  .get(
    '/:id',
    ({ db, params }) => {
      const m = getMemberById(db, params.id)
      const threshold = getLowBalanceThreshold(db)
      const recharges = listRecharges(db, { memberId: m.id, pageSize: 10 })
      const orders = listOrders(db, { memberId: m.id, pageSize: 10 })
      return ok({
        ...toMemberDto(m, threshold),
        recentRecharges: recharges.items.map(toRechargeDto),
        recentOrders: orders.items.map(toOrderDto),
      })
    },
    { params: t.Object({ id: t.Numeric() }) }
  )
  .put(
    '/:id',
    ({ db, params, body }) =>
      ok(toMemberDto(updateMember(db, params.id, body), getLowBalanceThreshold(db))),
    { params: t.Object({ id: t.Numeric() }), body: memberBody }
  )
  .get(
    '/:id/logs',
    ({ db, params, query }) => {
      const res = listBalanceLogs(db, params.id, query)
      return ok({ ...res, items: res.items.map(toBalanceLogDto) })
    },
    { params: t.Object({ id: t.Numeric() }), query: t.Object(pageQuery) }
  )
  .use(adminOnly)
  .delete(
    '/:id',
    ({ db, params }) => {
      const { hadBalanceCents } = deleteMember(db, params.id)
      return ok({ hadBalance: toYuan(hadBalanceCents) })
    },
    { params: t.Object({ id: t.Numeric() }) }
  )
