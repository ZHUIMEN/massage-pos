import { cn } from '@/client/lib/utils'
import type { ServiceDto } from '@/shared/types'

/** 项目大按钮网格。收银时高频点击，按钮做大。 */
export function ServiceGrid({
  services,
  onPick,
}: {
  services: ServiceDto[]
  onPick: (s: ServiceDto) => void
}) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
      {services.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => onPick(s)}
          className={cn(
            'rounded-xl border bg-card px-4 py-4 text-left transition-all',
            'hover:border-primary hover:bg-accent hover:shadow-sm'
          )}
        >
          <div className="font-medium">{s.name}</div>
          <div className="mt-1 text-lg font-semibold text-primary">¥{s.price.toFixed(2)}</div>
          {s.durationMinutes && (
            <div className="text-xs text-muted-foreground">{s.durationMinutes} 分钟</div>
          )}
        </button>
      ))}
    </div>
  )
}
