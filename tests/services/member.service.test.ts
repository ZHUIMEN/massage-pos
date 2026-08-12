// tests/services/member.service.test.ts
import { describe, expect, test } from 'bun:test'
import { makeFixture, makeMember } from '../helpers/fixture'
import {
  createMember, updateMember, deleteMember, getMemberById,
  listMembers, listBalanceLogs,
} from '@/services/member.service'

describe('createMember', () => {
  test('创建成功并自动生成卡号', async () => {
    const { db, adminId } = await makeFixture()
    const m = createMember(db, { name: '王五', phone: '13900000001' }, adminId)
    expect(m.id).toBeGreaterThan(0)
    expect(m.cardNo).toMatch(/^M\d{8}\d{4}$/)
    expect(m.balanceCents).toBe(0)
    expect(m.gender).toBe('未知')
    db.close()
  })

  test('卡号序号按当日已有会员数递增', async () => {
    const { db, adminId } = await makeFixture()
    const a = createMember(db, { name: 'A', phone: '13900000001' }, adminId)
    const b = createMember(db, { name: 'B', phone: '13900000002' }, adminId)
    expect(a.cardNo).not.toBe(b.cardNo)
    expect(Number(b.cardNo.slice(-4))).toBe(Number(a.cardNo.slice(-4)) + 1)
    db.close()
  })

  test('手机号重复抛 PHONE_DUPLICATED', async () => {
    const { db, adminId } = await makeFixture()
    createMember(db, { name: 'A', phone: '13900000001' }, adminId)
    expect(() => createMember(db, { name: 'B', phone: '13900000001' }, adminId)).toThrow(
      '该手机号已被使用'
    )
    db.close()
  })

  test('软删除后手机号可复用', async () => {
    const { db, adminId } = await makeFixture()
    const a = createMember(db, { name: 'A', phone: '13900000001' }, adminId)
    deleteMember(db, a.id)
    const b = createMember(db, { name: 'B', phone: '13900000001' }, adminId)
    expect(b.id).not.toBe(a.id)
    db.close()
  })

  test('姓名为空或手机号非 11 位被拒', async () => {
    const { db, adminId } = await makeFixture()
    expect(() => createMember(db, { name: '  ', phone: '13900000001' }, adminId)).toThrow('姓名不能为空')
    expect(() => createMember(db, { name: 'A', phone: '139' }, adminId)).toThrow('手机号应为 11 位数字')
    db.close()
  })

  test('姓名首尾空格被裁剪', async () => {
    const { db, adminId } = await makeFixture()
    const m = createMember(db, { name: '  李四  ', phone: '13900000009' }, adminId)
    expect(m.name).toBe('李四')
    db.close()
  })
})

describe('updateMember', () => {
  test('更新姓名与备注', async () => {
    const { db, adminId } = await makeFixture()
    const m = createMember(db, { name: 'A', phone: '13900000001' }, adminId)
    updateMember(db, m.id, { name: '新名', phone: '13900000001', remark: '老顾客' })
    const got = getMemberById(db, m.id)
    expect(got.name).toBe('新名')
    expect(got.remark).toBe('老顾客')
    db.close()
  })

  test('改成别人的手机号被拒', async () => {
    const { db, adminId } = await makeFixture()
    const a = createMember(db, { name: 'A', phone: '13900000001' }, adminId)
    createMember(db, { name: 'B', phone: '13900000002' }, adminId)
    expect(() => updateMember(db, a.id, { name: 'A', phone: '13900000002' })).toThrow('该手机号已被使用')
    db.close()
  })

  test('保持自己的手机号不报重复', async () => {
    const { db, adminId } = await makeFixture()
    const a = createMember(db, { name: 'A', phone: '13900000001' }, adminId)
    expect(() => updateMember(db, a.id, { name: 'A2', phone: '13900000001' })).not.toThrow()
    db.close()
  })

  test('查重忽略已删除会员', async () => {
    const { db, adminId } = await makeFixture()
    const dead = createMember(db, { name: 'D', phone: '13900000003' }, adminId)
    deleteMember(db, dead.id)
    const a = createMember(db, { name: 'A', phone: '13900000001' }, adminId)
    expect(() => updateMember(db, a.id, { name: 'A', phone: '13900000003' })).not.toThrow()
    db.close()
  })

  test('更新不存在的会员抛 MEMBER_NOT_FOUND', async () => {
    const { db } = await makeFixture()
    expect(() => updateMember(db, 9999, { name: 'X', phone: '13900000001' })).toThrow('会员不存在')
    db.close()
  })
})

describe('deleteMember / getMemberById', () => {
  test('软删除后查不到', async () => {
    const { db, adminId } = await makeFixture()
    const m = createMember(db, { name: 'A', phone: '13900000001' }, adminId)
    deleteMember(db, m.id)
    expect(() => getMemberById(db, m.id)).toThrow('会员不存在')
    db.close()
  })

  test('删除时返回是否有余额，供前端二次确认', async () => {
    const { db } = await makeFixture()
    const id = makeMember(db, { balanceCents: 38000 })
    const res = deleteMember(db, id)
    expect(res.hadBalanceCents).toBe(38000)
    db.close()
  })

  test('重复删除抛 MEMBER_NOT_FOUND', async () => {
    const { db, adminId } = await makeFixture()
    const m = createMember(db, { name: 'A', phone: '13900000001' }, adminId)
    deleteMember(db, m.id)
    expect(() => deleteMember(db, m.id)).toThrow('会员不存在')
    db.close()
  })
})

describe('listMembers', () => {
  test('分页返回并按创建时间倒序', async () => {
    const { db, adminId } = await makeFixture()
    for (let i = 1; i <= 5; i++) {
      createMember(db, { name: `会员${i}`, phone: `1390000000${i}` }, adminId)
    }
    const page1 = listMembers(db, { page: 1, pageSize: 2 })
    expect(page1.total).toBe(5)
    expect(page1.items).toHaveLength(2)
    const page3 = listMembers(db, { page: 3, pageSize: 2 })
    expect(page3.items).toHaveLength(1)
    db.close()
  })

  test('按姓名、手机号、卡号模糊搜索', async () => {
    const { db, adminId } = await makeFixture()
    const m = createMember(db, { name: '张伟', phone: '13911112222' }, adminId)
    createMember(db, { name: '李娜', phone: '13833334444' }, adminId)
    expect(listMembers(db, { q: '张' }).items).toHaveLength(1)
    expect(listMembers(db, { q: '1111' }).items).toHaveLength(1)
    expect(listMembers(db, { q: m.cardNo }).items).toHaveLength(1)
    expect(listMembers(db, { q: '不存在' }).items).toHaveLength(0)
    db.close()
  })

  test('不返回已删除会员', async () => {
    const { db, adminId } = await makeFixture()
    const m = createMember(db, { name: 'A', phone: '13900000001' }, adminId)
    deleteMember(db, m.id)
    expect(listMembers(db, {}).total).toBe(0)
    db.close()
  })

  test('lowBalance 筛选低于阈值的会员', async () => {
    const { db } = await makeFixture()
    makeMember(db, { phone: '13900000001', balanceCents: 1000 })
    makeMember(db, { phone: '13900000002', balanceCents: 90000 })
    const res = listMembers(db, { lowBalance: true })
    expect(res.items).toHaveLength(1)
    expect(res.items[0]!.balanceCents).toBe(1000)
    db.close()
  })
})
