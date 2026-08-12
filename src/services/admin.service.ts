// src/services/admin.service.ts
import type { Database } from 'bun:sqlite'
import { BizError } from '@/lib/errors'
import { verifyPassword } from '@/lib/auth'
import { hashPassword } from '@/db/seed'
import type { CurrentUser, Role, AdminDto } from '@/shared/types'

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

// ===== 账号管理 CRUD =====

interface AdminListRow extends AdminRow {
  created_at: number
}

const SELECT_ADMIN_FULL = `SELECT id, username, password_hash, display_name, role,
  must_change_password, status, created_at FROM admins`

const toAdminDto = (r: AdminListRow): AdminDto => ({
  id: r.id,
  username: r.username,
  displayName: r.display_name,
  role: r.role,
  status: r.status,
  mustChangePassword: r.must_change_password === 1,
  createdAt: r.created_at,
})

export function listAdmins(db: Database): AdminDto[] {
  return db
    .query<AdminListRow, []>(`${SELECT_ADMIN_FULL} ORDER BY id ASC`)
    .all()
    .map(toAdminDto)
}

export async function createAdmin(
  db: Database,
  input: { username: string; displayName: string; role: Role; password: string }
): Promise<AdminDto> {
  const username = input.username.trim()
  if (!username) throw new BizError('INVALID_INPUT', '用户名不能为空')
  if (input.password.length < 6) throw new BizError('WEAK_PASSWORD', '密码至少 6 位')

  const existing = db.query<{ id: number }, [string]>(
    `SELECT id FROM admins WHERE username = ?`
  ).get(username)
  if (existing) throw new BizError('USERNAME_DUPLICATED', '该用户名已被使用')

  const hash = await hashPassword(input.password)
  const id = Number(
    db.run(
      `INSERT INTO admins (username, password_hash, display_name, role, must_change_password)
       VALUES (?, ?, ?, ?, 1)`,
      [username, hash, input.displayName.trim() || username, input.role]
    ).lastInsertRowid
  )
  return toAdminDto(db.query<AdminListRow, [number]>(`${SELECT_ADMIN_FULL} WHERE id = ?`).get(id)!)
}

export async function updateAdmin(
  db: Database,
  id: number,
  input: { displayName?: string; role?: Role; password?: string }
): Promise<AdminDto> {
  const row = db.query<AdminListRow, [number]>(`${SELECT_ADMIN_FULL} WHERE id = ?`).get(id)
  if (!row) throw new BizError('ADMIN_NOT_FOUND', '账号不存在')

  const sets: string[] = []
  const params: (string | number)[] = []

  if (input.displayName !== undefined) {
    sets.push('display_name = ?')
    params.push(input.displayName.trim() || row.username)
  }
  if (input.role !== undefined) {
    sets.push('role = ?')
    params.push(input.role)
  }
  if (input.password !== undefined) {
    if (input.password.length < 6) throw new BizError('WEAK_PASSWORD', '密码至少 6 位')
    const hash = await hashPassword(input.password)
    sets.push('password_hash = ?', 'must_change_password = 1')
    params.push(hash)
  }

  if (sets.length > 0) {
    params.push(id)
    db.run(`UPDATE admins SET ${sets.join(', ')} WHERE id = ?`, params)
  }
  return toAdminDto(db.query<AdminListRow, [number]>(`${SELECT_ADMIN_FULL} WHERE id = ?`).get(id)!)
}

export function toggleAdminStatus(db: Database, id: number): AdminDto {
  const row = db.query<AdminListRow, [number]>(`${SELECT_ADMIN_FULL} WHERE id = ?`).get(id)
  if (!row) throw new BizError('ADMIN_NOT_FOUND', '账号不存在')
  db.run(`UPDATE admins SET status = ? WHERE id = ?`, [row.status === 1 ? 0 : 1, id])
  return toAdminDto(db.query<AdminListRow, [number]>(`${SELECT_ADMIN_FULL} WHERE id = ?`).get(id)!)
}

export function deleteAdmin(db: Database, id: number, currentAdminId: number): void {
  if (id === currentAdminId) throw new BizError('CANNOT_DELETE_SELF', '不能删除自己的账号')

  const row = db.query<{ id: number; role: Role }, [number]>(
    `SELECT id, role FROM admins WHERE id = ?`
  ).get(id)
  if (!row) throw new BizError('ADMIN_NOT_FOUND', '账号不存在')

  if (row.role === 'admin') {
    const { c } = db.query<{ c: number }, []>(
      `SELECT COUNT(*) c FROM admins WHERE role = 'admin' AND status = 1`
    ).get()!
    if (c <= 1) throw new BizError('LAST_ADMIN', '不能删除最后一个管理员账号')
  }

  db.run(`DELETE FROM admins WHERE id = ?`, [id])
}

export async function resetPassword(db: Database, id: number, newPassword: string): Promise<void> {
  const row = db.query<{ id: number }, [number]>(`SELECT id FROM admins WHERE id = ?`).get(id)
  if (!row) throw new BizError('ADMIN_NOT_FOUND', '账号不存在')
  if (newPassword.length < 6) throw new BizError('WEAK_PASSWORD', '密码至少 6 位')

  const hash = await hashPassword(newPassword)
  db.run(`UPDATE admins SET password_hash = ?, must_change_password = 1 WHERE id = ?`, [hash, id])
}
