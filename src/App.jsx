import { Routes, Route, Navigate } from 'react-router-dom'
import { useAuth } from './context/AuthContext'
import { useBusiness } from './context/BusinessContext'
import Login from './pages/Login'
import Register from './pages/Register'
import StaffLayout from './pages/StaffLayout'
import CustomerOrder from './pages/CustomerOrder'
import Dashboard from './pages/Dashboard'
import MenuManagement from './pages/MenuManagement'
import TakeOrder from './pages/TakeOrder'
import ActiveOrders from './pages/ActiveOrders'
import OrderHistory from './pages/OrderHistory'
import Stock from './pages/Stock'
import Team from './pages/Team'
import Profile from './pages/Profile'
import Accounts from './pages/Accounts'
import Receipt from './pages/Receipt'
import BusinessSettings from './pages/BusinessSettings'
import PlatformAdmin from './pages/PlatformAdmin'
import JoinBusiness from './pages/JoinBusiness'
import BusinessBranches from './pages/BusinessBranches'
import SubscriptionBilling from './pages/SubscriptionBilling'

function ProtectedRoute({ children, roles, allowNoBusiness = false }) {
  const { user, profile, loading } = useAuth()
  const { currentBusiness, loadingBusinesses } = useBusiness()
  if (loading || loadingBusinesses) return <div className="min-h-screen flex items-center justify-center"><div className="text-zinc-500">Loading...</div></div>
  if (!user) return <Navigate to="/login" replace />
  if (!profile) return <Navigate to="/login" replace />
  if (profile.status !== 'active' || !profile.role || profile.role === 'pending') return <Navigate to="/login" replace />
  if (!currentBusiness && !allowNoBusiness) return <Navigate to="/business-setup" replace />
  if (roles && !roles.includes(profile.role) && !roles.includes(currentBusiness?.membershipRole)) return <Navigate to="/staff" replace />
  return children
}

function PlatformRoute({ children }) {
  const { user, loading } = useAuth()
  if (loading) return <div className="min-h-screen flex items-center justify-center">Loading...</div>
  if (!user) return <Navigate to="/login" replace />
  if (user.app_metadata?.platform_admin !== true) return <Navigate to="/staff" replace />
  return children
}

export default function App() {
  return (
    <Routes>
      <Route path="/order" element={<CustomerOrder />} />
      <Route path="/order/:table" element={<CustomerOrder />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/join" element={<JoinBusiness />} />
      <Route path="/business-setup" element={<ProtectedRoute allowNoBusiness><BusinessSettings /></ProtectedRoute>} />
      <Route path="/platform" element={<PlatformRoute><PlatformAdmin /></PlatformRoute>} />
      <Route path="/staff" element={<ProtectedRoute><StaffLayout /></ProtectedRoute>}>
        <Route index element={<Dashboard />} />
        <Route path="profile" element={<Profile />} />
        <Route path="business" element={<BusinessSettings />} />
        <Route path="branches" element={<ProtectedRoute roles={["admin","manager","owner"]}><BusinessBranches /></ProtectedRoute>} />
        <Route path="billing" element={<ProtectedRoute roles={["manager","owner"]}><SubscriptionBilling /></ProtectedRoute>} />
        <Route path="menu" element={<ProtectedRoute roles={['admin','manager','owner']}><MenuManagement /></ProtectedRoute>} />
        <Route path="stock" element={<ProtectedRoute roles={['admin','manager','owner']}><Stock /></ProtectedRoute>} />
        <Route path="team" element={<ProtectedRoute roles={['admin','manager','owner']}><Team /></ProtectedRoute>} />
        <Route path="accounts" element={<ProtectedRoute roles={['admin','manager','accountant','operations_manager','owner']}><Accounts /></ProtectedRoute>} />
        <Route path="receipt/:id" element={<Receipt />} />
        <Route path="take-order" element={<TakeOrder />} />
        <Route path="active" element={<ActiveOrders />} />
        <Route path="history" element={<OrderHistory />} />
      </Route>
      <Route path="/" element={<Navigate to="/order" replace />} />
      <Route path="*" element={<Navigate to="/order" replace />} />
    </Routes>
  )
}
