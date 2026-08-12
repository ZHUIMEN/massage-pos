// src/routes/order.route.ts
import { Elysia, t } from 'elysia'
import { authed, adminOnly, ok, toCents, toYuan, pageQuery, dateQuery } from '@/routes/common'
import { toOrderDto } from '@/routes/dto'
import { createOrder, cancelOrder, listOrders, getOrderDetail } from '@/services/order.service'
import { BizError } from '@/lib/errors'

const orderPayMethod = t.Union([
  t.Literal('余额'), t.Literal('现金'), t.Literal('微信'),
  t.Literal('支付宝'), t.Literal('银行卡'), t.Literal('其他'),
])

export const orderRoute = new Elysia({ prefix: '/api/orders' })
  .use(authed)
  .post(
    '/',
    ({ db, body, currentUser }) => {
      if (!currentUser) {
        throw new BizError('UNAUTHORIZED', '请先登录')
      }
      const res = createOrder(
        db,
        {
          memberId: body.memberId,
          items: body.items,
          payMethod: body.payMethod,
          payAmountCents: body.payAmount !== undefined ? toCents(body.payAmount, '实收金额') : undefined,
          remark: body.remark,
        },
        currentUser.sub
      )
      return ok({
        id: res.id,
        orderNo: res.orderNo,
        total: toYuan(res.totalCents),
        pay: toYuan(res.payCents),
        balanceAfter: res.balanceAfterCents === null ? null : toYuan(res.balanceAfterCents),
      })
    },
    {
      body: t.Object({
        memberId: t.Optional(t.Integer({ minimum: 1 })),
        items: t.Array(
          t.Object({
            serviceId: t.Integer({ minimum: 1 }),
            quantity: t.Integer({ minimum: 1, maximum: 999 }),
          }),
          { minItems: 1, maxItems: 50 }
        ),
        payMethod: orderPayMethod,
        payAmount: t.Optional(t.Number({ minimum: 0 })),
        remark: t.Optional(t.String({ maxLength: 200 })),
      }),
    }
  )
  .get(
    '/',
    ({ db, query }) => {
      const res = listOrders(db, {
        memberId: query.memberId,
        payMethod: query.payMethod,
        status: query.status,
        dateFrom: query.dateFrom,
        dateTo: query.dateTo,
        page: query.page,
        pageSize: query.pageSize,
      })
      return ok({ ...res, items: res.items.map(toOrderDto) })
    },
    {
      query: t.Object({
        memberId: t.Optional(t.Numeric()),
        payMethod: t.Optional(orderPayMethod),
        status: t.Optional(t.Union([t.Literal('completed'), t.Literal('cancelled')])),
        ...dateQuery,
        ...pageQuery,
      }),
    }
  )
  .get('/:id', ({ db, params }) => ok(toOrderDto(getOrderDetail(db, params.id))), {
    params: t.Object({ id: t.Numeric() }),
  })
  .use(adminOnly)
  .post(
    '/:id/cancel',
    ({ db, params, currentUser }) => {
      if (!currentUser) throw new BizError('UNAUTHORIZED', '请先登录')
      cancelOrder(db, params.id, currentUser.sub)
      return ok({ cancelled: true })
    },
    { params: t.Object({ id: t.Numeric() }) }
  )
