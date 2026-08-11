import { toast as sonnerToast, Toaster } from 'sonner'

/** Compatibility shim: old `useToast().show(msg, tone)` → sonner toast */
export const useToast = () => ({
  show: (message: string, tone: 'ok' | 'error' = 'ok') => {
    if (tone === 'error') sonnerToast.error(message)
    else sonnerToast.success(message)
  },
})

export { sonnerToast as toast }
export { Toaster as ToastHost }
