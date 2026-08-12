import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAuthStore } from '@/client/store/auth'
import { Layout } from '@/client/components/Layout'
import { Login } from '@/client/pages/Login'
import { Dashboard } from '@/client/pages/Dashboard'
import { Checkout } from '@/client/pages/Checkout'
import { Recharge } from '@/client/pages/Recharge'
import { MemberList } from '@/client/pages/members/List'
import { MemberDetail } from '@/client/pages/members/Detail'
import { OrderRecords } from '@/client/pages/records/Orders'
import { RechargeRecords } from '@/client/pages/records/Recharges'
import { Services } from '@/client/pages/Services'
import { Admins } from '@/client/pages/Admins'
import { Stats } from '@/client/pages/Stats'
import { Settings } from '@/client/pages/Settings'

/**
 * 未登录跳登录页;首次登录未改密码时只放行设置页。
 * 用 useLocation 判断当前路径,避免「强制跳设置页」与「设置页也被拦截」形成死循环。
 */
function RequireAuth() {
  const token = useAuthStore(s => s.token)
  const user = useAuthStore(s => s.user)
  const { pathname } = useLocation()

  if (!token) return <Navigate to="/login" replace />
  if (user?.mustChangePassword && pathname !== '/settings') {
    return <Navigate to="/settings?forceChangePassword=1" replace />
  }
  return <Layout />
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<RequireAuth />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/checkout" element={<Checkout />} />
        <Route path="/recharge" element={<Recharge />} />
        <Route path="/members" element={<MemberList />} />
        <Route path="/members/:id" element={<MemberDetail />} />
        <Route path="/records/orders" element={<OrderRecords />} />
        <Route path="/records/recharges" element={<RechargeRecords />} />
        <Route path="/services" element={<Services />} />
        <Route path="/admins" element={<Admins />} />
        <Route path="/stats" element={<Stats />} />
        <Route path="/settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
