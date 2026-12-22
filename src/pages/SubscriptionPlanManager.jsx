import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const format = (value) => value == null ? '—' : new Intl.NumberFormat('en-RW').format(value)

export default function SubscriptionPlanManager() {
  const [plans, setPlans] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function load() {
    setLoading(true)
    const { data, error: queryError } = await supabase.from('business_subscription_plans')
      .select('plan,monthly_amount_minor,yearly_amount_minor,currency,enabled').order('plan')
    if (queryError) setError(queryError.message)
    else setPlans(data || [])
    setLoading(false)
  }
  useEffect(() => { load() }, [])

  function change(plan, field, value) {
    setPlans(rows => rows.map(row => row.plan === plan ? { ...row, [field]: value } : row))
  }

  async function save(plan) {
    setSaving(plan); setError(''); setNotice('')
    const row = plans.find(item => item.plan === plan)
    const monthly = row.monthly_amount_minor === '' || row.monthly_amount_minor == null ? null : Number(row.monthly_amount_minor)
    const yearly = row.yearly_amount_minor === '' || row.yearly_amount_minor == null ? null : Number(row.yearly_amount_minor)
    if ((monthly != null && (!Number.isSafeInteger(monthly) || monthly <= 0)) ||
        (yearly != null && (!Number.isSafeInteger(yearly) || yearly <= 0))) {
      setError('Enter positive whole-number RWF prices.')
      setSaving('')
      return
    }
    if (row.enabled && (!monthly || !yearly)) {
      setError('Set both monthly and yearly prices before enabling a plan.')
      setSaving('')
      return
    }
    const { data: auth } = await supabase.auth.getUser()
    const { error: saveError } = await supabase.from('business_subscription_plans').update({
      monthly_amount_minor: monthly,
      yearly_amount_minor: yearly,
      enabled: Boolean(row.enabled),
      updated_by: auth.user?.id || null,
      updated_at: new Date().toISOString(),
    }).eq('plan', plan)
    if (saveError) setError(saveError.message)
    else setNotice(`${plan[0].toUpperCase()+plan.slice(1)} pricing saved.`)
    setSaving('')
    if (!saveError) await load()
  }

  return (
    <section className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900 p-5">
      <div><h2 className="text-lg font-semibold">Subscription plan pricing</h2><p className="mt-1 text-xs text-zinc-400">Set the official RWF prices. Customer payment is disabled until both intervals are configured and the plan is enabled.</p></div>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      {notice && <p role="status" className="text-sm text-emerald-300">{notice}</p>}
      {loading ? <p className="text-sm text-zinc-400">Loading pricing…</p> : plans.map(row => (
        <div key={row.plan} className="grid gap-3 rounded-lg border border-zinc-800 p-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
          <div><div className="font-semibold capitalize">{row.plan}</div><div className="text-xs text-zinc-500">Current: {format(row.monthly_amount_minor)} / month · {format(row.yearly_amount_minor)} / year</div></div>
          <label className="text-xs text-zinc-400">Monthly (RWF)<input type="number" min="1" step="1" value={row.monthly_amount_minor ?? ''} onChange={e=>change(row.plan,'monthly_amount_minor',e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-white"/></label>
          <label className="text-xs text-zinc-400">Yearly (RWF)<input type="number" min="1" step="1" value={row.yearly_amount_minor ?? ''} onChange={e=>change(row.plan,'yearly_amount_minor',e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-white"/></label>
          <div className="flex items-center gap-3"><label className="flex items-center gap-2 text-xs text-zinc-300"><input type="checkbox" checked={Boolean(row.enabled)} onChange={e=>change(row.plan,'enabled',e.target.checked)}/> Enabled</label><button onClick={()=>save(row.plan)} disabled={saving===row.plan} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold disabled:opacity-50">{saving===row.plan?'Saving…':'Save'}</button></div>
        </div>
      ))}
    </section>
  )
}
