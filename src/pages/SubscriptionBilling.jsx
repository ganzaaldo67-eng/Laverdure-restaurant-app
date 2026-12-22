import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useBusiness } from '../context/BusinessContext'

const money = (amount) => amount == null ? 'Not configured' : new Intl.NumberFormat('en-RW', { style: 'currency', currency: 'RWF', maximumFractionDigits: 0 }).format(amount)

export default function SubscriptionBilling() {
  const { currentBusiness, businessId } = useBusiness()
  const [plans, setPlans] = useState([])
  const [attempts, setAttempts] = useState([])
  const [plan, setPlan] = useState('starter')
  const [interval, setInterval] = useState('monthly')
  const [provider, setProvider] = useState('mtn_momo')
  const [phone, setPhone] = useState('')
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let alive = true
    async function load() {
      if (!businessId) { setLoading(false); return }
      setLoading(true)
      const [planResult, attemptResult] = await Promise.all([
        supabase.from('business_subscription_plans').select('plan,monthly_amount_minor,yearly_amount_minor,currency,enabled').eq('enabled', true).order('plan'),
        supabase.from('subscription_payment_attempts').select('id,plan,billing_interval,provider,amount_minor,currency,status,created_at').eq('business_id', businessId).order('created_at', { ascending: false }).limit(5),
      ])
      if (!alive) return
      if (planResult.error) setError(planResult.error.message)
      else {
        setPlans(planResult.data || [])
        if (planResult.data?.length && !planResult.data.some(p => p.plan === plan)) setPlan(planResult.data[0].plan)
      }
      if (!attemptResult.error) setAttempts(attemptResult.data || [])
      setLoading(false)
    }
    load()
    return () => { alive = false }
  }, [businessId])

  const selectedPlan = useMemo(() => plans.find(p => p.plan === plan), [plans, plan])
  const amount = interval === 'monthly' ? selectedPlan?.monthly_amount_minor : selectedPlan?.yearly_amount_minor
  const canManage = ['owner', 'manager'].includes(currentBusiness?.membershipRole)

  async function beginPayment(event) {
    event.preventDefault()
    if (!businessId || !canManage) return
    setSubmitting(true); setError(''); setNotice('')
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('subscription-payments', {
        body: { business_id: businessId, plan, billing_interval: interval, provider, phone },
      })
      if (invokeError) throw invokeError
      if (data?.error) throw new Error(data.error)
      setNotice(data?.message || 'Payment request sent. Approve it on your phone, then wait for provider confirmation.')
      const { data: latest } = await supabase.from('subscription_payment_attempts')
        .select('id,plan,billing_interval,provider,amount_minor,currency,status,created_at')
        .eq('business_id', businessId).order('created_at', { ascending: false }).limit(5)
      setAttempts(latest || [])
    } catch (err) {
      setError(err.message || 'Could not start the payment.')
    } finally { setSubmitting(false) }
  }

  if (!currentBusiness) return <p className="text-zinc-400">Choose a business to view subscription billing.</p>
  return (
    <div className="max-w-3xl space-y-6 text-white">
      <header>
        <h1 className="text-2xl font-bold">Subscription & billing</h1>
        <p className="mt-1 text-sm text-zinc-400">Payments for {currentBusiness.name}. Restaurant customer orders are billed separately.</p>
      </header>
      {error && <div role="alert" className="rounded-lg border border-red-800 bg-red-950/40 p-3 text-sm text-red-300">{error}</div>}
      {notice && <div role="status" className="rounded-lg border border-emerald-800 bg-emerald-950/40 p-3 text-sm text-emerald-300">{notice}</div>}
      <section className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4"><div className="text-xs text-zinc-400">Current plan</div><div className="mt-1 text-lg font-semibold capitalize">{currentBusiness.subscription_plan || 'starter'}</div></div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4"><div className="text-xs text-zinc-400">Subscription status</div><div className="mt-1 text-lg font-semibold capitalize">{currentBusiness.subscription_status || 'trial'}</div><div className="text-xs text-zinc-400 mt-1">{currentBusiness.subscription_ends_at ? `Renews / ends ${new Date(currentBusiness.subscription_ends_at).toLocaleDateString()}` : 'No paid period recorded'}</div></div>
      </section>
      {!canManage ? <p className="text-sm text-zinc-400">Only business owners and managers can manage subscription payments.</p> : (
        <form onSubmit={beginPayment} className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <h2 className="font-semibold">Renew or change plan</h2>
          {loading ? <p className="text-sm text-zinc-400">Loading available plans…</p> : plans.length === 0 ? <p className="text-sm text-amber-300">Subscription prices have not been configured by the Laverdure platform administrator yet. Payments are disabled until approved RWF prices are published.</p> : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm">Plan
                  <select value={plan} onChange={e=>setPlan(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2">
                    {plans.map(p=><option key={p.plan} value={p.plan}>{p.plan[0].toUpperCase()+p.plan.slice(1)}</option>)}
                  </select>
                </label>
                <label className="text-sm">Billing interval
                  <select value={interval} onChange={e=>setInterval(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2">
                    <option value="monthly">Monthly</option><option value="yearly">Yearly</option>
                  </select>
                </label>
              </div>
              <div className="rounded-lg bg-zinc-800 p-3"><div className="text-xs text-zinc-400">Amount due</div><div className="text-2xl font-bold">{money(amount)}</div><div className="text-xs text-zinc-500">RWF · Price is read from Laverdure's server-controlled plan catalogue.</div></div>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Payment provider</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 ${provider==='mtn_momo'?'border-yellow-500 bg-yellow-950/20':'border-zinc-700'}`}><input type="radio" name="provider" checked={provider==='mtn_momo'} onChange={()=>setProvider('mtn_momo')}/> <span><span className="block font-semibold">MTN MoMo</span><span className="text-xs text-zinc-400">Mobile Money prompt</span></span></label>
                  <label className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 ${provider==='airtel_money'?'border-red-500 bg-red-950/20':'border-zinc-700'}`}><input type="radio" name="provider" checked={provider==='airtel_money'} onChange={()=>setProvider('airtel_money')}/> <span><span className="block font-semibold">Airtel Money</span><span className="text-xs text-zinc-400">Mobile Money prompt</span></span></label>
                </div>
              </fieldset>
              <label className="block text-sm">Rwanda mobile number
                <input required inputMode="tel" autoComplete="tel" placeholder="+2507XXXXXXXX" value={phone} onChange={e=>setPhone(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2"/>
              </label>
              <button disabled={submitting || !amount || amount <= 0} className="w-full rounded-lg bg-blue-600 px-4 py-3 font-semibold disabled:opacity-50">{submitting ? 'Sending payment request…' : `Continue with ${provider==='mtn_momo'?'MTN MoMo':'Airtel Money'}`}</button>
              <p className="text-xs text-zinc-500">A payment request is not proof of payment. Laverdure activates the plan only after checking the transaction directly with the provider.</p>
            </>
          )}
        </form>
      )}
      <section className="space-y-3">
        <h2 className="font-semibold">Recent payment attempts</h2>
        {attempts.length === 0 ? <p className="rounded-lg border border-zinc-800 p-4 text-sm text-zinc-400">No subscription payment attempts yet.</p> : attempts.map(item=><article key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-800 p-3 text-sm"><div><div className="font-medium capitalize">{item.plan} · {item.billing_interval}</div><div className="text-xs text-zinc-400">{item.provider==='mtn_momo'?'MTN MoMo':'Airtel Money'} · {new Date(item.created_at).toLocaleString()}</div></div><div className="text-right"><div className="font-semibold">{money(item.amount_minor)}</div><div className={`text-xs capitalize ${item.status==='paid'?'text-emerald-400':item.status==='failed'?'text-red-300':'text-amber-300'}`}>{item.status}</div></div></article>)}
      </section>
    </div>
  )
}
