// tests/lib/date.test.ts
import { describe, expect, test } from 'bun:test'
import { startOfLocalDay, endOfLocalDay, isSameLocalDay, todayRange } from '@/lib/date'

describe('startOfLocalDay', () => {
  test('返回当地 00:00:00 的秒级时间戳', () => {
    const ts = Math.floor(new Date(2026, 7, 11, 15, 30, 45).getTime() / 1000)
    const start = startOfLocalDay(ts)
    const d = new Date(start * 1000)
    expect(d.getFullYear()).toBe(2026)
    expect(d.getMonth()).toBe(7)
    expect(d.getDate()).toBe(11)
    expect(d.getHours()).toBe(0)
    expect(d.getMinutes()).toBe(0)
    expect(d.getSeconds()).toBe(0)
  })

  test('同一天不同时刻得到同一起点', () => {
    const morning = Math.floor(new Date(2026, 7, 11, 0, 0, 1).getTime() / 1000)
    const night = Math.floor(new Date(2026, 7, 11, 23, 59, 59).getTime() / 1000)
    expect(startOfLocalDay(morning)).toBe(startOfLocalDay(night))
  })
})

describe('endOfLocalDay', () => {
  test('等于次日 00:00（右开区间）', () => {
    const ts = Math.floor(new Date(2026, 7, 11, 12, 0, 0).getTime() / 1000)
    expect(endOfLocalDay(ts) - startOfLocalDay(ts)).toBe(86400)
    const d = new Date(endOfLocalDay(ts) * 1000)
    expect(d.getDate()).toBe(12)
    expect(d.getHours()).toBe(0)
  })
})

describe('isSameLocalDay', () => {
  test('同一自然日', () => {
    const a = Math.floor(new Date(2026, 7, 11, 0, 0, 1).getTime() / 1000)
    const b = Math.floor(new Date(2026, 7, 11, 23, 59, 59).getTime() / 1000)
    expect(isSameLocalDay(a, b)).toBe(true)
  })

  test('相差仅 2 秒但跨午夜 → 不同日', () => {
    const before = Math.floor(new Date(2026, 7, 11, 23, 59, 59).getTime() / 1000)
    const after = Math.floor(new Date(2026, 7, 12, 0, 0, 1).getTime() / 1000)
    expect(isSameLocalDay(before, after)).toBe(false)
  })

  test('相差 20 小时但同一日 → 同日', () => {
    const a = Math.floor(new Date(2026, 7, 11, 1, 0, 0).getTime() / 1000)
    const b = Math.floor(new Date(2026, 7, 11, 21, 0, 0).getTime() / 1000)
    expect(isSameLocalDay(a, b)).toBe(true)
  })

  test('跨月与跨年边界', () => {
    const aug31 = Math.floor(new Date(2026, 7, 31, 23, 0, 0).getTime() / 1000)
    const sep1 = Math.floor(new Date(2026, 8, 1, 1, 0, 0).getTime() / 1000)
    expect(isSameLocalDay(aug31, sep1)).toBe(false)

    const dec31 = Math.floor(new Date(2026, 11, 31, 23, 0, 0).getTime() / 1000)
    const jan1 = Math.floor(new Date(2027, 0, 1, 1, 0, 0).getTime() / 1000)
    expect(isSameLocalDay(dec31, jan1)).toBe(false)
  })
})

describe('todayRange', () => {
  test('返回今日左闭右开区间', () => {
    const { startTs, endTs } = todayRange()
    const now = Math.floor(Date.now() / 1000)
    expect(startTs).toBeLessThanOrEqual(now)
    expect(endTs).toBeGreaterThan(now)
    expect(endTs - startTs).toBe(86400)
  })
})

describe('dayRange from date string', () => {
  test('按 YYYY-MM-DD 解析为本地日区间', () => {
    const { startTs, endTs } = todayRange('2026-08-11')
    const s = new Date(startTs * 1000)
    expect(s.getFullYear()).toBe(2026)
    expect(s.getMonth()).toBe(7)
    expect(s.getDate()).toBe(11)
    expect(s.getHours()).toBe(0)
    expect(endTs - startTs).toBe(86400)
  })
})
