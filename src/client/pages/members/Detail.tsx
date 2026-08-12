// src/client/pages/members/Detail.tsx
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useMember, useMemberLogs } from '@/client/api/hooks'
import { Money } from '@/client/components/Money'
import { Empty } from '@/client/components/Empty'
import type { BalanceLogType } from '@/shared/types'

const LOG_LABEL: Record<BalanceLogType, string> = {
  recharge: '充值',
  consume: '消费',
  recharge_cancel: '撤销充值',
  order_cancel: '撤销消费',
}

const fmtTime = (ts: number) => new Date(ts * 1000).toLocaleString('zh-CN', { hour12: false })

type Tab = 'orders' | 'recharges' | 'logs'

export function MemberDetail() {
  const { id } = useParams()
  const memberId = Number(id ?? 0)
  const [tab, setTab] = useState<Tab>('orders')

  const { data: member, isLoading } = useMember(memberId)
  const { data: logs } = useMemberLogs(memberId, { pageSize: 50 })

  if (isLoading) return <div className="py-12 text-center text-muted-foreground">加载中…</div>
  if (!member) return <Empty text="会员不存在或已删除" />

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-card p-5 shadow-sm">
        <div className="flex items-start gap-8">
          <div>
            <h1 className="text-xl font-medium">{member.name}</h1>
            <div className="mt-1 text-sm text-muted-foreground">
              {member.cardNo} · {member.phone} · {member.gender}
            </div>
            {member.remark && <div className="mt-1 text-sm text-muted-foreground">备注：{member.remark}</div>}
          </div>
          <div className="ml-auto grid grid-cols-2 gap-6 text-right lg:grid-cols-4">
            <div>
              <div className="text-sm text-muted-foreground">卡内余额</div>
              <Money value={member.balance} className="text-xl font-medium text-primary" />
            </div>
            <div>
              <div className="text-sm text-muted-foreground">累计充值</div>
              <Money value={member.totalRecharge} className="text-xl" />
            </div>
            <div>
              <div className="text-sm text-muted-foreground">累计消费</div>
              <Money value={member.totalConsume} className="text-xl" />
            </div>
            <div>
              <div className="text-sm text-muted-foreground">消费次数</div>
              <span className="text-xl">{member.consumeCount}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-xl bg-card shadow-sm">
        <div className="flex gap-1 border-b border-border px-4">
          {([['orders', '最近消费'], ['recharges', '最近充值'], ['logs', '余额流水']] as const).map(
            ([key, label]) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`px-4 py-3 text-sm ${
                  tab === key ? 'border-b-2 border-primary font-medium text-primary' : 'text-muted-foreground'
                }`}
              >
                {label}
              </button>
            )
          )}
        </div>

        <div className="p-4">
          {tab === 'orders' &&
            (member.recentOrders.length ? (
              <table className="w-full text-left text-sm">
                <thead className="text-muted-foreground">
                  <tr>
                    <th className="py-2">时间</th>
                    <th className="py-2">单号</th>
                    <th className="py-2">项目</th>
                    <th className="py-2 text-right">实收</th>
                    <th className="py-2">方式</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {member.recentOrders.map(o => (
                    <tr key={o.id} className={o.status === 'cancelled' ? 'text-muted-foreground line-through' : ''}>
                      <td className="py-2">{fmtTime(o.createdAt)}</td>
                      <td className="py-2">{o.orderNo}</td>
                      <td className="py-2">
                        {o.items.map(i => `${i.serviceName}×${i.quantity}`).join('、')}
                      </td>
                      <td className="py-2 text-right">
                        <Money value={o.pay} />
                      </td>
                      <td className="py-2">{o.payMethod}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <Empty text="还没有消费记录" />
            ))}

          {tab === 'recharges' &&
            (member.recentRecharges.length ? (
              <table className="w-full text-left text-sm">
                <thead className="text-muted-foreground">
                  <tr>
                    <th className="py-2">时间</th>
                    <th className="py-2">单号</th>
                    <th className="py-2 text-right">实付</th>
                    <th className="py-2 text-right">赠送</th>
                    <th className="py-2 text-right">到账</th>
                    <th className="py-2">方式</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {member.recentRecharges.map(r => (
                    <tr key={r.id} className={r.status === 'cancelled' ? 'text-muted-foreground line-through' : ''}>
                      <td className="py-2">{fmtTime(r.createdAt)}</td>
                      <td className="py-2">{r.rechargeNo}</td>
                      <td className="py-2 text-right">
                        <Money value={r.pay} />
                      </td>
                      <td className="py-2 text-right text-amber-600">
                        {r.gift > 0 ? `+${r.gift.toFixed(2)}` : '—'}
                      </td>
                      <td className="py-2 text-right">
                        <Money value={r.total} />
                      </td>
                      <td className="py-2">{r.payMethod}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <Empty text="还没有充值记录" />
            ))}

          {tab === 'logs' &&
            (logs?.items.length ? (
              <table className="w-full text-left text-sm">
                <thead className="text-muted-foreground">
                  <tr>
                    <th className="py-2">时间</th>
                    <th className="py-2">类型</th>
                    <th className="py-2 text-right">变动</th>
                    <th className="py-2 text-right">变动前</th>
                    <th className="py-2 text-right">变动后</th>
                    <th className="py-2">操作员</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {logs.items.map(l => (
                    <tr key={l.id}>
                      <td className="py-2">{fmtTime(l.createdAt)}</td>
                      <td className="py-2">{LOG_LABEL[l.type]}</td>
                      <td className="py-2 text-right">
                        <Money value={l.change} className={l.change > 0 ? 'text-primary' : ''} />
                      </td>
                      <td className="py-2 text-right text-muted-foreground">
                        <Money value={l.before} />
                      </td>
                      <td className="py-2 text-right">
                        <Money value={l.after} />
                      </td>
                      <td className="py-2">{l.operatorName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <Empty text="还没有余额变动" />
            ))}
        </div>
      </div>
    </div>
  )
}
