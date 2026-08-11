// src/services/recharge.service.ts
import type { Database } from 'bun:sqlite'
import { BizError } from '@/lib/errors'
import { genRechargeNo } from '@/lib/no-gen'
import { nowTs, todayRange } from '@/lib/date'
import { getMemberById } from '@/services/member.service'
import { getRechargePlan } from '@/services/service.service'
import { RECHARGE_PAY_METHODS, type RechargePayMethod, type RecordStatus } from '@/shared/types'

export interface CreateRechargeInput {
  memberId: number
  /** 二选一 */
  planId?: number
  customAmountCents?: number
  payMethod: RechargePayMethod
  remark?: string
}

export interface CreateRechargeResult {
  id: number
  rechargeNo: string
  payCents: number
  giftCents: number
  totalCents: number
  balanceAfterCents: number
}

/** 当分钟内已有充值数 + 1，作为单号序号。UNIQUE 约束兜底。 */
function nextRechargeSeq(db: Database): number {
  const from = nowTs() - 60
  const { c } = db
    .query<{ c: number }, [number]>(`SELECT COUNT(*) c FROM recharges WHERE created_at >= ?`)
    .get(from)!
  return c + 1
}

/**
 * 会员充值。金额一律由服务端决定：选档位则从 recharge_plans 读，
 * 自定义金额无赠送。前端传的金额不参与档位计算。
 */
export function createRecharge(
  db: Database,
  input: CreateRechargeInput,
  operatorId: number
): CreateRechargeResult {
  if (!RECHARGE_PAY_METHODS.includes(input.payMethod)) {
    throw new BizError('INVALID_PAY_METHOD', '支付方式不合法')
  }

  // 前置校验，快速失败；事务内的 UPDATE 守卫才是最终判定
  getMemberById(db, input.memberId)

  let payCents: number
  let giftCents: number
  let planId: number | null = null

  if (input.planId !== undefined) {
    const plan = getRechargePlan(db, input.planId)
    if (!plan) throw new BizError('PLAN_NOT_FOUND', '充值档位不存在或已停用')
    payCents = plan.payCents
    giftCents = plan.giftCents
    planId = plan.id
  } else if (input.customAmountCents !== undefined) {
    if (!Number.isInteger(input.customAmountCents) || input.customAmountCents <= 0) {
      throw new BizError('INVALID_INPUT', '充值金额必须大于 0')
    }
    payCents = input.customAmountCents
    giftCents = 0
  } else {
    throw new BizError('INVALID_INPUT', '请选择充值档位或输入充值金额')
  }

  const totalCents = payCents + giftCents
  const rechargeNo = genRechargeNo(nextRechargeSeq(db))
  const ts = nowTs()

  return db.transaction(() => {
    // 余额读写必须在同一事务内：UPDATE 是余额的唯一真源，
    // before 由 SQLite 返回的 after 反推，避免事务外的过期读。
    const updated = db
      .query<{ balance_cents: number }, [number, number, number, number]>(
        `UPDATE members
            SET balance_cents = balance_cents + ?,
                total_recharge_cents = total_recharge_cents + ?,
                updated_at = ?
          WHERE id = ? AND deleted_at IS NULL
          RETURNING balance_cents`
      )
      .get(totalCents, payCents, ts, input.memberId)

    if (!updated) throw new BizError('MEMBER_NOT_FOUND', '会员不存在')

    const afterCents = updated.balance_cents
    const beforeCents = afterCents - totalCents

    const rechargeId = Number(
      db.run(
        `INSERT INTO recharges (recharge_no, member_id, plan_id, pay_cents, gift_cents, total_cents,
           pay_method, remark, operator_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          rechargeNo, input.memberId, planId, payCents, giftCents, totalCents,
          input.payMethod, input.remark ?? null, operatorId, ts,
        ]
      ).lastInsertRowid
    )

    db.run(
      `INSERT INTO balance_logs (member_id, type, change_cents, before_cents, after_cents,
         related_type, related_id, remark, operator_id, created_at)
       VALUES (?, 'recharge', ?, ?, ?, 'recharge', ?, ?, ?, ?)`,
      [
        input.memberId, totalCents, beforeCents, afterCents,
        rechargeId, input.remark ?? null, operatorId, ts,
      ]
    )

    return {
      id: rechargeId,
      rechargeNo,
      payCents,
      giftCents,
      totalCents,
      balanceAfterCents: afterCents,
    }
  }).immediate()
}

export interface RechargeRecord {
  id: number
  rechargeNo: string
  memberId: number
  memberName: string
  planId: number | null
  payCents: number
  giftCents: number
  totalCents: number
  payMethod: RechargePayMethod
  status: RecordStatus
  cancelledAt: number | null
  remark: string | null
  operatorName: string
  createdAt: number
}

export interface ListRechargesQuery {
  memberId?: number
  payMethod?: RechargePayMethod
  status?: RecordStatus
  /** YYYY-MM-DD，含当日 */
  dateFrom?: string
  dateTo?: string
  page?: number
  pageSize?: number
}

const mapRecharge = (r: any): RechargeRecord => ({
  id: r.id,
  rechargeNo: r.recharge_no,
  memberId: r.member_id,
  memberName: r.member_name,
  planId: r.plan_id,
  payCents: r.pay_cents,
  giftCents: r.gift_cents,
  totalCents: r.total_cents,
  payMethod: r.pay_method,
  status: r.status,
  cancelledAt: r.cancelled_at,
  remark: r.remark,
  operatorName: r.operator_name,
  createdAt: r.created_at,
})

/** 构造日期区间条件。dateFrom 取当日 00:00，dateTo 取次日 00:00（右开）。 */
export function buildDateWhere(
  dateFrom?: string,
  dateTo?: string
): { sql: string; params: number[] } {
  const parts: string[] = []
  const params: number[] = []
  if (dateFrom) {
    parts.push('created_at >= ?')
    params.push(todayRange(dateFrom).startTs)
  }
  if (dateTo) {
    parts.push('created_at < ?')
    params.push(todayRange(dateTo).endTs)
  }
  return { sql: parts.length ? ` AND ${parts.join(' AND ')}` : '', params }
}

export function listRecharges(
  db: Database,
  query: ListRechargesQuery
): { items: RechargeRecord[]; total: number; page: number; pageSize: number } {
  const page = Math.max(1, query.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 20))

  const where: string[] = ['1 = 1']
  const params: (string | number)[] = []

  if (query.memberId !== undefined) {
    where.push('r.member_id = ?')
    params.push(query.memberId)
  }
  if (query.payMethod) {
    where.push('r.pay_method = ?')
    params.push(query.payMethod)
  }
  if (query.status) {
    where.push('r.status = ?')
    params.push(query.status)
  }
  const dateCond = buildDateWhere(query.dateFrom, query.dateTo)
  const whereSql = `WHERE ${where.join(' AND ')}${dateCond.sql.replace(/created_at/g, 'r.created_at')}`
  params.push(...dateCond.params)

  const { total } = db
    .query<{ total: number }, any[]>(`SELECT COUNT(*) total FROM recharges r ${whereSql}`)
    .get(...params)!

  const items = db
    .query<any, any[]>(
      `SELECT r.*, m.name AS member_name, a.display_name AS operator_name
         FROM recharges r
         JOIN members m ON m.id = r.member_id
         JOIN admins a ON a.id = r.operator_id
         ${whereSql}
        ORDER BY r.created_at DESC, r.id DESC
        LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, (page - 1) * pageSize)
    .map(mapRecharge)

  return { items, total, page, pageSize }
}
