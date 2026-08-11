// src/services/service.service.ts
import type { Database } from 'bun:sqlite'
import { BizError } from '@/lib/errors'
import { nowTs } from '@/lib/date'

export interface ServiceItem {
  id: number
  name: string
  priceCents: number
  durationMinutes: number | null
  sortOrder: number
  isEnabled: boolean
}

interface ServiceRow {
  id: number
  name: string
  price_cents: number
  duration_minutes: number | null
  sort_order: number
  is_enabled: number
}

const SELECT_SERVICE = `SELECT id, name, price_cents, duration_minutes, sort_order, is_enabled FROM services`

const toService = (r: ServiceRow): ServiceItem => ({
  id: r.id,
  name: r.name,
  priceCents: r.price_cents,
  durationMinutes: r.duration_minutes,
  sortOrder: r.sort_order,
  isEnabled: r.is_enabled === 1,
})

export function listServices(db: Database, opts: { includeDisabled?: boolean }): ServiceItem[] {
  const cond = opts.includeDisabled ? '' : 'AND is_enabled = 1'
  return db
    .query<ServiceRow, []>(
      `${SELECT_SERVICE} WHERE deleted_at IS NULL ${cond} ORDER BY sort_order ASC, id ASC`
    )
    .all()
    .map(toService)
}

/** 收银时取项目。停用或已删除返回 null，由调用方决定报什么错。 */
export function getEnabledService(db: Database, id: number): ServiceItem | null {
  const row = db
    .query<ServiceRow, [number]>(
      `${SELECT_SERVICE} WHERE id = ? AND deleted_at IS NULL AND is_enabled = 1`
    )
    .get(id)
  return row ? toService(row) : null
}

export interface SaveServiceInput {
  name: string
  priceCents: number
  durationMinutes?: number | null
  sortOrder?: number
  isEnabled?: boolean
}

function assertServiceInput(input: SaveServiceInput): string {
  const name = input.name.trim()
  if (!name) throw new BizError('INVALID_INPUT', '项目名称不能为空')
  if (!Number.isInteger(input.priceCents) || input.priceCents <= 0) {
    throw new BizError('INVALID_INPUT', '价格必须大于 0')
  }
  return name
}

export function createService(db: Database, input: SaveServiceInput): ServiceItem {
  const name = assertServiceInput(input)
  const id = Number(
    db.run(
      `INSERT INTO services (name, price_cents, duration_minutes, sort_order, is_enabled)
       VALUES (?, ?, ?, ?, ?)`,
      [
        name,
        input.priceCents,
        input.durationMinutes ?? null,
        input.sortOrder ?? 0,
        input.isEnabled === false ? 0 : 1,
      ]
    ).lastInsertRowid
  )
  return toService(db.query<ServiceRow, [number]>(`${SELECT_SERVICE} WHERE id = ?`).get(id)!)
}

export function updateService(db: Database, id: number, input: SaveServiceInput): ServiceItem {
  const existing = db
    .query<ServiceRow, [number]>(`${SELECT_SERVICE} WHERE id = ? AND deleted_at IS NULL`)
    .get(id)
  if (!existing) throw new BizError('SERVICE_NOT_FOUND', '项目不存在')

  const name = assertServiceInput(input)
  db.run(
    `UPDATE services SET name = ?, price_cents = ?, duration_minutes = ?, sort_order = ?, is_enabled = ?
       WHERE id = ?`,
    [
      name,
      input.priceCents,
      input.durationMinutes ?? null,
      input.sortOrder ?? existing.sort_order,
      input.isEnabled === false ? 0 : 1,
      id,
    ]
  )
  return toService(db.query<ServiceRow, [number]>(`${SELECT_SERVICE} WHERE id = ?`).get(id)!)
}

/** 软删除。历史订单明细已有名称与价格快照，不受影响。 */
export function deleteService(db: Database, id: number): void {
  const row = db
    .query<{ id: number }, [number]>(`SELECT id FROM services WHERE id = ? AND deleted_at IS NULL`)
    .get(id)
  if (!row) throw new BizError('SERVICE_NOT_FOUND', '项目不存在')
  db.run(`UPDATE services SET deleted_at = ? WHERE id = ?`, [nowTs(), id])
}

export interface RechargePlan {
  id: number
  payCents: number
  giftCents: number
  totalCents: number
  sortOrder: number
  isEnabled: boolean
}

interface PlanRow {
  id: number
  pay_cents: number
  gift_cents: number
  sort_order: number
  is_enabled: number
}

const toPlan = (r: PlanRow): RechargePlan => ({
  id: r.id,
  payCents: r.pay_cents,
  giftCents: r.gift_cents,
  totalCents: r.pay_cents + r.gift_cents,
  sortOrder: r.sort_order,
  isEnabled: r.is_enabled === 1,
})

export function listRechargePlans(db: Database): RechargePlan[] {
  return db
    .query<PlanRow, []>(
      `SELECT id, pay_cents, gift_cents, sort_order, is_enabled FROM recharge_plans
        WHERE is_enabled = 1 ORDER BY sort_order ASC, id ASC`
    )
    .all()
    .map(toPlan)
}

/** 充值时取档位。停用的返回 null。 */
export function getRechargePlan(db: Database, id: number): RechargePlan | null {
  const row = db
    .query<PlanRow, [number]>(
      `SELECT id, pay_cents, gift_cents, sort_order, is_enabled FROM recharge_plans
        WHERE id = ? AND is_enabled = 1`
    )
    .get(id)
  return row ? toPlan(row) : null
}

export interface SavePlanInput {
  payCents: number
  giftCents: number
  sortOrder?: number
}

/**
 * 覆盖式保存档位。旧档位停用而非删除——历史充值记录通过 plan_id 引用它们，
 * 物理删除会断裂外键。
 */
export function replaceRechargePlans(db: Database, plans: SavePlanInput[]): RechargePlan[] {
  for (const p of plans) {
    if (!Number.isInteger(p.payCents) || p.payCents <= 0) {
      throw new BizError('INVALID_INPUT', '充值金额必须大于 0')
    }
    if (!Number.isInteger(p.giftCents) || p.giftCents < 0) {
      throw new BizError('INVALID_INPUT', '赠送金额不能为负')
    }
  }

  db.transaction(() => {
    db.run(`UPDATE recharge_plans SET is_enabled = 0`)
    const insert = db.prepare(
      `INSERT INTO recharge_plans (pay_cents, gift_cents, sort_order, is_enabled) VALUES (?, ?, ?, 1)`
    )
    plans.forEach((p, i) => insert.run(p.payCents, p.giftCents, p.sortOrder ?? i + 1))
  }).immediate()

  return listRechargePlans(db)
}
