import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useCreateOrder, useServices } from '@/client/api/hooks'
import { MemberSearchInput } from '@/client/components/MemberSearchInput'
import { ServiceGrid } from '@/client/components/ServiceGrid'
import { Button } from '@/client/components/Button'
import { Input } from '@/client/components/Input'
import { MoneyInput } from '@/client/components/MoneyInput'
import { Money } from '@/client/components/Money'
import { useToast } from '@/client/components/Toast'
import { ApiError } from '@/client/api/client'
import type { MemberDto, OrderPayMethod, ServiceDto } from '@/shared/types'

interface CartLine {
  service: ServiceDto
  quantity: number
}

const CASH_METHODS: OrderPayMethod[] = ['现金', '微信', '支付宝', '银行卡', '其他']

export function Checkout() {
  const [member, setMember] = useState<MemberDto | null>(null)
  const [cart, setCart] = useState<CartLine[]>([])
  const [payMethod, setPayMethod] = useState<OrderPayMethod>('余额')
  const [payAmount, setPayAmount] = useState<number | null>(null)
  const [remark, setRemark] = useState('')
  const [result, setResult] = useState<{ orderNo: string; pay: number; balanceAfter: number | null } | null>(null)

  const { data: services = [] } = useServices()
  const createOrder = useCreateOrder()
  const toast = useToast()
  const navigate = useNavigate()

  const total = useMemo(
    () => cart.reduce((s, l) => s + l.service.price * l.quantity, 0),
    [cart]
  )
  const actualPay = payAmount ?? total
  const discount = Math.max(0, total - actualPay)
  const balanceNotEnough = payMethod === '余额' && member !== null && member.balance < actualPay

  const addToCart = (s: ServiceDto) =>
    setCart(prev => {
      const hit = prev.find(l => l.service.id === s.id)
      return hit
        ? prev.map(l => (l.service.id === s.id ? { ...l, quantity: l.quantity + 1 } : l))
        : [...prev, { service: s, quantity: 1 }]
    })

  const setQuantity = (id: number, q: number) =>
    setCart(prev => (q <= 0 ? prev.filter(l => l.service.id !== id) : prev.map(l => (l.service.id === id ? { ...l, quantity: q } : l))))

  const reset = () => {
    setMember(null)
    setCart([])
    setPayMethod('余额')
    setPayAmount(null)
    setRemark('')
  }

  const pickMember = (m: MemberDto) => {
    setMember(m)
    setPayMethod('余额')
  }

  const clearMember = () => {
    setMember(null)
    setPayMethod('现金')
  }

  const submit = async () => {
    if (!cart.length) return
    try {
      const res = await createOrder.mutateAsync({
        memberId: member?.id,
        items: cart.map(l => ({ serviceId: l.service.id, quantity: l.quantity })),
        payMethod,
        payAmount: payAmount ?? undefined,
        remark: remark || undefined,
      })
      setResult({ orderNo: res.orderNo, pay: res.pay, balanceAfter: res.balanceAfter })
      reset()
      // 结果条展示 3 秒后自动清空，进入下一单
      setTimeout(() => setResult(null), 3000)
    } catch (err) {
      toast.show(err instanceof ApiError ? err.message : '收银失败，请重试', 'error')
    }
  }

  const methods: OrderPayMethod[] = member ? ['余额', ...CASH_METHODS] : CASH_METHODS

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">收银台</h1>

      {result && (
        <div className="flex items-center gap-4 rounded-lg bg-accent px-4 py-3 text-accent-foreground">
          <span>收银成功</span>
          <span className="text-sm">单号 {result.orderNo}</span>
          <span>
            实收 <Money value={result.pay} />
          </span>
          {result.balanceAfter !== null && (
            <span>
              卡内余额 <Money value={result.balanceAfter} />
            </span>
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
        <div className="space-y-3 rounded-xl bg-card p-4 shadow-sm">
          {member ? (
            <div className="rounded-lg border border-primary bg-accent p-3">
              <div className="flex items-start justify-between">
                <div>
                  <div className="font-medium">{member.name}</div>
                  <div className="text-sm text-muted-foreground">{member.phone}</div>
                  <div className="mt-1 text-sm">
                    余额 <Money value={member.balance} className="font-medium" />
                  </div>
                </div>
                <Button variant="ghost" size="sm" onClick={clearMember}>
                  换人
                </Button>
              </div>
              {balanceNotEnough && (
                <div className="mt-2 rounded bg-amber-100 px-2 py-1.5 text-sm text-amber-800">
                  余额 ¥{member.balance.toFixed(2)}，不足 ¥{actualPay.toFixed(2)}
                  <button
                    className="ml-2 underline"
                    onClick={() => navigate(`/recharge?memberId=${member.id}`)}
                  >
                    去充值
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <MemberSearchInput onSelect={pickMember} autoFocus />
              <p className="text-sm text-muted-foreground">不选会员即按散客消费</p>
            </>
          )}
        </div>

        <div className="rounded-xl bg-card p-4 shadow-sm">
          <ServiceGrid services={services} onPick={addToCart} />
        </div>
      </div>

      <div className="rounded-xl bg-card p-4 shadow-sm">
        {cart.length === 0 ? (
          <p className="py-4 text-center text-muted-foreground">点击上方项目开始收银</p>
        ) : (
          <>
            <div className="divide-y divide-slate-100">
              {cart.map(l => (
                <div key={l.service.id} className="flex items-center justify-between py-2">
                  <span className="flex-1">{l.service.name}</span>
                  <div className="flex items-center gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setQuantity(l.service.id, l.quantity - 1)}>
                      −
                    </Button>
                    <span className="w-8 text-center">{l.quantity}</span>
                    <Button variant="secondary" size="sm" onClick={() => setQuantity(l.service.id, l.quantity + 1)}>
                      ＋
                    </Button>
                  </div>
                  <Money value={l.service.price * l.quantity} className="w-24 text-right" />
                </div>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap items-end gap-4 border-t border-border pt-4">
              <div>
                <div className="text-sm text-muted-foreground">原价合计</div>
                <Money value={total} className="text-lg" />
              </div>
              <div className="w-32">
                <MoneyInput
                  label="实收"
                  value={actualPay}
                  max={total}
                  onChange={v => setPayAmount(v)}
                  error={actualPay > total ? '不能高于原价' : undefined}
                />
              </div>
              {discount > 0 && (
                <div className="text-sm text-amber-600">
                  优惠 <Money value={discount} />
                </div>
              )}
              <div>
                <div className="mb-1 text-sm text-muted-foreground">支付方式</div>
                <div className="flex gap-2">
                  {methods.map(m => (
                    <button
                      key={m}
                      type="button"
                      disabled={m === '余额' && balanceNotEnough}
                      onClick={() => setPayMethod(m)}
                      className={`rounded-lg border px-3 py-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-40 ${
                        payMethod === m ? 'border-primary bg-accent text-primary' : 'border-border'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
              <Input
                label="备注"
                className="w-40"
                value={remark}
                onChange={e => setRemark(e.target.value)}
              />
              <Button
                size="lg"
                className="ml-auto"
                onClick={submit}
                disabled={createOrder.isPending || !cart.length || actualPay > total || balanceNotEnough}
              >
                {createOrder.isPending ? '处理中…' : '确认收银'}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
