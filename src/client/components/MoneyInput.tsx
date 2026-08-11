import { Input } from '@/client/components/Input'

/**
 * 金额输入。对外始终是「元」的 number，限制两位小数。
 * 空值回调 0，避免受控组件在清空时变成 NaN。
 */
export function MoneyInput({
  label,
  value,
  onChange,
  max,
  error,
  autoFocus,
}: {
  label?: string
  value: number
  onChange: (v: number) => void
  max?: number
  error?: string
  autoFocus?: boolean
}) {
  return (
    <Input
      label={label}
      type="number"
      step="0.01"
      min={0}
      max={max}
      value={Number.isFinite(value) ? value : 0}
      error={error}
      autoFocus={autoFocus}
      onChange={(e) => {
        const n = Number.parseFloat(e.target.value)
        onChange(Number.isFinite(n) ? Math.round(n * 100) / 100 : 0)
      }}
    />
  )
}
