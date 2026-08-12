// src/services/member.service.ts
import type { Database } from 'bun:sqlite'
import { BizError } from '@/lib/errors'
import { genCardNo } from '@/lib/no-gen'
import { nowTs, todayRange } from '@/lib/date'
import type { Gender } from '@/shared/types'

export interface MemberRow {
  id: number
  card_no: string
  name: string
  phone: string
  gender: Gender
  birthday: string | null
  balance_cents: number
  total_recharge_cents: number
  total_consume_cents: number
  consume_count: number
  remark: string | null
  created_at: number
}

/** service 层对外的会员模型，金额单位为分。 */
export interface Member {
  id: number
  cardNo: string
  name: string
  phone: string
  gender: Gender
  birthday: string | null
  balanceCents: number
  totalRechargeCents: number
  totalConsumeCents: number
  consumeCount: number
  remark: string | null
  createdAt: number
}

const SELECT_MEMBER = `SELECT id, card_no, name, phone, gender, birthday, balance_cents,
  total_recharge_cents, total_consume_cents, consume_count, remark, created_at FROM members`

export const toMember = (r: MemberRow): Member => ({
  id: r.id,
  cardNo: r.card_no,
  name: r.name,
  phone: r.phone,
  gender: r.gender,
  birthday: r.birthday,
  balanceCents: r.balance_cents,
  totalRechargeCents: r.total_recharge_cents,
  totalConsumeCents: r.total_consume_cents,
  consumeCount: r.consume_count,
  remark: r.remark,
  createdAt: r.created_at,
})

/** 取活跃会员，不存在或已删除则抛错。收银与充值都靠它做前置校验。 */
export function getMemberById(db: Database, id: number): Member {
  const row = db
    .query<MemberRow, [number]>(`${SELECT_MEMBER} WHERE id = ? AND deleted_at IS NULL`)
    .get(id)
  if (!row) throw new BizError('MEMBER_NOT_FOUND', '会员不存在')
  return toMember(row)
}

export function getLowBalanceThreshold(db: Database): number {
  return (
    db
      .query<{ t: number }, []>(`SELECT low_balance_threshold_cents t FROM settings WHERE id = 1`)
      .get()?.t ?? 5000
  )
}

function assertValidInput(name: string, phone: string): { name: string; phone: string } {
  const n = name.trim()
  if (!n) throw new BizError('INVALID_INPUT', '姓名不能为空')
  const p = phone.trim()
  if (!/^\d{11}$/.test(p)) throw new BizError('INVALID_INPUT', '手机号应为 11 位数字')
  return { name: n, phone: p }
}

/** 手机号查重，只看未删除的会员。excludeId 用于更新时排除自己。 */
function assertPhoneAvailable(db: Database, phone: string, excludeId?: number): void {
  const row = db
    .query<{ id: number }, [string]>(
      `SELECT id FROM members WHERE phone = ? AND deleted_at IS NULL`
    )
    .get(phone)
  if (row && row.id !== excludeId) throw new BizError('PHONE_DUPLICATED', '该手机号已被使用')
}

export interface SaveMemberInput {
  name: string
  phone: string
  gender?: Gender
  birthday?: string | null
  remark?: string | null
}

export function createMember(db: Database, input: SaveMemberInput, _operatorId: number): Member {
  const { name, phone } = assertValidInput(input.name, input.phone)
  assertPhoneAvailable(db, phone)

  // 卡号序号 = 当日已建会员数 + 1，UNIQUE 约束兜底
  const { startTs, endTs } = todayRange()
  const { c } = db
    .query<{ c: number }, [number, number]>(
      `SELECT COUNT(*) c FROM members WHERE created_at >= ? AND created_at < ?`
    )
    .get(startTs, endTs)!
  const cardNo = genCardNo(c + 1)

  const id = Number(
    db.run(
      `INSERT INTO members (card_no, name, phone, gender, birthday, remark)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [cardNo, name, phone, input.gender ?? '未知', input.birthday ?? null, input.remark ?? null]
    ).lastInsertRowid
  )
  return getMemberById(db, id)
}

export function updateMember(db: Database, id: number, input: SaveMemberInput): Member {
  getMemberById(db, id)
  const { name, phone } = assertValidInput(input.name, input.phone)
  assertPhoneAvailable(db, phone, id)

  db.run(
    `UPDATE members SET name = ?, phone = ?, gender = ?, birthday = ?, remark = ?,
       updated_at = ? WHERE id = ?`,
    [name, phone, input.gender ?? '未知', input.birthday ?? null, input.remark ?? null, nowTs(), id]
  )
  return getMemberById(db, id)
}

/** 软删除。返回删除时的余额，供前端提示「该会员仍有余额」。 */
export function deleteMember(db: Database, id: number): { hadBalanceCents: number } {
  const m = getMemberById(db, id)
  db.run(`UPDATE members SET deleted_at = ?, updated_at = ? WHERE id = ?`, [nowTs(), nowTs(), id])
  return { hadBalanceCents: m.balanceCents }
}

export interface ListMembersQuery {
  q?: string
  page?: number
  pageSize?: number
  lowBalance?: boolean
}

export function listMembers(
  db: Database,
  query: ListMembersQuery
): { items: Member[]; total: number; page: number; pageSize: number } {
  const page = Math.max(1, query.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 20))

  const where: string[] = ['deleted_at IS NULL']
  const params: (string | number)[] = []

  if (query.q?.trim()) {
    where.push('(name LIKE ? OR phone LIKE ? OR card_no LIKE ?)')
    const like = `%${query.q.trim()}%`
    params.push(like, like, like)
  }
  if (query.lowBalance) {
    where.push('balance_cents < ?')
    params.push(getLowBalanceThreshold(db))
  }

  const whereSql = `WHERE ${where.join(' AND ')}`
  const { total } = db
    .query<{ total: number }, any[]>(`SELECT COUNT(*) total FROM members ${whereSql}`)
    .get(...params)!

  const items = db
    .query<MemberRow, any[]>(
      `${SELECT_MEMBER} ${whereSql} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, (page - 1) * pageSize)
    .map(toMember)

  return { items, total, page, pageSize }
}

export interface BalanceLog {
  id: number
  type: 'recharge' | 'consume' | 'recharge_cancel' | 'order_cancel'
  changeCents: number
  beforeCents: number
  afterCents: number
  relatedType: 'recharge' | 'order' | null
  relatedId: number | null
  remark: string | null
  operatorName: string
  createdAt: number
}

export function listBalanceLogs(
  db: Database,
  memberId: number,
  opts: { page?: number; pageSize?: number } = {}
): { items: BalanceLog[]; total: number; page: number; pageSize: number } {
  const page = Math.max(1, opts.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, opts.pageSize ?? 20))

  const { total } = db
    .query<{ total: number }, [number]>(`SELECT COUNT(*) total FROM balance_logs WHERE member_id = ?`)
    .get(memberId)!

  const items = db
    .query<any, [number, number, number]>(
      `SELECT bl.id, bl.type, bl.change_cents, bl.before_cents, bl.after_cents,
              bl.related_type, bl.related_id, bl.remark, bl.created_at,
              a.display_name AS operator_name
         FROM balance_logs bl
         JOIN admins a ON a.id = bl.operator_id
        WHERE bl.member_id = ?
        ORDER BY bl.created_at DESC, bl.id DESC
        LIMIT ? OFFSET ?`
    )
    .all(memberId, pageSize, (page - 1) * pageSize)
    .map(r => ({
      id: r.id,
      type: r.type,
      changeCents: r.change_cents,
      beforeCents: r.before_cents,
      afterCents: r.after_cents,
      relatedType: r.related_type,
      relatedId: r.related_id,
      remark: r.remark,
      operatorName: r.operator_name,
      createdAt: r.created_at,
    }))

  return { items, total, page, pageSize }
}
