// src/services/stats.service.ts
import type { Database } from 'bun:sqlite'
import { todayRange } from '@/lib/date'
import { buildDateWhere } from '@/services/recharge.service'

export interface TodayStats {
  /** 实收现金流 = 充值实付 + 非余额支付订单实收 */
  revenueCents: number
  /** 全部订单实收，含划卡 */
  serviceFlowCents: number
  orderCount: number
  newMemberCount: number
  rechargeAmountCents: number
  giftAmountCents: number
}

/**
 * 今日经营指标。营收只算真实进店的钱：
 * 划卡消费扣的是充值时已收过的款，计入会重复记账，因此单列为「服务流水」。
 */
export function todayStats(db: Database): TodayStats {
  const { startTs, endTs } = todayRange()

  const recharge = db
    .query<{ pay: number; gift: number }, [number, number]>(
      `SELECT COALESCE(SUM(pay_cents),0) pay, COALESCE(SUM(gift_cents),0) gift
         FROM recharges
        WHERE status = 'completed' AND created_at >= ? AND created_at < ?`
    )
    .get(startTs, endTs)!

  const orders = db
    .query<{ flow: number; cash: number; cnt: number }, [number, number]>(
      `SELECT COALESCE(SUM(pay_cents),0) flow,
              COALESCE(SUM(CASE WHEN pay_method != '余额' THEN pay_cents ELSE 0 END),0) cash,
              COUNT(*) cnt
         FROM orders
        WHERE status = 'completed' AND created_at >= ? AND created_at < ?`
    )
    .get(startTs, endTs)!

  const members = db
    .query<{ cnt: number }, [number, number]>(
      `SELECT COUNT(*) cnt FROM members
        WHERE deleted_at IS NULL AND created_at >= ? AND created_at < ?`
    )
    .get(startTs, endTs)!

  return {
    revenueCents: recharge.pay + orders.cash,
    serviceFlowCents: orders.flow,
    orderCount: orders.cnt,
    newMemberCount: members.cnt,
    rechargeAmountCents: recharge.pay,
    giftAmountCents: recharge.gift,
  }
}

export interface ServiceRank {
  serviceId: number | null
  serviceName: string
  count: number
  amountCents: number
}

/**
 * 项目消费排行。按 order_items 的名称快照分组，
 * 项目被删或改名后历史数据仍按当时名称归集。
 */
export function serviceRanking(
  db: Database,
  query: { dateFrom?: string; dateTo?: string; limit?: number }
): ServiceRank[] {
  const dateCond = buildDateWhere(query.dateFrom, query.dateTo)
  const limit = Math.min(100, Math.max(1, query.limit ?? 20))

  return db
    .query<{ service_id: number | null; service_name: string; cnt: number; amount: number }, any[]>(
      `SELECT oi.service_id, oi.service_name,
              SUM(oi.quantity) cnt, SUM(oi.subtotal_cents) amount
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
        WHERE o.status = 'completed'${dateCond.sql.replace(/created_at/g, 'o.created_at')}
        GROUP BY oi.service_name
        ORDER BY amount DESC, cnt DESC
        LIMIT ?`
    )
    .all(...dateCond.params, limit)
    .map(r => ({
      serviceId: r.service_id,
      serviceName: r.service_name,
      count: r.cnt,
      amountCents: r.amount,
    }))
}
