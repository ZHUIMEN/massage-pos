import { useState } from 'react'
import { useCancelOrder, useOrders } from '@/client/api/hooks'
import { useAuthStore } from '@/client/store/auth'
import { Button } from '@/client/components/Button'
import { Money } from '@/client/components/Money'
import { Empty } from '@/client/components/Empty'
import { ConfirmDialog } from '@/client/components/ConfirmDialog'
import { DateRangePicker, todayYmd } from '@/client/components/DateRangePicker'
import { useToast } from '@/client/components/Toast'
import { ApiError } from '@/client/api/client'
import type { OrderDto, OrderPayMethod } from '@/shared/types'

const METHODS: OrderPayMethod[] = ['余额', '现金', '微信', '支付宝', '银行卡', '其他']
const fmtTime = (ts: number) => new Date(ts * 1000).toLocaleString('zh-CN', { hour12: false })

export function OrderRecords() {
  const [from, setFrom] = useState(todayYmd())
  const [to, setTo] = useState(todayYmd())
  const [method, setMethod] = useState<OrderPayMethod | ''>('')
  const [page, setPage] = useState(1)
  const [cancelling, setCancelling] = useState<OrderDto | null>(null)

  const isAdmin = useAuthStore(s => s.isAdmin())
  const { data, isLoading } = useOrders({
    dateFrom: from || undefined,
    dateTo: to || undefined,
    payMethod: method || undefined,
    page,
    pageSize: 20,
  })
  const cancel = useCancelOrder()
  const toast = useToast()

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1
  const sumPay = data?.items.filter(o => o.status === 'completed').reduce((s, o) => s + o.pay, 0) ?? 0

  const confirmCancel = async () => {
    if (!cancelling) return
    try {
      await cancel.mutateAsync(cancelling.id)
      toast.show('订单已撤销，余额已退回')
      setCancelling(null)
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : '撤销失败', 'error')
      setCancelling(null)
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">消费记录</h1>

      <div className="space-y-3 rounded-xl bg-card p-4 shadow-sm">
        <DateRangePicker
          from={from}
          to={to}
          onChange={(f, t) => {
            setFrom(f)
            setTo(t)
            setPage(1)
          }}
        />
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">支付方式</span>
          <button
            onClick={() => {
              setMethod('')
              setPage(1)
            }}
            className={`rounded-lg border px-3 py-1 text-sm ${
              method === '' ? 'border-primary bg-accent text-primary' : 'border-border'
            }`}
          >
            全部
          </button>
          {METHODS.map(m => (
            <button
              key={m}
              onClick={() => {
                setMethod(m)
                setPage(1)
              }}
              className={`rounded-lg border px-3 py-1 text-sm ${
                method === m ? 'border-primary bg-accent text-primary' : 'border-border'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      <div className="flex gap-6 rounded-xl bg-card px-4 py-3 shadow-sm text-sm">
        <span>
          共 <span className="font-medium">{data?.total ?? 0}</span> 笔
        </span>
        <span>
          本页有效实收 <Money value={sumPay} className="font-medium" />
        </span>
      </div>

      <div className="overflow-hidden rounded-xl bg-card shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/30 text-muted-foreground">
            <tr>
              <th className="px-4 py-3">时间</th>
              <th className="px-4 py-3">单号</th>
              <th className="px-4 py-3">客人</th>
              <th className="px-4 py-3">项目</th>
              <th className="px-4 py-3 text-right">原价</th>
              <th className="px-4 py-3 text-right">实收</th>
              <th className="px-4 py-3">方式</th>
              <th className="px-4 py-3">操作员</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data?.items.map(o => (
              <tr
                key={o.id}
                className={o.status === 'cancelled' ? 'text-muted-foreground line-through' : 'hover:bg-muted/30'}
              >
                <td className="px-4 py-3">{fmtTime(o.createdAt)}</td>
                <td className="px-4 py-3">{o.orderNo}</td>
                <td className="px-4 py-3">{o.memberName ?? '散客'}</td>
                <td className="px-4 py-3">{o.items.map(i => `${i.serviceName}×${i.quantity}`).join('、')}</td>
                <td className="px-4 py-3 text-right">
                  <Money value={o.total} />
                </td>
                <td className="px-4 py-3 text-right">
                  <Money value={o.pay} />
                  {o.discount > 0 && <span className="ml-1 text-xs text-amber-600">优惠{o.discount.toFixed(2)}</span>}
                </td>
                <td className="px-4 py-3">{o.payMethod}</td>
                <td className="px-4 py-3">{o.operatorName}</td>
                <td className="px-4 py-3 text-right">
                  {isAdmin && o.status === 'completed' && (
                    <Button variant="ghost" size="sm" onClick={() => setCancelling(o)}>
                      撤销
                    </Button>
                  )}
                  {o.status === 'cancelled' && <span className="text-xs">已撤销</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {isLoading && <div className="py-8 text-center text-muted-foreground">加载中…</div>}
        {!isLoading && !data?.items.length && <Empty text="该时间段没有消费记录" />}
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
        title="撤销消费"
        danger
        confirmText="确认撤销"
        loading={cancel.isPending}
        message={
          cancelling
            ? `撤销单号 ${cancelling.orderNo}（实收 ¥${cancelling.pay.toFixed(2)}）。\n${
                cancelling.payMethod === '余额'
                  ? '金额会退回该会员卡内余额。'
                  : '该单未使用余额，仅标记为已撤销、不计入营收。'
              }\n只能撤销当天的记录，此操作不可再撤销。`
            : ''
        }
        onConfirm={confirmCancel}
        onCancel={() => setCancelling(null)}
      />
    </div>
  )
}
