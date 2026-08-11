// tests/services/admin.service.test.ts
import { describe, expect, test } from 'bun:test'
import { makeFixture } from '../helpers/fixture'
import { login, changePassword, getAdminById } from '@/services/admin.service'
import { BizError } from '@/lib/errors'

describe('login', () => {
  test('正确凭据返回用户信息', async () => {
    const { db } = await makeFixture()
    const user = await login(db, 'boss', 'pw123456')
    expect(user.username).toBe('boss')
    expect(user.role).toBe('admin')
    expect(user.displayName).toBe('店长')
    db.close()
  })

  test('密码错误抛 BAD_CREDENTIALS', async () => {
    const { db } = await makeFixture()
    await expect(login(db, 'boss', 'wrong')).rejects.toThrow(BizError)
    await expect(login(db, 'boss', 'wrong')).rejects.toMatchObject({ code: 'BAD_CREDENTIALS' })
    db.close()
  })

  test('用户不存在抛 BAD_CREDENTIALS（不泄露账号是否存在）', async () => {
    const { db } = await makeFixture()
    await expect(login(db, 'nobody', 'pw123456')).rejects.toMatchObject({
      code: 'BAD_CREDENTIALS',
      message: '账号或密码错误',
    })
    db.close()
  })

  test('账号被停用抛 FORBIDDEN', async () => {
    const { db, staffId } = await makeFixture()
    db.run(`UPDATE admins SET status = 0 WHERE id = ?`, [staffId])
    await expect(login(db, 'qt', 'pw123456')).rejects.toMatchObject({ code: 'FORBIDDEN' })
    db.close()
  })
})

describe('changePassword', () => {
  test('旧密码正确则更新成功，并清除强制改密标记', async () => {
    const { db, adminId } = await makeFixture()
    db.run(`UPDATE admins SET must_change_password = 1 WHERE id = ?`, [adminId])
    await changePassword(db, adminId, 'pw123456', 'newpw8888')
    const user = await login(db, 'boss', 'newpw8888')
    expect(user.mustChangePassword).toBe(false)
    db.close()
  })

  test('旧密码错误抛 BAD_CREDENTIALS，密码不变', async () => {
    const { db, adminId } = await makeFixture()
    await expect(changePassword(db, adminId, 'wrong', 'newpw8888')).rejects.toMatchObject({
      code: 'BAD_CREDENTIALS',
    })
    await expect(login(db, 'boss', 'pw123456')).resolves.toBeTruthy()
    db.close()
  })

  test('新密码少于 6 位被拒', async () => {
    const { db, adminId } = await makeFixture()
    await expect(changePassword(db, adminId, 'pw123456', '123')).rejects.toMatchObject({
      code: 'WEAK_PASSWORD',
    })
    db.close()
  })

  test('新密码与旧密码相同被拒', async () => {
    const { db, adminId } = await makeFixture()
    await expect(changePassword(db, adminId, 'pw123456', 'pw123456')).rejects.toMatchObject({
      code: 'SAME_PASSWORD',
    })
    db.close()
  })
})

describe('getAdminById', () => {
  test('存在则返回，不存在抛错', async () => {
    const { db, adminId } = await makeFixture()
    expect(getAdminById(db, adminId).username).toBe('boss')
    expect(() => getAdminById(db, 9999)).toThrow(BizError)
    db.close()
  })
})
