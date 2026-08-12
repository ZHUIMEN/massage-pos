// tests/services/settings.service.test.ts
import { describe, expect, test } from 'bun:test'
import { makeFixture } from '../helpers/fixture'
import { getSettings, updateSettings } from '@/services/settings.service'

describe('getSettings', () => {
  test('返回默认设置', async () => {
    const { db } = await makeFixture()
    const s = getSettings(db)
    expect(s.storeName).toBe('按摩养生馆')
    expect(s.lowBalanceThresholdCents).toBe(5000)
    db.close()
  })

  test('settings 行缺失时回落默认值而非崩溃', async () => {
    const { db } = await makeFixture()
    db.run(`DELETE FROM settings`)
    const s = getSettings(db)
    expect(s.storeName).toBe('按摩养生馆')
    expect(s.lowBalanceThresholdCents).toBe(5000)
    db.close()
  })
})

describe('updateSettings', () => {
  test('更新门店信息', async () => {
    const { db } = await makeFixture()
    updateSettings(db, {
      storeName: '康泰按摩',
      storePhone: '010-88886666',
      storeAddress: '朝阳区某街 1 号',
      businessHours: '09:00-24:00',
      lowBalanceThresholdCents: 10000,
    })
    const s = getSettings(db)
    expect(s.storeName).toBe('康泰按摩')
    expect(s.storePhone).toBe('010-88886666')
    expect(s.lowBalanceThresholdCents).toBe(10000)
    db.close()
  })

  test('settings 行缺失时自动补建', async () => {
    const { db } = await makeFixture()
    db.run(`DELETE FROM settings`)
    updateSettings(db, { storeName: '新店', lowBalanceThresholdCents: 3000 })
    expect(getSettings(db).storeName).toBe('新店')
    db.close()
  })

  test('店名为空被拒', async () => {
    const { db } = await makeFixture()
    expect(() => updateSettings(db, { storeName: '  ', lowBalanceThresholdCents: 5000 })).toThrow(
      '门店名称不能为空'
    )
    db.close()
  })

  test('预警阈值为负被拒', async () => {
    const { db } = await makeFixture()
    expect(() => updateSettings(db, { storeName: 'A', lowBalanceThresholdCents: -1 })).toThrow(
      '余额预警阈值不能为负'
    )
    db.close()
  })

  test('阈值影响会员低余额判定', async () => {
    const { db } = await makeFixture()
    const { makeMember } = await import('../helpers/fixture')
    const { listMembers } = await import('@/services/member.service')
    makeMember(db, { phone: '13900000001', balanceCents: 8000 })

    expect(listMembers(db, { lowBalance: true }).total).toBe(0)
    updateSettings(db, { storeName: 'A', lowBalanceThresholdCents: 10000 })
    expect(listMembers(db, { lowBalance: true }).total).toBe(1)
    db.close()
  })
})
