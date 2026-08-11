// src/client/pages/Login.tsx
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLogin } from '@/client/api/hooks'
import { useAuthStore } from '@/client/store/auth'
import { Button } from '@/client/components/Button'
import { Input } from '@/client/components/Input'
import { ApiError } from '@/client/api/client'

export function Login() {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const login = useLogin()
  const setAuth = useAuthStore(s => s.login)
  const navigate = useNavigate()

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    try {
      const data = await login.mutateAsync({ username, password })
      setAuth(data.token, data.user)
      navigate(data.user.mustChangePassword ? '/settings?forceChangePassword=1' : '/', { replace: true })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '登录失败，请重试')
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100">
      <form onSubmit={submit} className="w-full max-w-sm rounded-xl bg-white p-8 shadow-lg">
        <h1 className="mb-6 text-center text-xl font-medium">按摩店会员收银系统</h1>
        <div className="space-y-4">
          <Input
            label="账号"
            value={username}
            autoFocus
            autoComplete="username"
            onChange={e => setUsername(e.target.value)}
          />
          <Input
            label="密码"
            type="password"
            value={password}
            autoComplete="current-password"
            onChange={e => setPassword(e.target.value)}
          />
        </div>
        {error && <p className="mt-3 text-sm text-rose-600">{error}</p>}
        <Button
          type="submit"
          size="lg"
          className="mt-6 w-full"
          disabled={login.isPending || !username || !password}
        >
          {login.isPending ? '登录中…' : '登录'}
        </Button>
      </form>
    </div>
  )
}
