import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useBusiness } from '../context/BusinessContext'

const emptyForm = { name: '', code: '', address: '', phone: '' }

export default function BusinessBranches() {
  const { businessId, currentBusiness } = useBusiness()
  const [branches, setBranches] = useState([])
  const [form, setForm] = useState(emptyForm)
  const [editingId, setEditingId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    if (!businessId) { setBranches([]); setLoading(false); return }
    setLoading(true)
    const { data, error: queryError } = await supabase
      .from('business_branches')
      .select('id,business_id,name,code,address,phone,is_active,created_at')
      .eq('business_id', businessId)
      .order('name', { ascending: true })
    if (queryError) setError(queryError.message)
    else { setBranches(data || []); setError('') }
    setLoading(false)
  }, [businessId])

  useEffect(() => { load() }, [load])

  function edit(branch) {
    setEditingId(branch.id)
    setForm({ name: branch.name || '', code: branch.code || '', address: branch.address || '', phone: branch.phone || '' })
    setNotice('')
    setError('')
  }

  function reset() { setEditingId(null); setForm(emptyForm) }

  async function save(event) {
    event.preventDefault()
    if (!businessId) return
    setSaving(true); setError(''); setNotice('')
    const values = {
      name: form.name.trim(),
      code: form.code.trim() || null,
      address: form.address.trim() || null,
      phone: form.phone.trim() || null,
    }
    const query = editingId
      ? supabase.from('business_branches').update(values).eq('id', editingId).eq('business_id', businessId)
      : supabase.from('business_branches').insert({ ...values, business_id: businessId })
    const { error: saveError } = await query
    if (saveError) setError(saveError.message)
    else { setNotice(editingId ? 'Branch updated.' : 'Branch created.'); reset(); await load() }
    setSaving(false)
  }

  async function toggle(branch) {
    setError(''); setNotice('')
    const { error: updateError } = await supabase.from('business_branches')
      .update({ is_active: !branch.is_active }).eq('id', branch.id).eq('business_id', businessId)
    if (updateError) setError(updateError.message)
    else { setNotice(branch.is_active ? 'Branch deactivated.' : 'Branch activated.'); await load() }
  }

  if (!currentBusiness) return <p className="text-zinc-400">Choose a business to manage its branches.</p>

  return (
    <div className="max-w-4xl space-y-6 text-white">
      <header><h1 className="text-2xl font-bold">Branches & locations</h1><p className="mt-1 text-sm text-zinc-400">Manage physical locations belonging to {currentBusiness.name}.</p></header>
      {error && <div role="alert" className="rounded-lg border border-red-800 bg-red-950/40 p-3 text-sm text-red-300">{error}</div>}
      {notice && <div role="status" className="rounded-lg border border-emerald-800 bg-emerald-950/40 p-3 text-sm text-emerald-300">{notice}</div>}
      <form onSubmit={save} className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900 p-5">
        <h2 className="font-semibold">{editingId ? 'Edit branch' : 'Add a branch'}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">Branch name<input required minLength={2} maxLength={100} value={form.name} onChange={e=>setForm(v=>({...v,name:e.target.value}))} className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2"/></label>
          <label className="text-sm">Branch code (optional)<input maxLength={30} value={form.code} onChange={e=>setForm(v=>({...v,code:e.target.value}))} className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2"/></label>
          <label className="text-sm">Address<input maxLength={200} value={form.address} onChange={e=>setForm(v=>({...v,address:e.target.value}))} className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2"/></label>
          <label className="text-sm">Phone<input type="tel" maxLength={40} value={form.phone} onChange={e=>setForm(v=>({...v,phone:e.target.value}))} className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2"/></label>
        </div>
        <div className="flex gap-2"><button disabled={saving} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold disabled:opacity-50">{saving ? 'Saving…' : editingId ? 'Save changes' : 'Create branch'}</button>{editingId && <button type="button" onClick={reset} className="rounded-lg border border-zinc-700 px-4 py-2 text-sm">Cancel</button>}</div>
      </form>
      <section className="space-y-3">
        <h2 className="font-semibold">Locations</h2>
        {loading ? <p className="text-sm text-zinc-400">Loading branches…</p> : branches.length === 0 ? <p className="rounded-xl border border-zinc-800 p-5 text-sm text-zinc-400">No branches added yet.</p> : branches.map(branch=><article key={branch.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900 p-4">
          <div className="min-w-0"><div className="font-semibold">{branch.name} <span className={branch.is_active?'text-emerald-400':'text-zinc-500'}>· {branch.is_active?'Active':'Inactive'}</span></div><div className="text-xs text-zinc-400">{branch.code || 'No code'} · {branch.address || 'No address'} · {branch.phone || 'No phone'}</div></div>
          <div className="flex gap-3 text-sm"><button onClick={()=>edit(branch)} className="text-blue-300">Edit</button><button onClick={()=>toggle(branch)} className={branch.is_active?'text-red-300':'text-emerald-300'}>{branch.is_active?'Deactivate':'Activate'}</button></div>
        </article>)}
      </section>
      <p className="text-xs text-zinc-500">This release manages branch records only. Branch-level order, inventory, staff assignment and reporting attribution must be completed before using branches for operational separation.</p>
    </div>
  )
}