import { Input } from '@/client/components/Input'
import { Button } from '@/client/components/Button'

const localYmd = (d: Date): string => {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export const todayYmd = (): string => localYmd(new Date())

const daysAgoYmd = (n: number): string => {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return localYmd(d)
}

export function DateRangePicker({
  from,
  to,
  onChange,
}: {
  from: string
  to: string
  onChange: (from: string, to: string) => void
}) {
  return (
    <div className="flex items-end gap-2">
      <Input label="开始日期" type="date" value={from} onChange={(e) => onChange(e.target.value, to)} />
      <Input label="结束日期" type="date" value={to} onChange={(e) => onChange(from, e.target.value)} />
      <Button variant="secondary" size="sm" onClick={() => onChange(todayYmd(), todayYmd())}>
        今天
      </Button>
      <Button variant="secondary" size="sm" onClick={() => onChange(daysAgoYmd(6), todayYmd())}>
        近 7 天
      </Button>
      <Button variant="secondary" size="sm" onClick={() => onChange(daysAgoYmd(29), todayYmd())}>
        近 30 天
      </Button>
      <Button variant="ghost" size="sm" onClick={() => onChange('', '')}>
        全部
      </Button>
    </div>
  )
}
