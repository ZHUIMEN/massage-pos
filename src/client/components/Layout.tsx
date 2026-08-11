import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuthStore } from '@/client/store/auth'
import { ToastHost } from '@/client/components/Toast'

const NAV = [
  { to: '/checkout', label: '收银台' },
  { to: '/recharge', label: '充值' },
  { to: '/members', label: '会员' },
  { to: '/records/orders', label: '消费记录' },
  { to: '/records/recharges', label: '充值记录' },
  { to: '/services', label: '项目管理', adminOnly: true },
  { to: '/stats', label: '统计' },
  { to: '/settings', label: '设置', adminOnly: true },
]

export function Layout() {
  const { user, logout, isAdmin } = useAuthStore()
  const navigate = useNavigate()

  return (
    <div className="flex min-h-screen">
      <aside className="flex w-48 shrink-0 flex-col bg-slate-800 text-slate-200">
        <div className="px-5 py-4 text-lg font-medium text-white">按摩店收银</div>
        <NavLink to="/" end className="px-5 py-2.5 text-sm hover:bg-slate-700">
          今日概览
        </NavLink>
        {NAV.filter(n => !n.adminOnly || isAdmin()).map(n => (
          <NavLink
            key={n.to}
            to={n.to}
            className={({ isActive }) =>
              `px-5 py-2.5 text-sm hover:bg-slate-700 ${isActive ? 'bg-teal-600 text-white' : ''}`
            }
          >
            {n.label}
          </NavLink>
        ))}
        <div className="mt-auto border-t border-slate-700 px-5 py-4 text-sm">
          <div>{user?.displayName}</div>
          <div className="text-xs text-slate-400">{isAdmin() ? '店长' : '前台'}</div>
          <button
            className="mt-2 text-xs text-slate-400 hover:text-white"
            onClick={() => {
              logout()
              navigate('/login')
            }}
          >
            退出登录
          </button>
        </div>
      </aside>
      <main className="flex-1 overflow-auto p-6">
        <Outlet />
      </main>
      <ToastHost />
    </div>
  )
}
