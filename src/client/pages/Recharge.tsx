// src/client/pages/Recharge.tsx
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useCreateRecharge, useMember, useRechargePlans } from '@/client/api/hooks'
import { MemberSearchInput } from '@/client/components/MemberSearchInput'
import { Button } from '@/client/components/Button'
import { Input } from '@/client/components/Input'
import { MoneyInput } from '@/client/components/MoneyInput'
import { Money } from '@/client/components/Money'
import { useToast } from '@/client/components/Toast'
import { ApiError } from '@/client/api/client'
import type { MemberDto, RechargePayMethod } from '@/shared/types'

const METHODS: RechargePayMethod[] = ['现金', '微信', '支付宝', '银行卡', '其他']

export function Recharge() {
  const [params] = useSearchParams()
  const presetId = Number(params.get('memberId') ?? 0)

  const [member, setMember] = useState<MemberDto | null>(null)
  const [planId, setPlanId] = useState<number | null>(null)
  const [custom, setCustom] = useState(0)
  const [payMethod, setPayMethod] = useState<RechargePayMethod>('现金')
  const [remark, setRemark] = useState('')
  const [result, setResult] = useState<{ total: number; balanceAfter: number } | null>(null)
  const [presetConsumed, setPresetConsumed] = useState(false)

  const { data: plans = [] } = useRechargePlans()
  // 从收银台带 memberId 跳过来时自动选中该会员
  const { data: preset } = useMember(presetId)
  const createRecharge = useCreateRecharge()
  const toast = useToast()

  useEffect(() => {
    if (preset && !member && !presetConsumed) {
      setMember(preset)
      setPresetConsumed(true)
    }
  }, [preset, member, presetConsumed])

  const plan = plans.find(p => p.id === planId) ?? null
  const payAmount = plan ? plan.pay : custom
  const giftAmount = plan ? plan.gift : 0
  const arrival = payAmount + giftAmount
  const canSubmit = member !== null && arrival > 0 && !createRecharge.isPending

  const submit = async () => {
    if (!member || arrival <= 0) return
    try {
      const res = await createRecharge.mutateAsync({
        memberId: member.id,
        planId: plan?.id,
        customAmount: plan ? undefined : custom,
        payMethod,
        remark: remark || undefined,
      })
      setResult({ total: res.total, balanceAfter: res.balanceAfter })
      setMember({ ...member, balance: res.balanceAfter })
      setPlanId(null)
      setCustom(0)
      setRemark('')
      setTimeout(() => setResult(null), 4000)
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : '充值失败，请重试', 'error')
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">会员充值</h1>

      {result && (
        <div className="flex items-center gap-4 rounded-lg bg-accent px-4 py-3 text-accent-foreground">
          <span>充值成功</span>
          <span>
            到账 <Money value={result.total} />
          </span>
          <span>
            当前余额 <Money value={result.balanceAfter} />
          </span>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
        <div className="rounded-xl bg-card p-4 shadow-sm">
          {member ? (
            <div className="rounded-lg border border-primary bg-accent p-3">
              <div className="flex items-start justify-between">
                <div>
                  <div className="font-medium">{member.name}</div>
                  <div className="text-sm text-muted-foreground">{member.phone}</div>
                  <div className="mt-1 text-sm">
                    当前余额 <Money value={member.balance} className="font-medium" />
                  </div>
                </div>
                <Button variant="ghost" size="sm" onClick={() => setMember(null)}>
                  换人
                </Button>
              </div>
            </div>
          ) : (
            <MemberSearchInput onSelect={setMember} autoFocus />
          )}
        </div>

        <div className="space-y-4 rounded-xl bg-card p-4 shadow-sm">
          <div>
            <div className="mb-2 text-sm text-muted-foreground">选择充值档位</div>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
              {plans.map(p => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setPlanId(p.id)
                    setCustom(0)
                  }}
                  className={`rounded-xl border px-4 py-4 text-left transition-colors ${
                    planId === p.id
                      ? 'border-primary bg-accent'
                      : 'border-border hover:border-primary'
                  }`}
                >
                  <div className="text-lg font-medium">充 ¥{p.pay.toFixed(0)}</div>
                  {p.gift > 0 && <div className="text-sm text-amber-600">送 ¥{p.gift.toFixed(0)}</div>}
                  <div className="mt-1 text-sm text-muted-foreground">到账 ¥{p.total.toFixed(2)}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-end gap-4 border-t border-border pt-4">
            <div className="w-40">
              <MoneyInput
                label="或自定义金额（无赠送）"
                value={custom}
                onChange={v => {
                  setCustom(v)
                  setPlanId(null)
                }}
              />
            </div>
            <div>
              <div className="mb-1 text-sm text-muted-foreground">支付方式</div>
              <div className="flex gap-2">
                {METHODS.map(m => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPayMethod(m)}
                    className={`rounded-lg border px-3 py-1.5 text-sm ${
                      payMethod === m ? 'border-primary bg-accent text-primary' : 'border-border'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
            <Input label="备注" className="w-40" value={remark} onChange={e => setRemark(e.target.value)} />
          </div>

          {member && arrival > 0 && (
            <div className="rounded-lg bg-muted/30 px-4 py-3">
              <div className="flex gap-6 text-sm">
                <span>
                  实付 <Money value={payAmount} className="font-medium" />
                </span>
                {giftAmount > 0 && (
                  <span>
                    赠送 <Money value={giftAmount} className="font-medium text-amber-600" />
                  </span>
                )}
                <span>
                  到账 <Money value={arrival} className="font-medium" />
                </span>
                <span className="ml-auto">
                  充值后余额 <Money value={member.balance + arrival} className="font-medium text-primary" />
                </span>
              </div>
            </div>
          )}

          <Button size="lg" className="w-full" onClick={submit} disabled={!canSubmit}>
            {createRecharge.isPending ? '处理中…' : '确认充值'}
          </Button>
        </div>
      </div>
    </div>
  )
}
