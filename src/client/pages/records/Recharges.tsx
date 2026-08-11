import { useState } from 'react'
import { useCancelRecharge, useRecharges } from '@/client/api/hooks'
import { useAuthStore } from '@/client/store/auth'
import { Button } from '@/client/components/Button'
import { Money } from '@/client/components/Money'
import { Empty } from '@/client/components/Empty'
import { ConfirmDialog } from '@/client/components/ConfirmDialog'
import { DateRangePicker, todayYmd } from '@/client/components/DateRangePicker'
import { useToast } from '@/client/components/Toast'
import { ApiError } from '@/client/api/client'
import type { RechargeDto } from '@/shared/types'

const fmtTime = (ts: number) => new Date(ts * 1000).toLocaleString('zh-CN', { hour12: false })

export function RechargeRecords() {
  const [from, setFrom] = useState(todayYmd())
  const [to, setTo] = useState(todayYmd())
  const [page, setPage] = useState(1)
  const [cancelling, setCancelling] = useState<RechargeDto | null>(null)

  const isAdmin = useAuthStore(s => s.isAdmin())
  const { data, isLoading } = useRecharges({
    dateFrom: from || undefined,
    dateTo: to || undefined,
    page,
    pageSize: 20,
  })
  const cancel = useCancelRecharge()
  const toast = useToast()

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1
  const valid = data?.items.filter(r => r.status === 'completed') ?? []
  const sumPay = valid.reduce((s, r) => s + r.pay, 0)
  const sumGift = valid.reduce((s, r) => s + r.gift, 0)

  const confirmCancel = async () => {
    if (!cancelling) return
    try {
      await cancel.mutateAsync(cancelling.id)
      toast.show('充值已撤销，余额已扣回')
      setCancelling(null)
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : '撤销失败', 'error')
      setCancelling(null)
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">充值记录</h1>

      <div className="rounded-xl bg-card p-4 shadow-sm">
        <DateRangePicker
          from={from}
          to={to}
          onChange={(f, t) => {
            setFrom(f)
            setTo(t)
            setPage(1)
          }}
        />
      </div>

      <div className="flex gap-6 rounded-xl bg-card px-4 py-3 text-sm shadow-sm">
        <span>
          共 <span className="font-medium">{data?.total ?? 0}</span> 笔
        </span>
        <span>
          本页实收 <Money value={sumPay} className="font-medium" />
        </span>
        <span>
          本页赠送 <Money value={sumGift} className="font-medium text-amber-600" />
        </span>
      </div>

      <div className="overflow-hidden rounded-xl bg-card shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/30 text-muted-foreground">
            <tr>
              <th className="px-4 py-3">时间</th>
              <th className="px-4 py-3">单号</th>
              <th className="px-4 py-3">会员</th>
              <th className="px-4 py-3 text-right">实付</th>
              <th className="px-4 py-3 text-right">赠送</th>
              <th className="px-4 py-3 text-right">到账</th>
              <th className="px-4 py-3">方式</th>
              <th className="px-4 py-3">操作员</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data?.items.map(r => (
              <tr
                key={r.id}
                className={r.status === 'cancelled' ? 'text-muted-foreground line-through' : 'hover:bg-muted/30'}
              >
                <td className="px-4 py-3">{fmtTime(r.createdAt)}</td>
                <td className="px-4 py-3">{r.rechargeNo}</td>
                <td className="px-4 py-3">{r.memberName}</td>
                <td className="px-4 py-3 text-right">
                  <Money value={r.pay} />
                </td>
                <td className="px-4 py-3 text-right text-amber-600">
                  {r.gift > 0 ? `+${r.gift.toFixed(2)}` : '—'}
                </td>
                <td className="px-4 py-3 text-right">
                  <Money value={r.total} />
                </td>
                <td className="px-4 py-3">{r.payMethod}</td>
                <td className="px-4 py-3">{r.operatorName}</td>
                <td className="px-4 py-3 text-right">
                  {isAdmin && r.status === 'completed' && (
                    <Button variant="ghost" size="sm" onClick={() => setCancelling(r)}>
                      撤销
                    </Button>
                  )}
                  {r.status === 'cancelled' && <span className="text-xs">已撤销</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {isLoading && <div className="py-8 text-center text-muted-foreground">加载中…</div>}
        {!isLoading && !data?.items.length && <Empty text="该时间段没有充值记录" />}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>
            上一页
          </Button>
          <span className="text-sm text-muted-foreground">
            {page} / {totalPages}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => setPage(p => p + 1)}
          >
            下一页
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={cancelling !== null}
        title="撤销充值"
        danger
        confirmText="确认撤销"
        loading={cancel.isPending}
        message={
          cancelling
            ? `撤销单号 ${cancelling.rechargeNo}。\n将从 ${cancelling.memberName} 卡内扣回到账金额 ¥${cancelling.total.toFixed(
                2
              )}（含赠送 ¥${cancelling.gift.toFixed(2)}）。\n若该会员余额已不足此数，系统会拒绝撤销。`
            : ''
        }
        onConfirm={confirmCancel}
        onCancel={() => setCancelling(null)}
      />
    </div>
  )
}
