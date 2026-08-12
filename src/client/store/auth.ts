// src/client/store/auth.ts
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { CurrentUser } from '@/shared/types'

interface AuthState {
  token: string | null
  user: CurrentUser | null
  login: (token: string, user: CurrentUser) => void
  logout: () => void
  setUser: (user: CurrentUser) => void
  isAdmin: () => boolean
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      token: null,
      user: null,
      login: (token, user) => set({ token, user }),
      logout: () => set({ token: null, user: null }),
      setUser: user => set({ user }),
      isAdmin: () => get().user?.role === 'admin',
    }),
    { name: 'massage-pos-auth' }
  )
)
