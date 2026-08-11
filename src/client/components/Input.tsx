import type { InputHTMLAttributes } from 'react'

interface Props extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
}

export function Input({ label, error, className = '', ...rest }: Props) {
  return (
    <label className="block">
      {label && <span className="mb-1 block text-sm text-slate-600">{label}</span>}
      <input
        className={`w-full rounded-lg border px-3 py-2 outline-none focus:ring-2 focus:ring-teal-500 ${
          error ? 'border-rose-400' : 'border-slate-300'
        } ${className}`}
        {...rest}
      />
      {error && <span className="mt-1 block text-sm text-rose-600">{error}</span>}
    </label>
  )
}
