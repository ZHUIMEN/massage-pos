import { useState } from 'react'
import { useServiceRanking } from '@/client/api/hooks'
import { Money } from '@/client/components/Money'
import { Empty } from '@/client/components/Empty'
import { DateRangePicker, todayYmd } from '@/client/components/DateRangePicker'

export function Stats() {
  const [from, setFrom] = useState(todayYmd())
  const [to, setTo] = useState(todayYmd())
  const { data = [], isLoading } = useServiceRanking({
    dateFrom: from || undefined,
    dateTo: to || undefined,
    limit: 20,
  })

  const maxAmount = data.length ? Math.max(...data.map(d => d.amount)) : 0
  const totalAmount = data.reduce((s, d) => s + d.amount, 0)

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">项目消费排行</h1>

      <div className="rounded-xl bg-card p-4 shadow-sm">
        <DateRangePicker
          from={from}
          to={to}
          onChange={(f, t) => {
            setFrom(f)
            setTo(t)
          }}
        />
      </div>

      <div className="rounded-xl bg-card p-4 shadow-sm">
        <div className="mb-4 text-sm">
          该时间段项目消费合计 <Money value={totalAmount} className="font-medium" />
        </div>
        {isLoading && <div className="py-8 text-center text-muted-foreground">加载中…</div>}
        {!isLoading && !data.length && <Empty text="该时间段没有消费数据" />}
        <div className="space-y-3">
          {data.map((d, i) => (
            <div key={`${d.serviceName}-${i}`}>
              <div className="mb-1 flex items-baseline justify-between text-sm">
                <span>
                  <span className="mr-2 text-muted-foreground">{i + 1}</span>
                  <span className="font-medium">{d.serviceName}</span>
                  <span className="ml-2 text-muted-foreground">{d.count} 次</span>
                </span>
                <Money value={d.amount} className="font-medium" />
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-accent0"
                  style={{ width: maxAmount ? `${(d.amount / maxAmount) * 100}%` : '0%' }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
