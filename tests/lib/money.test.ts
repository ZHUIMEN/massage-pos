// tests/lib/money.test.ts
import { describe, expect, test } from 'bun:test'
import { yuanToCents, centsToYuan, formatYuan } from '@/lib/money'

describe('yuanToCents', () => {
  test('整数元', () => {
    expect(yuanToCents(168)).toBe(16800)
    expect(yuanToCents(0)).toBe(0)
  })

  test('两位小数', () => {
    expect(yuanToCents(168.7)).toBe(16870)
    expect(yuanToCents(0.01)).toBe(1)
    expect(yuanToCents(99.99)).toBe(9999)
  })

  test('浮点误差易错值不产生偏差', () => {
    expect(yuanToCents(0.1 + 0.2)).toBe(30)
    expect(yuanToCents(168.7 - 68.7)).toBe(10000)
    expect(yuanToCents(1.005)).toBe(101)
    expect(yuanToCents(8.165)).toBe(817)
  })

  test('超过两位小数四舍五入', () => {
    expect(yuanToCents(1.234)).toBe(123)
    expect(yuanToCents(1.2349999)).toBe(123)
    expect(yuanToCents(1.235)).toBe(124)
    expect(yuanToCents(1.2350001)).toBe(124)
  })

  test('拒绝非法输入', () => {
    expect(() => yuanToCents(NaN)).toThrow('金额不合法')
    expect(() => yuanToCents(Infinity)).toThrow('金额不合法')
    expect(() => yuanToCents(-1)).toThrow('金额不能为负')
  })

  test('拒绝超出安全整数范围的金额', () => {
    expect(() => yuanToCents(90071992547409.92)).toThrow('金额不合法')
    expect(() => yuanToCents(1e20)).toThrow('金额不合法')
    expect(() => yuanToCents(Number.MAX_VALUE)).toThrow('金额不合法')
  })
})

describe('centsToYuan', () => {
  test('分转元', () => {
    expect(centsToYuan(16800)).toBe(168)
    expect(centsToYuan(1)).toBe(0.01)
    expect(centsToYuan(0)).toBe(0)
  })

  test('往返转换按分舍入', () => {
    // JS Math.round(1.005 * 100) is not decimal half-up.
    const cases = [[0.01, 0.01], [0.1, 0.1], [1.005, 1.01], [8.165, 8.17], [168.7, 168.7], [99.99, 99.99], [1000, 1000]] as const
    for (const [yuan, expected] of cases) {
      expect(centsToYuan(yuanToCents(yuan))).toBeCloseTo(expected, 10)
    }
  })
})

describe('formatYuan', () => {
  test('始终两位小数', () => {
    expect(formatYuan(16800)).toBe('168.00')
    expect(formatYuan(1)).toBe('0.01')
    expect(formatYuan(0)).toBe('0.00')
    expect(formatYuan(-6800)).toBe('-68.00')
  })
})
