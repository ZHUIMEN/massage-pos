import { Input as UIInput } from '@/client/components/ui/input'
import { Label } from '@/client/components/ui/label'
import { cn } from '@/client/lib/utils'
import type { InputHTMLAttributes } from 'react'

interface Props extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
}

export function Input({ label, error, className, id, ...rest }: Props) {
  const inputId = id || (label ? label.replace(/\s/g, '') : undefined)
  return (
    <div className="space-y-1.5">
      {label && <Label htmlFor={inputId}>{label}</Label>}
      <UIInput
        id={inputId}
        className={cn(error && 'border-destructive focus-visible:ring-destructive', className)}
        {...rest}
      />
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  )
}
