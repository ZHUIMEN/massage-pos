import { Link } from 'react-router-dom'
import { useOrders, useTodayStats } from '@/client/api/hooks'
import { Money } from '@/client/components/Money'
import { Empty } from '@/client/components/Empty'
import { todayYmd } from '@/client/components/DateRangePicker'

const fmtTime = (ts: number) => new Date(ts * 1000).toLocaleTimeString('zh-CN', { hour12: false })

function StatCard({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl bg-card p-5 shadow-sm">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-medium">{children}</div>
      {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
    </div>
  )
}

export function Dashboard() {
  const { data: stats } = useTodayStats()
  const { data: orders } = useOrders({ dateFrom: todayYmd(), dateTo: todayYmd(), pageSize: 10 })

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">今日概览</h1>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="今日营收" hint="充值实付 + 现金类消费">
          <Money value={stats?.revenue ?? 0} className="text-primary" />
        </StatCard>
        <StatCard label="今日服务流水" hint="含划卡消费">
          <Money value={stats?.serviceFlow ?? 0} />
        </StatCard>
        <StatCard label="今日订单数">{stats?.orderCount ?? 0}</StatCard>
        <StatCard label="今日新增会员">{stats?.newMemberCount ?? 0}</StatCard>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard label="今日充值实收">
          <Money value={stats?.rechargeAmount ?? 0} />
        </StatCard>
        <StatCard label="今日赠送成本">
          <Money value={stats?.giftAmount ?? 0} className="text-amber-600" />
        </StatCard>
      </div>

      <div className="rounded-xl bg-card shadow-sm">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="font-medium">今日订单</h2>
          <Link to="/records/orders" className="text-sm text-primary hover:underline">
            查看全部
          </Link>
        </div>
        {orders?.items.length ? (
          <table className="w-full text-left text-sm">
            <thead className="text-muted-foreground">
              <tr>
                <th className="px-4 py-2">时间</th>
                <th className="px-4 py-2">客人</th>
                <th className="px-4 py-2">项目</th>
                <th className="px-4 py-2 text-right">实收</th>
                <th className="px-4 py-2">方式</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orders.items.map(o => (
                <tr key={o.id} className={o.status === 'cancelled' ? 'text-muted-foreground line-through' : ''}>
                  <td className="px-4 py-2">{fmtTime(o.createdAt)}</td>
                  <td className="px-4 py-2">{o.memberName ?? '散客'}</td>
                  <td className="px-4 py-2">{o.items.map(i => `${i.serviceName}×${i.quantity}`).join('、')}</td>
                  <td className="px-4 py-2 text-right">
                    <Money value={o.pay} />
                  </td>
                  <td className="px-4 py-2">{o.payMethod}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty text="今天还没有订单" />
        )}
      </div>
    </div>
  )
}
