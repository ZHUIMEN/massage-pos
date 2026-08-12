// src/client/api/hooks.ts
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/client/api/client'
import type {
  LoginResp, MemberDto, MemberDetailDto, Paged, ServiceDto, RechargePlanDto,
  RechargeDto, OrderDto, BalanceLogDto, TodayStatsDto, ServiceRankDto, SettingsDto,
  CreateRechargeReq, CreateRechargeResp, CreateOrderReq, CreateOrderResp, SaveMemberReq,
  AdminDto,
} from '@/shared/types'

export const qk = {
  me: ['me'] as const,
  members: (p: Record<string, unknown>) => ['members', p] as const,
  member: (id: number) => ['member', id] as const,
  memberLogs: (id: number, p: Record<string, unknown>) => ['memberLogs', id, p] as const,
  services: (includeDisabled: boolean) => ['services', includeDisabled] as const,
  plans: ['rechargePlans'] as const,
  orders: (p: Record<string, unknown>) => ['orders', p] as const,
  recharges: (p: Record<string, unknown>) => ['recharges', p] as const,
  statsToday: ['stats', 'today'] as const,
  statsServices: (p: Record<string, unknown>) => ['stats', 'services', p] as const,
  settings: ['settings'] as const,
  admins: ['admins'] as const,
}

/** enabled=false 时不发请求，用于搜索框未输入时避免无意义查询。 */
export const useMembers = (params: Record<string, unknown>, enabled = true) =>
  useQuery({
    queryKey: qk.members(params),
    queryFn: () => api.get<Paged<MemberDto>>('/api/members', params),
    enabled,
  })

export const useMember = (id: number) =>
  useQuery({
    queryKey: qk.member(id),
    queryFn: () => api.get<MemberDetailDto>(`/api/members/${id}`),
    enabled: id > 0,
  })

export const useMemberLogs = (id: number, params: Record<string, unknown>) =>
  useQuery({
    queryKey: qk.memberLogs(id, params),
    queryFn: () => api.get<Paged<BalanceLogDto>>(`/api/members/${id}/logs`, params),
    enabled: id > 0,
  })

export const useServices = (includeDisabled = false) =>
  useQuery({
    queryKey: qk.services(includeDisabled),
    queryFn: () =>
      api.get<ServiceDto[]>('/api/services', includeDisabled ? { includeDisabled: 'true' } : {}),
  })

export const useRechargePlans = () =>
  useQuery({ queryKey: qk.plans, queryFn: () => api.get<RechargePlanDto[]>('/api/recharge-plans') })

export const useOrders = (params: Record<string, unknown>) =>
  useQuery({ queryKey: qk.orders(params), queryFn: () => api.get<Paged<OrderDto>>('/api/orders', params) })

export const useRecharges = (params: Record<string, unknown>) =>
  useQuery({
    queryKey: qk.recharges(params),
    queryFn: () => api.get<Paged<RechargeDto>>('/api/recharges', params),
  })

export const useTodayStats = () =>
  useQuery({ queryKey: qk.statsToday, queryFn: () => api.get<TodayStatsDto>('/api/stats/today') })

export const useServiceRanking = (params: Record<string, unknown>) =>
  useQuery({
    queryKey: qk.statsServices(params),
    queryFn: () => api.get<ServiceRankDto[]>('/api/stats/services', params),
  })

export const useSettings = () =>
  useQuery({ queryKey: qk.settings, queryFn: () => api.get<SettingsDto>('/api/settings') })

/** 资金相关操作成功后要刷新的 key。会员余额、统计、记录都可能变。 */
function invalidateMoney(qc: ReturnType<typeof useQueryClient>, memberId?: number) {
  qc.invalidateQueries({ queryKey: ['members'] })
  qc.invalidateQueries({ queryKey: ['orders'] })
  qc.invalidateQueries({ queryKey: ['recharges'] })
  qc.invalidateQueries({ queryKey: ['stats'] })
  if (memberId) {
    qc.invalidateQueries({ queryKey: qk.member(memberId) })
    qc.invalidateQueries({ queryKey: ['memberLogs', memberId] })
  }
}

export const useLogin = () =>
  useMutation({
    mutationFn: (body: { username: string; password: string }) =>
      api.post<LoginResp>('/api/auth/login', body),
  })

export const useChangePassword = () =>
  useMutation({
    mutationFn: (body: { oldPassword: string; newPassword: string }) =>
      api.post<{ changed: boolean }>('/api/auth/password', body),
  })

export const useSaveMember = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: SaveMemberReq & { id?: number }) =>
      id ? api.put<MemberDto>(`/api/members/${id}`, body) : api.post<MemberDto>('/api/members', body),
    onSuccess: m => {
      qc.invalidateQueries({ queryKey: ['members'] })
      qc.invalidateQueries({ queryKey: qk.member(m.id) })
    },
  })
}

export const useDeleteMember = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api.del<{ hadBalance: number }>(`/api/members/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['members'] }),
  })
}

export const useCreateRecharge = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: CreateRechargeReq) =>
      api.post<CreateRechargeResp & { id: number }>('/api/recharges', body),
    onSuccess: (_d, vars) => invalidateMoney(qc, vars.memberId),
  })
}

export const useCreateOrder = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: CreateOrderReq) =>
      api.post<CreateOrderResp & { id: number }>('/api/orders', body),
    onSuccess: (_d, vars) => invalidateMoney(qc, vars.memberId),
  })
}

export const useCancelOrder = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api.post<{ cancelled: boolean }>(`/api/orders/${id}/cancel`),
    onSuccess: () => invalidateMoney(qc),
  })
}

export const useCancelRecharge = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api.post<{ cancelled: boolean }>(`/api/recharges/${id}/cancel`),
    onSuccess: () => invalidateMoney(qc),
  })
}

export const useSaveService = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: { id?: number; name: string; price: number; durationMinutes?: number | null; sortOrder?: number; isEnabled?: boolean }) =>
      id ? api.put<ServiceDto>(`/api/services/${id}`, body) : api.post<ServiceDto>('/api/services', body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['services'] }),
  })
}

export const useDeleteService = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api.del<{ deleted: boolean }>(`/api/services/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['services'] }),
  })
}

export const useSavePlans = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (plans: Array<{ pay: number; gift: number }>) =>
      api.put<RechargePlanDto[]>('/api/recharge-plans', { plans }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.plans }),
  })
}

export const useSaveSettings = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: SettingsDto) => api.put<SettingsDto>('/api/settings', body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.settings })
      qc.invalidateQueries({ queryKey: ['members'] })
    },
  })
}

// ===== 账号管理 =====

export const useAdmins = () =>
  useQuery({ queryKey: qk.admins, queryFn: () => api.get<AdminDto[]>('/api/admins') })

export const useCreateAdmin = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { username: string; displayName: string; role?: string; password: string }) =>
      api.post<AdminDto>('/api/admins', body),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.admins }),
  })
}

export const useUpdateAdmin = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { id: number; displayName?: string; role?: string; password?: string }) =>
      api.put<AdminDto>(`/api/admins/${body.id}`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.admins }),
  })
}

export const useToggleAdminStatus = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api.patch<AdminDto>(`/api/admins/${id}/status`),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.admins }),
  })
}

export const useResetAdminPassword = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { id: number; password: string }) =>
      api.patch<{ reset: boolean }>(`/api/admins/${body.id}/password`, { password: body.password }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.admins }),
  })
}

export const useDeleteAdmin = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api.del<{ deleted: boolean }>(`/api/admins/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.admins }),
  })
}
