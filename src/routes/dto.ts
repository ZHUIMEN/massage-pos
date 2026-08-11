// src/routes/dto.ts
// service 层模型（分）→ API DTO（元）。集中在此避免 route 文件互相导入。
import { centsToYuan } from '@/lib/money'
import type { Member, BalanceLog } from '@/services/member.service'
import type { ServiceItem, RechargePlan } from '@/services/service.service'
import type { RechargeRecord } from '@/services/recharge.service'
import type { OrderRecord } from '@/services/order.service'
import type { Settings } from '@/services/settings.service'
import type { TodayStats, ServiceRank } from '@/services/stats.service'
import type {
  MemberDto, ServiceDto, RechargePlanDto, RechargeDto, OrderDto,
  BalanceLogDto, SettingsDto, TodayStatsDto, ServiceRankDto,
} from '@/shared/types'

const y = centsToYuan

export const toMemberDto = (m: Member, thresholdCents: number): MemberDto => ({
  id: m.id,
  cardNo: m.cardNo,
  name: m.name,
  phone: m.phone,
  gender: m.gender,
  birthday: m.birthday,
  balance: y(m.balanceCents),
  totalRecharge: y(m.totalRechargeCents),
  totalConsume: y(m.totalConsumeCents),
  consumeCount: m.consumeCount,
  remark: m.remark,
  createdAt: m.createdAt,
  lowBalance: m.balanceCents < thresholdCents,
})

export const toServiceDto = (s: ServiceItem): ServiceDto => ({
  id: s.id,
  name: s.name,
  price: y(s.priceCents),
  durationMinutes: s.durationMinutes,
  sortOrder: s.sortOrder,
  isEnabled: s.isEnabled,
})

export const toPlanDto = (p: RechargePlan): RechargePlanDto => ({
  id: p.id,
  pay: y(p.payCents),
  gift: y(p.giftCents),
  total: y(p.totalCents),
  sortOrder: p.sortOrder,
  isEnabled: p.isEnabled,
})

export const toRechargeDto = (r: RechargeRecord): RechargeDto => ({
  id: r.id,
  rechargeNo: r.rechargeNo,
  memberId: r.memberId,
  memberName: r.memberName,
  planId: r.planId,
  pay: y(r.payCents),
  gift: y(r.giftCents),
  total: y(r.totalCents),
  payMethod: r.payMethod,
  status: r.status,
  cancelledAt: r.cancelledAt,
  remark: r.remark,
  operatorName: r.operatorName,
  createdAt: r.createdAt,
})

export const toOrderDto = (o: OrderRecord): OrderDto => ({
  id: o.id,
  orderNo: o.orderNo,
  memberId: o.memberId,
  memberName: o.memberName,
  total: y(o.totalCents),
  pay: y(o.payCents),
  discount: y(o.discountCents),
  payMethod: o.payMethod,
  balanceAfter: o.balanceAfterCents === null ? null : y(o.balanceAfterCents),
  status: o.status,
  cancelledAt: o.cancelledAt,
  remark: o.remark,
  operatorName: o.operatorName,
  createdAt: o.createdAt,
  items: o.items.map(i => ({
    serviceId: i.serviceId,
    serviceName: i.serviceName,
    price: y(i.priceCents),
    quantity: i.quantity,
    subtotal: y(i.subtotalCents),
  })),
})

export const toBalanceLogDto = (l: BalanceLog): BalanceLogDto => ({
  id: l.id,
  type: l.type,
  change: y(l.changeCents),
  before: y(l.beforeCents),
  after: y(l.afterCents),
  relatedType: l.relatedType,
  relatedId: l.relatedId,
  remark: l.remark,
  operatorName: l.operatorName,
  createdAt: l.createdAt,
})

export const toSettingsDto = (s: Settings): SettingsDto => ({
  storeName: s.storeName,
  storePhone: s.storePhone,
  storeAddress: s.storeAddress,
  businessHours: s.businessHours,
  lowBalanceThreshold: y(s.lowBalanceThresholdCents),
})

export const toTodayStatsDto = (s: TodayStats): TodayStatsDto => ({
  revenue: y(s.revenueCents),
  serviceFlow: y(s.serviceFlowCents),
  orderCount: s.orderCount,
  newMemberCount: s.newMemberCount,
  rechargeAmount: y(s.rechargeAmountCents),
  giftAmount: y(s.giftAmountCents),
})

export const toServiceRankDto = (r: ServiceRank): ServiceRankDto => ({
  serviceId: r.serviceId,
  serviceName: r.serviceName,
  count: r.count,
  amount: y(r.amountCents),
})
