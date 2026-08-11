// src/lib/cancel-guard.ts
import { BizError } from '@/lib/errors'
import { isSameLocalDay, nowTs } from '@/lib/date'

/**
 * 撤销前置校验：必须未撤销，且创建于本地自然日的今天。
 * 「当天」按自然日算而非 24 小时内——晚 11 点的单次日早上不可撤，符合按天对账习惯。
 */
export function assertCancellable(record: { status: string; created_at: number }): void {
  if (record.status === 'cancelled') throw new BizError('ALREADY_CANCELLED', '该记录已撤销')
  if (!isSameLocalDay(record.created_at, nowTs())) {
    throw new BizError('NOT_TODAY', '只能撤销当天的记录')
  }
}
