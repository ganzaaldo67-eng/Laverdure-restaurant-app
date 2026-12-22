import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useBusiness } from '../context/BusinessContext'

const initialForm = {
  name: '',
  slug: '',
  contact_email: '',
  contact_phone: '',
  billing_interval: 'monthly',
}

export default function BusinessSettings() {
  const { businesses, currentBusiness, businessId, refreshBusinesses, switchBusiness } = useBusiness()
  const [form, setForm] = useState(initialForm)
  const [branding, setBranding] = useState(null)
  const [domain, setDomain] = useState('')
  const [domainToken, setDomainToken] = useState('')
  const [domainVerified, setDomainVerified] = useState(false)
  const [saving, setSaving] = useState(false)
  const [logoUploading, setLogoUploading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function createBusiness(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const { data, error: rpcError } = await supabase.rpc('create_business_for_current_user', {
        p_name: form.name,
        p_slug: form.slug,
        p_contact_email: form.contact_email || null,
        p_contact_phone: form.contact_phone || null,
        p_billing_interval: form.billing_interval,
      })
      if (rpcError) throw rpcError
      await refreshBusinesses()
      await switchBusiness(data)
      setNotice('Business created with a 14-day trial. You are now switched into its workspace.')
      setForm(initialForm)
    } catch (err) {
      setError(err.message || 'Could not create business.')
    } finally {
      setSaving(false)
    }
  }

  async function uploadLogo(event) {
    const file = event.target.files?.[0]
    if (!file || !businessId) return
    if (!['image/png','image/jpeg','image/webp','image/svg+xml'].includes(file.type)) {
      setError('Use a PNG, JPEG, WebP or SVG logo.')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Logo must be smaller than 5MB.')
      return
    }
    setLogoUploading(true)
    setError('')
    try {
      const extension = file.name.split('.').pop()?.toLowerCase() || 'png'
      const path = `${businessId}/logo-${crypto.randomUUID()}.${extension}`
      const { error: uploadError } = await supabase.storage.from('business-assets').upload(path, file, { upsert: false, contentType: file.type, cacheControl: '3600' })
      if (uploadError) throw uploadError
      const { data } = supabase.storage.from('business-assets').getPublicUrl(path)
      setBranding((value) => ({ ...value, logo_url: data.publicUrl }))
      setNotice('Logo uploaded. Save branding to publish it.')
    } catch (err) {
      setError(err.message || 'Could not upload logo.')
    } finally {
      setLogoUploading(false)
      event.target.value = ''
    }
  }

  async function saveBranding(event) {
    event.preventDefault()
    if (!currentBusiness) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const { error: rpcError } = await supabase.rpc('update_business_branding', {
        p_business_id: businessId,
        p_name: branding?.name ?? currentBusiness.name,
        p_logo_url: branding?.logo_url ?? currentBusiness.logo_url ?? '',
        p_primary_color: branding?.primary_color ?? currentBusiness.primary_color,
        p_accent_color: branding?.accent_color ?? currentBusiness.accent_color,
      })
      if (rpcError) throw rpcError
      await refreshBusinesses()
      setNotice('Business branding updated.')
      setBranding(null)
    } catch (err) {
      setError(err.message || 'Could not update branding.')
    } finally {
      setSaving(false)
    }
  }

  async function requestDomain(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    setDomainToken('')
    try {
      const { data, error: rpcError } = await supabase.rpc('request_business_domain', {
        p_business_id: businessId,
        p_hostname: domain,
      })
      if (rpcError) throw rpcError
      setDomainToken(data)
      setDomainVerified(false)
      setNotice('Add the TXT record below, then verify DNS ownership.')
    } catch (err) {
      setError(err.message || 'Could not request this domain.')
    } finally {
      setSaving(false)
    }
  }

  async function verifyDomain() {
    setSaving(true)
    setError('')
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('verify-business-domain', { body: { business_id: businessId, hostname: domain } })
      if (invokeError) throw invokeError
      if (data?.error) throw new Error(data.error)
      setDomainVerified(Boolean(data?.verified))
      setNotice(data?.hostingConfigured ? 'Domain verified and attached to the hosting project.' : 'DNS verified. Add this domain to the Vercel project before it can serve traffic.')
    } catch (err) {
      setError(err.message || 'Domain verification failed.')
    } finally {
      setSaving(false)
    }
  }

  const canManage = ['owner', 'manager'].includes(currentBusiness?.membershipRole)

  return (
    <div className="max-w-3xl space-y-6 text-white">
      <div>
        <h1 className="text-2xl font-bold">Business settings</h1>
        <p className="text-sm text-zinc-400 mt-1">Manage your business identity, branding, domain request and subscription overview.</p>
      </div>

      {error && <div role="alert" className="rounded-lg border border-red-800 bg-red-950/40 p-3 text-sm text-red-300">{error}</div>}
      {notice && <div role="status" className="rounded-lg border border-emerald-800 bg-emerald-950/40 p-3 text-sm text-emerald-300">{notice}</div>}

      {currentBusiness ? (
        <>
          <section className="rounded-xl border border-zinc-800 bg-zinc-900 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold text-lg">{currentBusiness.name}</h2>
                <p className="text-xs text-zinc-400">/{currentBusiness.slug} · {currentBusiness.membershipRole}</p>
              </div>
              <span className="rounded-full bg-emerald-950 px-3 py-1 text-xs text-emerald-300 capitalize">{currentBusiness.subscription_status || 'trial'}</span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-lg bg-zinc-800 p-3"><div className="text-zinc-400 text-xs">Plan</div><div className="font-medium capitalize">{currentBusiness.subscription_plan || 'starter'}</div></div>
              <div className="rounded-lg bg-zinc-800 p-3"><div className="text-zinc-400 text-xs">Billing</div><div className="font-medium capitalize">{currentBusiness.billing_interval || 'monthly'}</div></div>
              <div className="rounded-lg bg-zinc-800 p-3"><div className="text-zinc-400 text-xs">Trial ends</div><div className="font-medium">{currentBusiness.trial_ends_at ? new Date(currentBusiness.trial_ends_at).toLocaleDateString() : 'Not set'}</div></div>
              <div className="rounded-lg bg-zinc-800 p-3"><div className="text-zinc-400 text-xs">Members</div><div className="font-medium">{businesses.length ? 'Membership active' : '—'}</div></div>
            </div>
          </section>

          {canManage && (
            <>
              <form onSubmit={saveBranding} className="rounded-xl border border-zinc-800 bg-zinc-900 p-5 space-y-3">
                <h2 className="font-semibold">Branding</h2>
                <label className="block text-sm">Business name
                  <input className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2" value={branding?.name ?? currentBusiness.name} onChange={(e) => setBranding((v) => ({ ...v, name: e.target.value }))} required minLength={2} maxLength={100} />
                </label>
                <label className="block text-sm">Upload business logo
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="mt-1 w-full text-sm" onChange={uploadLogo} disabled={logoUploading} />
                  {logoUploading && <span className="text-xs text-blue-300">Uploading logo…</span>}
                  {(branding?.logo_url ?? currentBusiness.logo_url) && <img src={branding?.logo_url ?? currentBusiness.logo_url} alt="Business logo preview" className="mt-2 h-16 w-16 rounded-lg border border-zinc-700 bg-zinc-800 object-contain p-1" />}
                </label>
                <label className="block text-sm">Or use an existing logo URL
                  <input type="url" className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2" value={branding?.logo_url ?? currentBusiness.logo_url ?? ''} onChange={(e) => setBranding((v) => ({ ...v, logo_url: e.target.value }))} placeholder="https://..." />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-sm">Primary color
                    <input type="color" className="mt-1 h-10 w-full rounded bg-zinc-800" value={branding?.primary_color ?? currentBusiness.primary_color ?? '#0B3D2E'} onChange={(e) => setBranding((v) => ({ ...v, primary_color: e.target.value }))} />
                  </label>
                  <label className="block text-sm">Accent color
                    <input type="color" className="mt-1 h-10 w-full rounded bg-zinc-800" value={branding?.accent_color ?? currentBusiness.accent_color ?? '#E0B12B'} onChange={(e) => setBranding((v) => ({ ...v, accent_color: e.target.value }))} />
                  </label>
                </div>
                <button disabled={saving} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold disabled:opacity-50">{saving ? 'Saving…' : 'Save branding'}</button>
              </form>

              <form onSubmit={requestDomain} className="rounded-xl border border-zinc-800 bg-zinc-900 p-5 space-y-3">
                <h2 className="font-semibold">Custom domain</h2>
                <p className="text-xs text-zinc-400">Request a domain such as order.example.com. It will not route traffic until DNS ownership is independently verified and the domain is configured on the hosting platform.</p>
                <input className="w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="orders.example.com" required />
                <button disabled={saving} className="rounded-lg border border-zinc-600 px-4 py-2 text-sm disabled:opacity-50">{saving ? 'Submitting…' : 'Request domain'}</button>
                {domainToken && <div className="rounded-lg bg-zinc-800 p-3 text-xs break-all space-y-2"><div><div className="font-semibold mb-1">DNS TXT record name</div>_laverdure-verification.{domain}</div><div><div className="font-semibold mb-1">TXT record value</div>{domainToken}</div><button type="button" disabled={saving || domainVerified} onClick={verifyDomain} className="rounded-lg bg-emerald-700 px-3 py-2 text-white disabled:opacity-50">{domainVerified ? 'Domain verified' : saving ? 'Verifying…' : 'Verify DNS ownership'}</button></div>}
              </form>
            </>
          )}
        </>
      ) : (
        <form onSubmit={createBusiness} className="rounded-xl border border-zinc-800 bg-zinc-900 p-5 space-y-3">
          <h2 className="font-semibold">Create your business workspace</h2>
          <p className="text-sm text-zinc-400">Create a separate business tenant. You will become its owner. Your existing La Verdure access is unchanged.</p>
          <label className="block text-sm">Business name
            <input className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required minLength={2} maxLength={100} />
          </label>
          <label className="block text-sm">Public URL slug
            <input className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })} placeholder="my-business" required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={48} />
          </label>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block text-sm">Contact email
              <input type="email" className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2" value={form.contact_email} onChange={(e) => setForm({ ...form, contact_email: e.target.value })} />
            </label>
            <label className="block text-sm">Contact phone
              <input className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2" value={form.contact_phone} onChange={(e) => setForm({ ...form, contact_phone: e.target.value })} />
            </label>
          </div>
          <label className="block text-sm">Billing interval
            <select className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2" value={form.billing_interval} onChange={(e) => setForm({ ...form, billing_interval: e.target.value })}>
              <option value="monthly">Monthly</option><option value="yearly">Yearly</option>
            </select>
          </label>
          <button disabled={saving} className="w-full rounded-lg bg-blue-600 px-4 py-3 font-semibold disabled:opacity-50">{saving ? 'Creating…' : 'Create business'}</button>
        </form>
      )}
    </div>
  )
}
