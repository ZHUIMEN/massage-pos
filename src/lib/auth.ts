// src/lib/auth.ts
import type { Role } from '@/shared/types'

export interface JwtPayload {
  sub: number
  username: string
  role: Role
}

/** JWT 密钥。生产环境由环境变量提供，缺省时用固定值（单机本地服务，风险可接受）。 */
export const JWT_SECRET = process.env.JWT_SECRET ?? 'massage-pos-local-secret-2026'

export const JWT_EXP = '7d'

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return Bun.password.verify(plain, hash)
}
