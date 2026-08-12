// src/routes/recharge.route.ts
import { Elysia, t } from 'elysia'
import { authed, adminOnly, ok, toCents, toYuan, pageQuery, dateQuery } from '@/routes/common'
import { toRechargeDto } from '@/routes/dto'
import { createRecharge, cancelRecharge, listRecharges } from '@/services/recharge.service'
import { BizError } from '@/lib/errors'

const payMethod = t.Union([
  t.Literal('现金'), t.Literal('微信'), t.Literal('支付宝'),
  t.Literal('银行卡'), t.Literal('其他'),
])

export const rechargeRoute = new Elysia({ prefix: '/api/recharges' })
  .use(authed)
  .post(
    '/',
    ({ db, body, currentUser }) => {
      if (!currentUser) throw new BizError('UNAUTHORIZED', '请先登录')
      if (body.planId === undefined && body.customAmount === undefined) {
        throw new BizError('INVALID_INPUT', '请选择充值档位或输入充值金额')
      }
      const res = createRecharge(
        db,
        {
          memberId: body.memberId,
          planId: body.planId,
          customAmountCents:
            body.planId === undefined && body.customAmount !== undefined
              ? toCents(body.customAmount, '充值金额')
              : undefined,
          payMethod: body.payMethod,
          remark: body.remark,
        },
        currentUser.sub
      )
      return ok({
        id: res.id,
        rechargeNo: res.rechargeNo,
        pay: toYuan(res.payCents),
        gift: toYuan(res.giftCents),
        total: toYuan(res.totalCents),
        balanceAfter: toYuan(res.balanceAfterCents),
      })
    },
    {
      body: t.Object({
        memberId: t.Integer({ minimum: 1 }),
        planId: t.Optional(t.Integer({ minimum: 1 })),
        customAmount: t.Optional(t.Number({ exclusiveMinimum: 0 })),
        payMethod,
        remark: t.Optional(t.String({ maxLength: 200 })),
      }),
    }
  )
  .get(
    '/',
    ({ db, query }) => {
      const res = listRecharges(db, {
        memberId: query.memberId,
        payMethod: query.payMethod,
        status: query.status,
        dateFrom: query.dateFrom,
        dateTo: query.dateTo,
        page: query.page,
        pageSize: query.pageSize,
      })
      return ok({ ...res, items: res.items.map(toRechargeDto) })
    },
    {
      query: t.Object({
        memberId: t.Optional(t.Numeric()),
        payMethod: t.Optional(payMethod),
        status: t.Optional(t.Union([t.Literal('completed'), t.Literal('cancelled')])),
        ...dateQuery,
        ...pageQuery,
      }),
    }
  )
  .use(adminOnly)
  .post(
    '/:id/cancel',
    ({ db, params, currentUser }) => {
      if (!currentUser) throw new BizError('UNAUTHORIZED', '请先登录')
      cancelRecharge(db, params.id, currentUser.sub)
      return ok({ cancelled: true })
    },
    { params: t.Object({ id: t.Numeric() }) }
  )
