// src/routes/admin.route.ts
import { Elysia, t } from 'elysia'
import { adminOnly, ok } from '@/routes/common'
import { BizError } from '@/lib/errors'
import {
  listAdmins, createAdmin, updateAdmin, toggleAdminStatus, deleteAdmin, resetPassword,
} from '@/services/admin.service'

export const adminRoute = new Elysia({ prefix: '/api/admins' })
  .use(adminOnly)
  .get('/', ({ db }) => ok(listAdmins(db)))
  .post(
    '/',
    async ({ db, body, currentUser }) => {
      if (!currentUser) throw new BizError('UNAUTHORIZED', '请先登录')
      return ok(await createAdmin(db, {
        username: body.username,
        displayName: body.displayName,
        role: body.role ?? 'staff',
        password: body.password,
      }))
    },
    {
      body: t.Object({
        username: t.String({ minLength: 1, maxLength: 30 }),
        displayName: t.String({ minLength: 1, maxLength: 30 }),
        role: t.Optional(t.Union([t.Literal('admin'), t.Literal('staff')])),
        password: t.String({ minLength: 6 }),
      }),
    }
  )
  .put(
    '/:id',
    async ({ db, params, body }) => {
      return ok(await updateAdmin(db, params.id, {
        displayName: body.displayName,
        role: body.role,
        password: body.password,
      }))
    },
    {
      params: t.Object({ id: t.Numeric() }),
      body: t.Object({
        displayName: t.Optional(t.String({ minLength: 1, maxLength: 30 })),
        role: t.Optional(t.Union([t.Literal('admin'), t.Literal('staff')])),
        password: t.Optional(t.String({ minLength: 6 })),
      }),
    }
  )
  .patch(
    '/:id/status',
    ({ db, params }) => ok(toggleAdminStatus(db, params.id)),
    { params: t.Object({ id: t.Numeric() }) }
  )
  .patch(
    '/:id/password',
    async ({ db, params, body }) => {
      await resetPassword(db, params.id, body.password)
      return ok({ reset: true })
    },
    {
      params: t.Object({ id: t.Numeric() }),
      body: t.Object({ password: t.String({ minLength: 6 }) }),
    }
  )
  .delete(
    '/:id',
    ({ db, params, currentUser }) => {
      if (!currentUser) throw new BizError('UNAUTHORIZED', '请先登录')
      deleteAdmin(db, params.id, currentUser.sub)
      return ok({ deleted: true })
    },
    { params: t.Object({ id: t.Numeric() }) }
  )
