// src/services/order.service.ts
import type { Database } from 'bun:sqlite'
import { BizError } from '@/lib/errors'
import { genOrderNo } from '@/lib/no-gen'
import { nowTs } from '@/lib/date'
import { assertCancellable } from '@/lib/cancel-guard'
import { formatYuan } from '@/lib/money'
import { getMemberById } from '@/services/member.service'
import { getEnabledService } from '@/services/service.service'
import { buildDateWhere } from '@/services/recharge.service'
import { ORDER_PAY_METHODS, type OrderPayMethod, type RecordStatus } from '@/shared/types'

export interface CreateOrderInput {
  /** 省略即散客 */
  memberId?: number
  items: Array<{ serviceId: number; quantity: number }>
  payMethod: OrderPayMethod
  /** 实收（分），省略则等于原价合计 */
  payAmountCents?: number
  remark?: string
}

export interface CreateOrderResult {
  id: number
  orderNo: string
  totalCents: number
  payCents: number
  balanceAfterCents: number | null
}

interface ResolvedItem {
  serviceId: number
  serviceName: string
  priceCents: number
  quantity: number
  subtotalCents: number
}

/** 从数据库取当前价快照出明细。前端传的价格与名称一律忽略。 */
function resolveItems(db: Database, input: CreateOrderInput): ResolvedItem[] {
  if (!input.items?.length) throw new BizError('EMPTY_ITEMS', '请至少选择一个项目')

  return input.items.map(it => {
    if (!Number.isInteger(it.quantity) || it.quantity <= 0) {
      throw new BizError('INVALID_INPUT', '数量必须大于 0')
    }
    const svc = getEnabledService(db, it.serviceId)
    if (!svc) throw new BizError('SERVICE_UNAVAILABLE', '所选项目已下架，请重新选择')
    return {
      serviceId: svc.id,
      serviceName: svc.name,
      priceCents: svc.priceCents,
      quantity: it.quantity,
      subtotalCents: svc.priceCents * it.quantity,
    }
  })
}

/** 当分钟内已有订单数 + 1，作为单号序号。UNIQUE 约束兜底。 */
function nextOrderSeq(db: Database): number {
  const from = nowTs() - 60
  const { c } = db
    .query<{ c: number }, [number]>(`SELECT COUNT(*) c FROM orders WHERE created_at >= ?`)
    .get(from)!
  return c + 1
}

/**
 * 收银下单。三种场景共用：
 * - 划卡（memberId + payMethod='余额'）：原子扣余额、累加消费统计、写 balance_logs
 * - 会员付现（memberId + 其他 payMethod）：只累加消费统计，不动余额、无流水
 * - 散客（无 memberId）：只写订单
 */
export function createOrder(
  db: Database,
  input: CreateOrderInput,
  operatorId: number
): CreateOrderResult {
  if (!ORDER_PAY_METHODS.includes(input.payMethod)) {
    throw new BizError('INVALID_PAY_METHOD', '支付方式不合法')
  }
  const useBalance = input.payMethod === '余额'
  if (useBalance && input.memberId === undefined) {
    throw new BizError('INVALID_PAY_METHOD', '散客消费不能使用余额支付')
  }

  // 前置校验，快速失败；事务内的 UPDATE 守卫才是最终判定
  const member = input.memberId !== undefined ? getMemberById(db, input.memberId) : null
  const items = resolveItems(db, input)
  const totalCents = items.reduce((s, i) => s + i.subtotalCents, 0)

  const payCents = input.payAmountCents ?? totalCents
  if (!Number.isInteger(payCents) || payCents < 0) {
    throw new BizError('INVALID_PAY_AMOUNT', '实收金额不合法')
  }
  if (payCents > totalCents) {
    throw new BizError('INVALID_PAY_AMOUNT', '实收金额不能高于原价')
  }

  // 事务外先判一次，给出带具体数字的友好提示；事务内的条件 UPDATE 才是真正的防线
  if (useBalance && member!.balanceCents < payCents) {
    throw new BizError(
      'BALANCE_NOT_ENOUGH',
      `余额不足，当前余额 ¥${formatYuan(member!.balanceCents)}，本次需 ¥${formatYuan(payCents)}`
    )
  }

  const orderNo = genOrderNo(nextOrderSeq(db))
  const ts = nowTs()

  return db.transaction(() => {
    let balanceAfterCents: number | null = null
    let memberName: string | null = null

    if (useBalance) {
      // 余额读写必须在同一事务内：判断与扣减合并成一条语句，并发下不可能扣成负数；
      // RETURNING 拿到的余额是唯一真源，before 由它反推，避免事务外的过期读。
      const updated = db
        .query<{ balance_cents: number; name: string }, [number, number, number, number, number]>(
          `UPDATE members
              SET balance_cents = balance_cents - ?,
                  total_consume_cents = total_consume_cents + ?,
                  consume_count = consume_count + 1,
                  updated_at = ?
            WHERE id = ? AND deleted_at IS NULL AND balance_cents >= ?
            RETURNING balance_cents, name`
        )
        .get(payCents, payCents, ts, input.memberId!, payCents)

      if (!updated) {
        // 零行有两种成因，得分辨清楚：会员没了，还是余额不够
        const cur = db
          .query<{ b: number }, [number]>(
            `SELECT balance_cents b FROM members WHERE id = ? AND deleted_at IS NULL`
          )
          .get(input.memberId!)
        if (!cur) throw new BizError('MEMBER_NOT_FOUND', '会员不存在')
        throw new BizError(
          'BALANCE_NOT_ENOUGH',
          `余额不足，当前余额 ¥${formatYuan(cur.b)}，本次需 ¥${formatYuan(payCents)}`
        )
      }

      balanceAfterCents = updated.balance_cents
      memberName = updated.name
    } else if (input.memberId !== undefined) {
      // 会员付现：只累加消费统计，余额与流水都不动
      const updated = db
        .query<{ name: string }, [number, number, number]>(
          `UPDATE members
              SET total_consume_cents = total_consume_cents + ?,
                  consume_count = consume_count + 1,
                  updated_at = ?
            WHERE id = ? AND deleted_at IS NULL
            RETURNING name`
        )
        .get(payCents, ts, input.memberId)

      if (!updated) throw new BizError('MEMBER_NOT_FOUND', '会员不存在')
      memberName = updated.name
    }

    const orderId = Number(
      db.run(
        `INSERT INTO orders (order_no, member_id, member_name, total_cents, pay_cents, pay_method,
           balance_after_cents, remark, operator_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          orderNo, input.memberId ?? null, memberName, totalCents, payCents,
          input.payMethod, balanceAfterCents, input.remark ?? null, operatorId, ts,
        ]
      ).lastInsertRowid
    )

    const insertItem = db.prepare(
      `INSERT INTO order_items (order_id, service_id, service_name, price_cents, quantity, subtotal_cents)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    for (const i of items) {
      insertItem.run(orderId, i.serviceId, i.serviceName, i.priceCents, i.quantity, i.subtotalCents)
    }

    if (useBalance) {
      db.run(
        `INSERT INTO balance_logs (member_id, type, change_cents, before_cents, after_cents,
           related_type, related_id, remark, operator_id, created_at)
         VALUES (?, 'consume', ?, ?, ?, 'order', ?, ?, ?, ?)`,
        [
          input.memberId!, -payCents, balanceAfterCents! + payCents, balanceAfterCents!,
          orderId, input.remark ?? null, operatorId, ts,
        ]
      )
    }

    return { id: orderId, orderNo, totalCents, payCents, balanceAfterCents }
  }).immediate()
}

export interface OrderItemRecord {
  serviceId: number | null
  serviceName: string
  priceCents: number
  quantity: number
  subtotalCents: number
}

export interface OrderRecord {
  id: number
  orderNo: string
  memberId: number | null
  memberName: string | null
  totalCents: number
  payCents: number
  discountCents: number
  payMethod: OrderPayMethod
  balanceAfterCents: number | null
  status: RecordStatus
  cancelledAt: number | null
  remark: string | null
  operatorName: string
  createdAt: number
  items: OrderItemRecord[]
}

export interface ListOrdersQuery {
  memberId?: number
  payMethod?: OrderPayMethod
  status?: RecordStatus
  dateFrom?: string
  dateTo?: string
  page?: number
  pageSize?: number
}

/** 一条 IN 查询批量取明细，避免逐单查询的 N+1。 */
function loadItems(db: Database, orderIds: number[]): Map<number, OrderItemRecord[]> {
  const map = new Map<number, OrderItemRecord[]>()
  if (!orderIds.length) return map
  const placeholders = orderIds.map(() => '?').join(',')
  const rows = db
    .query<any, number[]>(
      `SELECT order_id, service_id, service_name, price_cents, quantity, subtotal_cents
         FROM order_items WHERE order_id IN (${placeholders}) ORDER BY id ASC`
    )
    .all(...orderIds)
  for (const r of rows) {
    const list = map.get(r.order_id) ?? []
    list.push({
      serviceId: r.service_id,
      serviceName: r.service_name,
      priceCents: r.price_cents,
      quantity: r.quantity,
      subtotalCents: r.subtotal_cents,
    })
    map.set(r.order_id, list)
  }
  return map
}

const mapOrder = (r: any, items: OrderItemRecord[]): OrderRecord => ({
  id: r.id,
  orderNo: r.order_no,
  memberId: r.member_id,
  memberName: r.member_name,
  totalCents: r.total_cents,
  payCents: r.pay_cents,
  discountCents: r.total_cents - r.pay_cents,
  payMethod: r.pay_method,
  balanceAfterCents: r.balance_after_cents,
  status: r.status,
  cancelledAt: r.cancelled_at,
  remark: r.remark,
  operatorName: r.operator_name,
  createdAt: r.created_at,
  items,
})

export function listOrders(
  db: Database,
  query: ListOrdersQuery
): { items: OrderRecord[]; total: number; page: number; pageSize: number } {
  const page = Math.max(1, query.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 20))

  const where: string[] = ['1 = 1']
  const params: (string | number)[] = []

  if (query.memberId !== undefined) {
    where.push('o.member_id = ?')
    params.push(query.memberId)
  }
  if (query.payMethod) {
    where.push('o.pay_method = ?')
    params.push(query.payMethod)
  }
  if (query.status) {
    where.push('o.status = ?')
    params.push(query.status)
  }
  const dateCond = buildDateWhere(query.dateFrom, query.dateTo)
  const whereSql = `WHERE ${where.join(' AND ')}${dateCond.sql.replace(/created_at/g, 'o.created_at')}`
  params.push(...dateCond.params)

  const { total } = db
    .query<{ total: number }, any[]>(`SELECT COUNT(*) total FROM orders o ${whereSql}`)
    .get(...params)!

  const rows = db
    .query<any, any[]>(
      `SELECT o.*, a.display_name AS operator_name
         FROM orders o JOIN admins a ON a.id = o.operator_id
         ${whereSql}
        ORDER BY o.created_at DESC, o.id DESC
        LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, (page - 1) * pageSize)

  const itemMap = loadItems(db, rows.map(r => r.id))
  return {
    items: rows.map(r => mapOrder(r, itemMap.get(r.id) ?? [])),
    total,
    page,
    pageSize,
  }
}

/**
 * 撤销当日订单。三种单子回滚方式不同：
 * - 划卡单：退回实收到余额 + 回滚消费统计 + 写 order_cancel 流水
 * - 会员付现单：仅回滚消费统计，余额没动过因而不能写流水（否则污染流水链）
 * - 散客单：仅标记 cancelled
 * 抹零单退回的是实收 pay_cents，不是原价。
 * 会员已被软删除时仍照常回补余额，账目优先于会员状态，故 UPDATE 不过滤 deleted_at。
 */
export function cancelOrder(db: Database, orderId: number, operatorId: number): void {
  const row = db
    .query<
      {
        id: number
        member_id: number | null
        pay_cents: number
        pay_method: string
        status: string
        created_at: number
      },
      [number]
    >(`SELECT id, member_id, pay_cents, pay_method, status, created_at FROM orders WHERE id = ?`)
    .get(orderId)
  if (!row) throw new BizError('ORDER_NOT_FOUND', '订单不存在')
  assertCancellable(row)

  const ts = nowTs()
  const usedBalance = row.pay_method === '余额'
  const memberId = row.member_id

  db.transaction(() => {
    // 状态流转必须是事务内的第一步：带 status 守卫的 UPDATE 才是撤销权的唯一真源。
    // 并发下只有一路能改到行，落败的一路在动余额之前就抛错回滚。
    // 明细保留供追溯，原单只标状态。
    const marked = db.run(
      `UPDATE orders SET status = 'cancelled', cancelled_at = ?, cancelled_by = ?
        WHERE id = ? AND status = 'completed'`,
      [ts, operatorId, orderId]
    )
    if (marked.changes !== 1) throw new BizError('ALREADY_CANCELLED', '该记录已撤销')

    if (memberId !== null) {
      if (usedBalance) {
        // 余额读写必须在同一事务内：UPDATE 是余额的唯一真源，before 由返回的 after 反推
        const updated = db
          .query<{ balance_cents: number }, [number, number, number, number]>(
            `UPDATE members
                SET balance_cents = balance_cents + ?,
                    total_consume_cents = total_consume_cents - ?,
                    consume_count = consume_count - 1,
                    updated_at = ?
              WHERE id = ?
              RETURNING balance_cents`
          )
          .get(row.pay_cents, row.pay_cents, ts, memberId)

        if (!updated) throw new BizError('MEMBER_NOT_FOUND', '会员不存在')

        const afterCents = updated.balance_cents
        const beforeCents = afterCents - row.pay_cents

        db.run(
          `INSERT INTO balance_logs (member_id, type, change_cents, before_cents, after_cents,
             related_type, related_id, remark, operator_id, created_at)
           VALUES (?, 'order_cancel', ?, ?, ?, 'order', ?, ?, ?, ?)`,
          [
            memberId, row.pay_cents, beforeCents, afterCents,
            orderId, '撤销消费', operatorId, ts,
          ]
        )
      } else {
        // 会员付现：只回滚消费统计，余额未动因而无流水
        const updated = db
          .query<{ id: number }, [number, number, number]>(
            `UPDATE members
                SET total_consume_cents = total_consume_cents - ?,
                    consume_count = consume_count - 1,
                    updated_at = ?
              WHERE id = ?
              RETURNING id`
          )
          .get(row.pay_cents, ts, memberId)

        if (!updated) throw new BizError('MEMBER_NOT_FOUND', '会员不存在')
      }
    }
  }).immediate()
}

export function getOrderDetail(db: Database, id: number): OrderRecord {
  const row = db
    .query<any, [number]>(
      `SELECT o.*, a.display_name AS operator_name
         FROM orders o JOIN admins a ON a.id = o.operator_id WHERE o.id = ?`
    )
    .get(id)
  if (!row) throw new BizError('ORDER_NOT_FOUND', '订单不存在')
  return mapOrder(row, loadItems(db, [id]).get(id) ?? [])
}
