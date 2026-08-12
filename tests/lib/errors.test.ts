// tests/lib/errors.test.ts
import { describe, expect, test } from 'bun:test'
import { BizError, httpStatusForCode } from '@/lib/errors'

describe('BizError', () => {
  test('携带 code 与 message', () => {
    const e = new BizError('BALANCE_NOT_ENOUGH', '余额不足,请先充值')
    expect(e).toBeInstanceOf(Error)
    expect(e.code).toBe('BALANCE_NOT_ENOUGH')
    expect(e.message).toBe('余额不足,请先充值')
    expect(e.name).toBe('BizError')
  })
})

describe('httpStatusForCode', () => {
  test('业务错误 → 400', () => {
    expect(httpStatusForCode('BALANCE_NOT_ENOUGH')).toBe(400)
    expect(httpStatusForCode('SERVICE_UNAVAILABLE')).toBe(400)
    expect(httpStatusForCode('NOT_TODAY')).toBe(400)
    expect(httpStatusForCode('ALREADY_CANCELLED')).toBe(400)
    expect(httpStatusForCode('PHONE_DUPLICATED')).toBe(400)
  })

  test('鉴权与权限', () => {
    expect(httpStatusForCode('UNAUTHORIZED')).toBe(401)
    expect(httpStatusForCode('FORBIDDEN')).toBe(403)
  })

  test('不存在 → 404', () => {
    expect(httpStatusForCode('MEMBER_NOT_FOUND')).toBe(404)
    expect(httpStatusForCode('ORDER_NOT_FOUND')).toBe(404)
  })

  test('未知 code → 400', () => {
    expect(httpStatusForCode('SOMETHING_ELSE')).toBe(400)
  })
})
