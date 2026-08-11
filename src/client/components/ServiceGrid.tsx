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
      {services.map(s => (
        <button
          key={s.id}
          type="button"
          onClick={() => onPick(s)}
          className="rounded-xl border border-slate-200 bg-white px-4 py-4 text-left transition-colors hover:border-teal-400 hover:bg-teal-50"
        >
          <div className="font-medium">{s.name}</div>
          <div className="mt-1 text-lg text-teal-700">¥{s.price.toFixed(2)}</div>
          {s.durationMinutes && <div className="text-xs text-slate-400">{s.durationMinutes} 分钟</div>}
        </button>
      ))}
    </div>
  )
}
