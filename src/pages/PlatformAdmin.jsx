import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import SubscriptionPlanManager from './SubscriptionPlanManager'

export default function PlatformAdmin() {
  const [businesses, setBusinesses] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  async function load() {
    setLoading(true)
    setError('')
    const { data, error: queryError } = await supabase
      .from('businesses')
      .select('id, name, slug, status, subscription_plan, subscription_status, billing_interval, created_at')
      .order('created_at', { ascending: false })
    if (queryError) setError(queryError.message)
    setBusinesses(data || [])
    setLoading(false)
  }

  useEffect(() => { load() }, [])

  async function setBusinessStatus(id, status) {
    const { error: updateError } = await supabase.from('businesses').update({ status }).eq('id', id)
    if (updateError) setError(updateError.message)
    else load()
  }

  return (
    <div className="space-y-5 text-white">
      <div><h1 className="text-2xl font-bold">Platform administration</h1><p className="text-sm text-zinc-400 mt-1">Central overview of tenant accounts. Subscription payment status is not editable here; it must come from a verified provider webhook.</p></div>
      <SubscriptionPlanManager />
      {error && <div role="alert" className="rounded-lg border border-red-800 bg-red-950/40 p-3 text-sm text-red-300">{error}</div>}
      {loading ? <p className="text-zinc-400">Loading businesses…</p> : (
        <div className="overflow-x-auto rounded-xl border border-zinc-800">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-900 text-zinc-400"><tr><th className="p-3">Business</th><th className="p-3">Status</th><th className="p-3">Plan</th><th className="p-3">Subscription</th><th className="p-3">Action</th></tr></thead>
            <tbody>{businesses.map((business) => <tr key={business.id} className="border-t border-zinc-800">
              <td className="p-3"><div className="font-medium">{business.name}</div><div className="text-xs text-zinc-500">/{business.slug}</div></td>
              <td className="p-3 capitalize">{business.status}</td>
              <td className="p-3 capitalize">{business.subscription_plan}</td>
              <td className="p-3 capitalize">{business.subscription_status}</td>
              <td className="p-3">{business.status === 'suspended' ? <button onClick={() => setBusinessStatus(business.id, 'active')} className="text-emerald-400">Reactivate</button> : <button onClick={() => setBusinessStatus(business.id, 'suspended')} className="text-red-400">Suspend</button>}</td>
            </tr>)}</tbody>
          </table>
          {!businesses.length && <p className="p-5 text-center text-zinc-500">No businesses found.</p>}
        </div>
      )}
    </div>
  )
}
