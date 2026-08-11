// src/services/admin.service.ts
import type { Database } from 'bun:sqlite'
import { BizError } from '@/lib/errors'
import { verifyPassword } from '@/lib/auth'
import { hashPassword } from '@/db/seed'
import type { CurrentUser, Role } from '@/shared/types'

interface AdminRow {
  id: number
  username: string
  password_hash: string
  display_name: string
  role: Role
  must_change_password: number
  status: number
}

const SELECT_ADMIN = `SELECT id, username, password_hash, display_name, role,
  must_change_password, status FROM admins`

const toCurrentUser = (r: AdminRow): CurrentUser => ({
  id: r.id,
  username: r.username,
  displayName: r.display_name,
  role: r.role,
  mustChangePassword: r.must_change_password === 1,
})

/** 校验账号密码。失败时统一报「账号或密码错误」，不区分账号是否存在。 */
export async function login(db: Database, username: string, password: string): Promise<CurrentUser> {
  const row = db.query<AdminRow, [string]>(`${SELECT_ADMIN} WHERE username = ?`).get(username)
  if (!row) throw new BizError('BAD_CREDENTIALS', '账号或密码错误')
  if (!(await verifyPassword(password, row.password_hash))) {
    throw new BizError('BAD_CREDENTIALS', '账号或密码错误')
  }
  if (row.status !== 1) throw new BizError('FORBIDDEN', '账号已停用，请联系店长')
  return toCurrentUser(row)
}

export function getAdminById(db: Database, id: number): CurrentUser {
  const row = db.query<AdminRow, [number]>(`${SELECT_ADMIN} WHERE id = ?`).get(id)
  if (!row) throw new BizError('UNAUTHORIZED', '登录状态已失效，请重新登录')
  return toCurrentUser(row)
}

export async function changePassword(
  db: Database,
  adminId: number,
  oldPassword: string,
  newPassword: string
): Promise<void> {
  const row = db.query<AdminRow, [number]>(`${SELECT_ADMIN} WHERE id = ?`).get(adminId)
  if (!row) throw new BizError('UNAUTHORIZED', '登录状态已失效，请重新登录')
  if (!(await verifyPassword(oldPassword, row.password_hash))) {
    throw new BizError('BAD_CREDENTIALS', '原密码错误')
  }
  if (newPassword.length < 6) throw new BizError('WEAK_PASSWORD', '新密码至少 6 位')
  if (newPassword === oldPassword) throw new BizError('SAME_PASSWORD', '新密码不能与原密码相同')

  const hash = await hashPassword(newPassword)
  db.run(`UPDATE admins SET password_hash = ?, must_change_password = 0 WHERE id = ?`, [hash, adminId])
}
