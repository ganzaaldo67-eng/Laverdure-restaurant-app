import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useBusiness } from '../context/BusinessContext'
import { supabase } from '../lib/supabase'

export default function JoinBusiness() {
  const { user, loading } = useAuth()
  const { refreshBusinesses } = useBusiness()
  const navigate = useNavigate()
  const token = new URLSearchParams(window.location.search).get('token') || ''
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!loading && !user) {
      const next = `/join?token=${encodeURIComponent(token)}`
      navigate(`/login?next=${encodeURIComponent(next)}`, { replace: true })
    }
  }, [loading, user, navigate, token])

  async function accept() {
    setBusy(true)
    setError('')
    try {
      if (!token) throw new Error('Invitation link is missing its token.')
      const { error: rpcError } = await supabase.rpc('accept_business_invitation', { p_token: token })
      if (rpcError) throw rpcError
      await supabase.auth.refreshSession()
      await refreshBusinesses()
      window.location.assign('/staff')
    } catch (err) {
      setError(err.message || 'Could not accept invitation.')
      setBusy(false)
    }
  }

  if (loading || !user) return <div className="min-h-screen flex items-center justify-center bg-zinc-950 text-zinc-300">Checking your account…</div>

  return (
    <div className="min-h-screen bg-zinc-950 text-white flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 space-y-4">
        <h1 className="text-2xl font-bold">Join a business</h1>
        <p className="text-sm text-zinc-400">Accept this invitation using the email address that received it.</p>
        <p className="text-sm">{user.email}</p>
        {error && <div role="alert" className="rounded-lg border border-red-800 bg-red-950/40 p-3 text-sm text-red-300">{error}</div>}
        <button onClick={accept} disabled={busy || !token} className="w-full rounded-lg bg-blue-600 px-4 py-3 font-semibold disabled:opacity-50">{busy ? 'Joining…' : 'Accept invitation'}</button>
        <button onClick={() => navigate('/staff')} className="w-full rounded-lg border border-zinc-700 px-4 py-2 text-sm">Cancel</button>
      </div>
    </div>
  )
}
