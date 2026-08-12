import { useEffect, useState } from 'react'
import { useMembers } from '@/client/api/hooks'
import { Input } from '@/client/components/Input'
import { Money } from '@/client/components/Money'
import { cn } from '@/client/lib/utils'
import type { MemberDto } from '@/shared/types'

/**
 * 会员搜索选择器。输入防抖 300ms，回车选中唯一结果，方便前台全键盘操作。
 */
export function MemberSearchInput({
  onSelect,
  autoFocus,
}: {
  onSelect: (m: MemberDto) => void
  autoFocus?: boolean
}) {
  const [input, setInput] = useState('')
  const [q, setQ] = useState('')

  useEffect(() => {
    const timer = setTimeout(() => setQ(input.trim()), 300)
    return () => clearTimeout(timer)
  }, [input])

  const { data, isFetching } = useMembers({ q, pageSize: 8 }, q.length > 0)
  const items = q ? (data?.items ?? []) : []

  return (
    <div>
      <Input
        label="搜索会员"
        placeholder="姓名 / 手机号 / 卡号"
        value={input}
        autoFocus={autoFocus}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && items.length === 1) {
            onSelect(items[0]!)
            setInput('')
          }
        }}
      />
      {q && (
        <div className="mt-2 max-h-72 overflow-auto rounded-lg border bg-popover shadow-md">
          {isFetching && items.length === 0 && (
            <div className="px-3 py-3 text-sm text-muted-foreground">搜索中…</div>
          )}
          {!isFetching && items.length === 0 && (
            <div className="px-3 py-3 text-sm text-muted-foreground">没找到会员</div>
          )}
          {items.map((m) => (
            <button
              key={m.id}
              type="button"
              className={cn(
                'flex w-full items-center justify-between px-3 py-2.5 text-left',
                'hover:bg-accent transition-colors'
              )}
              onClick={() => {
                onSelect(m)
                setInput('')
              }}
            >
              <span>
                <span className="font-medium">{m.name}</span>
                <span className="ml-2 text-sm text-muted-foreground">{m.phone}</span>
              </span>
              <Money
                value={m.balance}
                className={cn('font-medium', m.lowBalance ? 'text-amber-600' : 'text-primary')}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
