// src/client/pages/members/List.tsx
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useDeleteMember, useMembers } from '@/client/api/hooks'
import { useAuthStore } from '@/client/store/auth'
import { Button } from '@/client/components/Button'
import { Input } from '@/client/components/Input'
import { Money } from '@/client/components/Money'
import { Empty } from '@/client/components/Empty'
import { ConfirmDialog } from '@/client/components/ConfirmDialog'
import { MemberForm } from '@/client/pages/members/Form'
import { useToast } from '@/client/components/Toast'
import { ApiError } from '@/client/api/client'
import type { MemberDto } from '@/shared/types'

export function MemberList() {
  const [q, setQ] = useState('')
  const [lowOnly, setLowOnly] = useState(false)
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<MemberDto | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [deleting, setDeleting] = useState<MemberDto | null>(null)

  const isAdmin = useAuthStore(s => s.isAdmin())
  const navigate = useNavigate()
  const { data, isLoading } = useMembers({
    q: q || undefined,
    lowBalance: lowOnly ? 'true' : undefined,
    page,
    pageSize: 20,
  })
  const del = useDeleteMember()
  const toast = useToast()

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1

  const confirmDelete = async () => {
    if (!deleting) return
    try {
      await del.mutateAsync(deleting.id)
      toast.show('会员已删除')
      setDeleting(null)
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : '删除失败', 'error')
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-medium">会员管理</h1>
        <Button
          className="ml-auto"
          onClick={() => {
            setEditing(null)
            setFormOpen(true)
          }}
        >
          新增会员
        </Button>
      </div>

      <div className="flex items-end gap-3 rounded-xl bg-card p-4 shadow-sm">
        <Input
          label="搜索"
          placeholder="姓名 / 手机号 / 卡号"
          className="w-64"
          value={q}
          onChange={e => {
            setQ(e.target.value)
            setPage(1)
          }}
        />
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input
            type="checkbox"
            checked={lowOnly}
            onChange={e => {
              setLowOnly(e.target.checked)
              setPage(1)
            }}
          />
          只看余额不足
        </label>
      </div>

      <div className="overflow-hidden rounded-xl bg-card shadow-sm">
        <table className="w-full text-left">
          <thead className="bg-muted/30 text-sm text-muted-foreground">
            <tr>
              <th className="px-4 py-3">卡号</th>
              <th className="px-4 py-3">姓名</th>
              <th className="px-4 py-3">手机号</th>
              <th className="px-4 py-3 text-right">余额</th>
              <th className="px-4 py-3 text-right">累计消费</th>
              <th className="px-4 py-3 text-right">次数</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data?.items.map(m => (
              <tr key={m.id} className="hover:bg-muted/30">
                <td className="px-4 py-3 text-sm text-muted-foreground">{m.cardNo}</td>
                <td className="px-4 py-3">
                  <Link to={`/members/${m.id}`} className="font-medium text-primary hover:underline">
                    {m.name}
                  </Link>
                </td>
                <td className="px-4 py-3">{m.phone}</td>
                <td className="px-4 py-3 text-right">
                  <Money value={m.balance} className={m.lowBalance ? 'text-amber-600' : ''} />
                </td>
                <td className="px-4 py-3 text-right">
                  <Money value={m.totalConsume} />
                </td>
                <td className="px-4 py-3 text-right">{m.consumeCount}</td>
                <td className="px-4 py-3 text-right">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => navigate(`/recharge?memberId=${m.id}`)}
                  >
                    充值
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setEditing(m)
                      setFormOpen(true)
                    }}
                  >
                    编辑
                  </Button>
                  {isAdmin && (
                    <Button variant="ghost" size="sm" onClick={() => setDeleting(m)}>
                      删除
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {isLoading && <div className="py-8 text-center text-muted-foreground">加载中…</div>}
        {!isLoading && !data?.items.length && <Empty text="还没有会员，点右上角新增" />}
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

      <MemberForm open={formOpen} member={editing} onClose={() => setFormOpen(false)} />

      <ConfirmDialog
        open={deleting !== null}
        title="删除会员"
        danger
        confirmText="确认删除"
        loading={del.isPending}
        message={
          deleting
            ? deleting.balance > 0
              ? `${deleting.name} 卡内仍有余额 ¥${deleting.balance.toFixed(2)}，删除后该余额将无法使用。\n历史记录会保留，确认删除吗？`
              : `确认删除会员 ${deleting.name}？历史记录会保留。`
            : ''
        }
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  )
}
