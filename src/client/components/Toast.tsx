import { create } from 'zustand'

interface ToastState {
  message: string | null
  tone: 'ok' | 'error'
  show: (message: string, tone?: 'ok' | 'error') => void
  hide: () => void
}

export const useToast = create<ToastState>(set => ({
  message: null,
  tone: 'ok',
  show: (message, tone = 'ok') => {
    set({ message, tone })
    setTimeout(() => set({ message: null }), 3000)
  },
  hide: () => set({ message: null }),
}))

export function ToastHost() {
  const { message, tone, hide } = useToast()
  if (!message) return null
  return (
    <div
      className={`fixed left-1/2 top-6 z-[60] -translate-x-1/2 rounded-lg px-5 py-3 text-white shadow-lg ${
        tone === 'ok' ? 'bg-teal-600' : 'bg-rose-600'
      }`}
      onClick={hide}
      role="status"
    >
      {message}
    </div>
  )
}
