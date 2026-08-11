import { useEffect, useState } from 'react'
import {
  useDeleteService, useRechargePlans, useSavePlans, useSaveService, useServices,
} from '@/client/api/hooks'
import { Button } from '@/client/components/Button'
import { Input } from '@/client/components/Input'
import { MoneyInput } from '@/client/components/MoneyInput'
import { Modal } from '@/client/components/Modal'
import { ConfirmDialog } from '@/client/components/ConfirmDialog'
import { Money } from '@/client/components/Money'
import { useToast } from '@/client/components/Toast'
import { ApiError } from '@/client/api/client'
import type { ServiceDto } from '@/shared/types'

interface PlanDraft {
  pay: number
  gift: number
}

export function Services() {
  const { data: services = [] } = useServices(true)
  const { data: plans = [] } = useRechargePlans()
  const saveService = useSaveService()
  const delService = useDeleteService()
  const savePlans = useSavePlans()
  const toast = useToast()

  const [editing, setEditing] = useState<ServiceDto | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [name, setName] = useState('')
  const [price, setPrice] = useState(0)
  const [duration, setDuration] = useState('')
  const [enabled, setEnabled] = useState(true)
  const [formError, setFormError] = useState('')
  const [deleting, setDeleting] = useState<ServiceDto | null>(null)

  const [drafts, setDrafts] = useState<PlanDraft[]>([])

  useEffect(() => {
    setDrafts(plans.map(p => ({ pay: p.pay, gift: p.gift })))
  }, [plans])

  const openForm = (s: ServiceDto | null) => {
    setEditing(s)
    setName(s?.name ?? '')
    setPrice(s?.price ?? 0)
    setDuration(s?.durationMinutes ? String(s.durationMinutes) : '')
    setEnabled(s?.isEnabled ?? true)
    setFormError('')
    setFormOpen(true)
  }

  const submitService = async () => {
    setFormError('')
    if (!name.trim()) return setFormError('请填写项目名称')
    if (price <= 0) return setFormError('价格必须大于 0')
    try {
      await saveService.mutateAsync({
        id: editing?.id,
        name: name.trim(),
        price,
        durationMinutes: duration ? Number(duration) : null,
        isEnabled: enabled,
      })
      toast.show(editing ? '项目已更新' : '项目已添加')
      setFormOpen(false)
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : '保存失败')
    }
  }

  const submitPlans = async () => {
    const valid = drafts.filter(d => d.pay > 0)
    if (!valid.length) return toast.show('至少保留一个充值档位', 'error')
    try {
      await savePlans.mutateAsync(valid)
      toast.show('充值档位已保存')
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : '保存失败', 'error')
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="mb-3 flex items-center gap-3">
          <h1 className="text-xl font-medium">项目管理</h1>
          <Button className="ml-auto" onClick={() => openForm(null)}>
            新增项目
          </Button>
        </div>

        <div className="overflow-hidden rounded-xl bg-card shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/30 text-muted-foreground">
              <tr>
                <th className="px-4 py-3">项目名称</th>
                <th className="px-4 py-3 text-right">价格</th>
                <th className="px-4 py-3">时长</th>
                <th className="px-4 py-3">状态</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {services.map(s => (
                <tr key={s.id} className="hover:bg-muted/30">
                  <td className="px-4 py-3 font-medium">{s.name}</td>
                  <td className="px-4 py-3 text-right">
                    <Money value={s.price} />
                  </td>
                  <td className="px-4 py-3">{s.durationMinutes ? `${s.durationMinutes} 分钟` : '—'}</td>
                  <td className="px-4 py-3">
                    {s.isEnabled ? (
                      <span className="text-primary">已上架</span>
                    ) : (
                      <span className="text-muted-foreground">已下架</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button variant="ghost" size="sm" onClick={() => openForm(s)}>
                      编辑
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setDeleting(s)}>
                      删除
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          改价不影响历史订单，历史记录保存的是下单时的价格
        </p>
      </div>

      <div>
        <h2 className="mb-3 text-lg font-medium">充值档位</h2>
        <div className="space-y-3 rounded-xl bg-card p-4 shadow-sm">
          {drafts.map((d, i) => (
            <div key={i} className="flex items-end gap-3">
              <div className="w-32">
                <MoneyInput
                  label="充值金额"
                  value={d.pay}
                  onChange={v => setDrafts(prev => prev.map((x, j) => (j === i ? { ...x, pay: v } : x)))}
                />
              </div>
              <div className="w-32">
                <MoneyInput
                  label="赠送金额"
                  value={d.gift}
                  onChange={v => setDrafts(prev => prev.map((x, j) => (j === i ? { ...x, gift: v } : x)))}
                />
              </div>
              <div className="pb-2 text-sm text-muted-foreground">
                到账 <Money value={d.pay + d.gift} className="font-medium" />
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto"
                onClick={() => setDrafts(prev => prev.filter((_, j) => j !== i))}
              >
                移除
              </Button>
            </div>
          ))}
          <div className="flex gap-2 border-t border-border pt-3">
            <Button variant="secondary" onClick={() => setDrafts(prev => [...prev, { pay: 0, gift: 0 }])}>
              添加档位
            </Button>
            <Button onClick={submitPlans} disabled={savePlans.isPending}>
              {savePlans.isPending ? '保存中…' : '保存档位'}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            保存会用当前列表整体替换旧档位。历史充值记录不受影响
          </p>
        </div>
      </div>

      <Modal
        open={formOpen}
        title={editing ? '编辑项目' : '新增项目'}
        onClose={() => setFormOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={saveService.isPending}>
              取消
            </Button>
            <Button onClick={submitService} disabled={saveService.isPending}>
              {saveService.isPending ? '保存中…' : '保存'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input label="项目名称" value={name} autoFocus onChange={e => setName(e.target.value)} />
          <MoneyInput label="价格" value={price} onChange={setPrice} />
          <Input
            label="时长（分钟，可留空）"
            type="number"
            min={1}
            value={duration}
            onChange={e => setDuration(e.target.value)}
          />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} />
            上架（收银台可选）
          </label>
          {formError && <p className="text-sm text-destructive">{formError}</p>}
        </div>
      </Modal>

      <ConfirmDialog
        open={deleting !== null}
        title="删除项目"
        danger
        confirmText="确认删除"
        loading={delService.isPending}
        message={
          deleting
            ? `确认删除项目「${deleting.name}」？\n历史订单中的该项目记录会保留，收银台将不再显示它。`
            : ''
        }
        onConfirm={async () => {
          if (!deleting) return
          try {
            await delService.mutateAsync(deleting.id)
            toast.show('项目已删除')
          } catch (err) {
            toast.show(err instanceof ApiError ? err.message : '删除失败', 'error')
          }
          setDeleting(null)
        }}
        onCancel={() => setDeleting(null)}
      />
    </div>
  )
}
