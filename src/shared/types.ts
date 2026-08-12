// src/shared/types.ts
// 前后端共用的 DTO。约定：本文件所有金额字段单位为「元」（number，两位小数）。
// service 层内部与数据库一律用「分」，字段名带 Cents 后缀以区分。

export type ApiOk<T> = { success: true; data: T }
export type ApiErr = { success: false; error: { code: string; message: string } }
export type ApiResp<T> = ApiOk<T> | ApiErr

export type Role = 'admin' | 'staff'
export type Gender = '男' | '女' | '未知'
export type RechargePayMethod = '现金' | '微信' | '支付宝' | '银行卡' | '其他'
export type OrderPayMethod = '余额' | RechargePayMethod
export type RecordStatus = 'completed' | 'cancelled'
export type BalanceLogType = 'recharge' | 'consume' | 'recharge_cancel' | 'order_cancel'

export const RECHARGE_PAY_METHODS: RechargePayMethod[] = ['现金', '微信', '支付宝', '银行卡', '其他']
export const ORDER_PAY_METHODS: OrderPayMethod[] = ['余额', '现金', '微信', '支付宝', '银行卡', '其他']

export interface CurrentUser {
  id: number
  username: string
  displayName: string
  role: Role
  mustChangePassword: boolean
}

export interface LoginResp {
  token: string
  user: CurrentUser
}

export interface Paged<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}

export interface AdminDto {
  id: number
  username: string
  displayName: string
  role: Role
  status: number
  mustChangePassword: boolean
  createdAt: number
}

export interface SaveAdminReq {
  username: string
  displayName: string
  role?: Role
  password?: string
}

export interface MemberDto {
  id: number
  cardNo: string
  name: string
  phone: string
  gender: Gender
  birthday: string | null
  balance: number
  totalRecharge: number
  totalConsume: number
  consumeCount: number
  remark: string | null
  createdAt: number
  /** 余额低于门店阈值 */
  lowBalance: boolean
}

export interface MemberDetailDto extends MemberDto {
  recentRecharges: RechargeDto[]
  recentOrders: OrderDto[]
}

export interface SaveMemberReq {
  name: string
  phone: string
  gender?: Gender
  birthday?: string | null
  remark?: string | null
}

export interface ServiceDto {
  id: number
  name: string
  price: number
  durationMinutes: number | null
  sortOrder: number
  isEnabled: boolean
}

export interface SaveServiceReq {
  name: string
  price: number
  durationMinutes?: number | null
  sortOrder?: number
  isEnabled?: boolean
}

export interface RechargePlanDto {
  id: number
  pay: number
  gift: number
  /** 到账 = pay + gift */
  total: number
  sortOrder: number
  isEnabled: boolean
}

export interface SaveRechargePlansReq {
  plans: Array<{ pay: number; gift: number; sortOrder?: number; isEnabled?: boolean }>
}

export interface RechargeDto {
  id: number
  rechargeNo: string
  memberId: number
  memberName: string
  planId: number | null
  pay: number
  gift: number
  total: number
  payMethod: RechargePayMethod
  status: RecordStatus
  cancelledAt: number | null
  remark: string | null
  operatorName: string
  createdAt: number
}

export interface CreateRechargeReq {
  memberId: number
  /** 二选一：选档位 或 自定义金额（元） */
  planId?: number
  customAmount?: number
  payMethod: RechargePayMethod
  remark?: string
}

export interface CreateRechargeResp {
  rechargeNo: string
  total: number
  balanceAfter: number
}

export interface OrderItemDto {
  serviceId: number | null
  serviceName: string
  price: number
  quantity: number
  subtotal: number
}

export interface OrderDto {
  id: number
  orderNo: string
  memberId: number | null
  memberName: string | null
  total: number
  pay: number
  discount: number
  payMethod: OrderPayMethod
  balanceAfter: number | null
  status: RecordStatus
  cancelledAt: number | null
  remark: string | null
  operatorName: string
  createdAt: number
  items: OrderItemDto[]
}

export interface CreateOrderReq {
  /** 省略即散客 */
  memberId?: number
  items: Array<{ serviceId: number; quantity: number }>
  payMethod: OrderPayMethod
  /** 实收，省略则等于原价合计。允许低于原价（抹零） */
  payAmount?: number
  remark?: string
}

export interface CreateOrderResp {
  orderNo: string
  total: number
  pay: number
  balanceAfter: number | null
}

export interface BalanceLogDto {
  id: number
  type: BalanceLogType
  change: number
  before: number
  after: number
  relatedType: 'recharge' | 'order' | null
  relatedId: number | null
  remark: string | null
  operatorName: string
  createdAt: number
}

export interface TodayStatsDto {
  /** 实收现金流 = 充值实付 + 非余额支付订单实收 */
  revenue: number
  /** 全部订单实收，含划卡 */
  serviceFlow: number
  orderCount: number
  newMemberCount: number
  rechargeAmount: number
  giftAmount: number
}

export interface ServiceRankDto {
  serviceId: number | null
  serviceName: string
  count: number
  amount: number
}

export interface SettingsDto {
  storeName: string
  storePhone: string | null
  storeAddress: string | null
  businessHours: string | null
  lowBalanceThreshold: number
}
