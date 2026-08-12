// src/routes/settings.route.ts
import { Elysia, t } from 'elysia'
import { authed, adminOnly, ok, toCents } from '@/routes/common'
import { toSettingsDto } from '@/routes/dto'
import { getSettings, updateSettings } from '@/services/settings.service'

export const settingsRoute = new Elysia({ prefix: '/api/settings' })
  .use(authed)
  .get('/', ({ db }) => ok(toSettingsDto(getSettings(db))))
  .use(adminOnly)
  .put(
    '/',
    ({ db, body }) =>
      ok(
        toSettingsDto(
          updateSettings(db, {
            storeName: body.storeName,
            storePhone: body.storePhone,
            storeAddress: body.storeAddress,
            businessHours: body.businessHours,
            lowBalanceThresholdCents: toCents(body.lowBalanceThreshold, '余额预警阈值'),
          })
        )
      ),
    {
      body: t.Object({
        storeName: t.String({ minLength: 1, maxLength: 50 }),
        storePhone: t.Optional(t.Nullable(t.String({ maxLength: 30 }))),
        storeAddress: t.Optional(t.Nullable(t.String({ maxLength: 100 }))),
        businessHours: t.Optional(t.Nullable(t.String({ maxLength: 30 }))),
        lowBalanceThreshold: t.Number({ minimum: 0 }),
      }),
    }
  )
