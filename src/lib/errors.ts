// src/lib/errors.ts

export type BizErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'BAD_CREDENTIALS'
  | 'MEMBER_NOT_FOUND'
  | 'MEMBER_DELETED'
  | 'PHONE_DUPLICATED'
  | 'BALANCE_NOT_ENOUGH'
  | 'SERVICE_NOT_FOUND'
  | 'SERVICE_UNAVAILABLE'
  | 'PLAN_NOT_FOUND'
  | 'INVALID_PAY_AMOUNT'
  | 'INVALID_PAY_METHOD'
  | 'EMPTY_ITEMS'
  | 'RECHARGE_NOT_FOUND'
  | 'ORDER_NOT_FOUND'
  | 'ALREADY_CANCELLED'
  | 'NOT_TODAY'
  | 'CANCEL_BALANCE_NOT_ENOUGH'
  | 'BACKUP_FAILED'
  | 'RESTORE_FAILED'
  | (string & {})

/** 可预期的业务异常，会被 routes 层转成结构化失败响应。 */
export class BizError extends Error {
  readonly code: string

  constructor(code: BizErrorCode, message: string) {
    super(message)
    this.name = 'BizError'
    this.code = code
  }
}

const STATUS_MAP: Record<string, number> = {
  UNAUTHORIZED: 401,
  BAD_CREDENTIALS: 401,
  FORBIDDEN: 403,
  MEMBER_NOT_FOUND: 404,
  SERVICE_NOT_FOUND: 404,
  PLAN_NOT_FOUND: 404,
  RECHARGE_NOT_FOUND: 404,
  ORDER_NOT_FOUND: 404,
}

/** 业务错误码到 HTTP 状态码的映射，默认 400。 */
export function httpStatusForCode(code: string): number {
  return STATUS_MAP[code] ?? 400
}
