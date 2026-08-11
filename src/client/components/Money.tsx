/** 金额展示。统一两位小数,负数标红。 */
export function Money({ value, className = '' }: { value: number; className?: string }) {
  const negative = value < 0
  return (
    <span className={`${negative ? 'text-rose-600' : ''} ${className}`}>
      ¥{value.toFixed(2)}
    </span>
  )
}
