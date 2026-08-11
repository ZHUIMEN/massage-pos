// src/routes/service.route.ts
import { Elysia, t } from 'elysia'
import { authed, adminOnly, ok, toCents } from '@/routes/common'
import { toServiceDto, toPlanDto } from '@/routes/dto'
import {
  listServices, createService, updateService, deleteService,
  listRechargePlans, replaceRechargePlans,
} from '@/services/service.service'

const serviceBody = t.Object({
  name: t.String({ minLength: 1, maxLength: 50 }),
  price: t.Number({ exclusiveMinimum: 0 }),
  durationMinutes: t.Optional(t.Nullable(t.Integer({ minimum: 1 }))),
  sortOrder: t.Optional(t.Integer()),
  isEnabled: t.Optional(t.Boolean()),
})

export const serviceRoute = new Elysia()
  .use(authed)
  .get(
    '/api/services',
    ({ db, query }) =>
      ok(listServices(db, { includeDisabled: query.includeDisabled === 'true' }).map(toServiceDto)),
    { query: t.Object({ includeDisabled: t.Optional(t.String()) }) }
  )
  .get('/api/recharge-plans', ({ db }) => ok(listRechargePlans(db).map(toPlanDto)))
  .use(adminOnly)
  .post(
    '/api/services',
    ({ db, body }) =>
      ok(
        toServiceDto(
          createService(db, {
            name: body.name,
            priceCents: toCents(body.price, '价格'),
            durationMinutes: body.durationMinutes,
            sortOrder: body.sortOrder,
            isEnabled: body.isEnabled,
          })
        )
      ),
    { body: serviceBody }
  )
  .put(
    '/api/services/:id',
    ({ db, params, body }) =>
      ok(
        toServiceDto(
          updateService(db, params.id, {
            name: body.name,
            priceCents: toCents(body.price, '价格'),
            durationMinutes: body.durationMinutes,
            sortOrder: body.sortOrder,
            isEnabled: body.isEnabled,
          })
        )
      ),
    { params: t.Object({ id: t.Numeric() }), body: serviceBody }
  )
  .delete(
    '/api/services/:id',
    ({ db, params }) => {
      deleteService(db, params.id)
      return ok({ deleted: true })
    },
    { params: t.Object({ id: t.Numeric() }) }
  )
  .put(
    '/api/recharge-plans',
    ({ db, body }) =>
      ok(
        replaceRechargePlans(
          db,
          body.plans.map((p, i) => ({
            payCents: toCents(p.pay, '充值金额'),
            giftCents: toCents(p.gift ?? 0, '赠送金额'),
            sortOrder: p.sortOrder ?? i + 1,
          }))
        ).map(toPlanDto)
      ),
    {
      body: t.Object({
        plans: t.Array(
          t.Object({
            pay: t.Number({ exclusiveMinimum: 0 }),
            gift: t.Optional(t.Number({ minimum: 0 })),
            sortOrder: t.Optional(t.Integer()),
          }),
          { minItems: 1, maxItems: 20 }
        ),
      }),
    }
  )
