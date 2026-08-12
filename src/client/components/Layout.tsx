import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuthStore } from '@/client/store/auth'
import { Toaster } from '@/client/components/ui/sonner'
import { cn } from '@/client/lib/utils'

const NAV = [
  { to: '/checkout', label: '收银台' },
  { to: '/recharge', label: '充值' },
  { to: '/members', label: '会员' },
  { to: '/records/orders', label: '消费记录' },
  { to: '/records/recharges', label: '充值记录' },
  { to: '/services', label: '项目管理', adminOnly: true },
  { to: '/admins', label: '账号管理', adminOnly: true },
  { to: '/stats', label: '统计' },
  { to: '/settings', label: '设置', adminOnly: true },
]

export function Layout() {
  const { user, logout, isAdmin } = useAuthStore()
  const navigate = useNavigate()

  return (
    <div className="flex min-h-screen">
      <aside className="flex w-52 shrink-0 flex-col bg-sidebar text-sidebar-foreground">
        <div className="px-5 py-4 text-lg font-semibold text-sidebar-foreground">按摩店收银</div>
        <nav className="flex-1 space-y-0.5 px-3">
          <NavLink
            to="/"
            end
            className={({ isActive }) =>
              cn(
                'block rounded-md px-3 py-2 text-sm transition-colors',
                'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                isActive && 'bg-sidebar-primary text-sidebar-primary-foreground font-medium'
              )
            }
          >
            今日概览
          </NavLink>
          {NAV.filter((n) => !n.adminOnly || isAdmin()).map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              className={({ isActive }) =>
                cn(
                  'block rounded-md px-3 py-2 text-sm transition-colors',
                  'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                  isActive && 'bg-sidebar-primary text-sidebar-primary-foreground font-medium'
                )
              }
            >
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-sidebar-border px-5 py-4 text-sm">
          <div className="font-medium">{user?.displayName}</div>
          <div className="text-xs text-muted-foreground">{isAdmin() ? '店长' : '前台'}</div>
          <button
            className="mt-2 text-xs text-muted-foreground transition-colors hover:text-sidebar-foreground"
            onClick={() => {
              logout()
              navigate('/login')
            }}
          >
            退出登录
          </button>
        </div>
      </aside>
      <main className="flex-1 overflow-auto bg-background p-6">
        <Outlet />
      </main>
      <Toaster richColors position="top-center" />
    </div>
  )
}
