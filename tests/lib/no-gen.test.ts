// tests/lib/no-gen.test.ts
import { describe, expect, test } from 'bun:test'
import { genCardNo, genOrderNo, genRechargeNo } from '@/lib/no-gen'

describe('genCardNo', () => {
  test('M + YYYYMMDD + 4 位序号', () => {
    const no = genCardNo(1)
    expect(no).toMatch(/^M\d{8}\d{4}$/)
    expect(no.length).toBe(13)
  })

  test('序号补零递增', () => {
    expect(genCardNo(1).slice(-4)).toBe('0001')
    expect(genCardNo(42).slice(-4)).toBe('0042')
    expect(genCardNo(9999).slice(-4)).toBe('9999')
  })

  test('序号超过 9999 时不截断', () => {
    expect(genCardNo(10000).slice(9)).toBe('10000')
  })

  test('日期段为当天本地日期', () => {
    const d = new Date()
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    expect(genCardNo(1).slice(1, 9)).toBe(`${y}${m}${day}`)
  })
})

describe('genOrderNo', () => {
  test('O + YYYYMMDDHHmm + 3 位序号', () => {
    const no = genOrderNo(1)
    expect(no).toMatch(/^O\d{12}\d{3}$/)
    expect(no.startsWith('O')).toBe(true)
  })
})

describe('genRechargeNo', () => {
  test('R 前缀且与订单号格式一致', () => {
    const no = genRechargeNo(7)
    expect(no).toMatch(/^R\d{12}\d{3}$/)
    expect(no.slice(-3)).toBe('007')
  })
})

describe('唯一性', () => {
  test('同一时刻不同序号产出不同单号', () => {
    const set = new Set(Array.from({ length: 50 }, (_, i) => genOrderNo(i + 1)))
    expect(set.size).toBe(50)
  })
})
