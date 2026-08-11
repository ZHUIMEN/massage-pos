// src/lib/date.ts

/** 当前秒级时间戳。 */
export const nowTs = (): number => Math.floor(Date.now() / 1000)

/** 给定秒级时间戳所在本地自然日的 00:00:00 秒级时间戳。 */
export function startOfLocalDay(ts: number): number {
  const d = new Date(ts * 1000)
  d.setHours(0, 0, 0, 0)
  return Math.floor(d.getTime() / 1000)
}

/** 次日 00:00:00，作为右开区间上界。 */
export function endOfLocalDay(ts: number): number {
  const d = new Date(ts * 1000)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + 1)
  return Math.floor(d.getTime() / 1000)
}

/** 两个时间戳是否落在同一本地自然日。 */
export function isSameLocalDay(a: number, b: number): boolean {
  return startOfLocalDay(a) === startOfLocalDay(b)
}

/**
 * 某一天的左闭右开区间。
 * @param dateStr `YYYY-MM-DD`，省略则为今天
 */
export function todayRange(dateStr?: string): { startTs: number; endTs: number } {
  let base: number
  if (dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number)
    if (!y || !m || !d) throw new Error('日期格式应为 YYYY-MM-DD')
    base = Math.floor(new Date(y, m - 1, d, 12, 0, 0).getTime() / 1000)
  } else {
    base = nowTs()
  }
  return { startTs: startOfLocalDay(base), endTs: endOfLocalDay(base) }
}
