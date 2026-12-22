import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useBusiness } from '../context/BusinessContext'

const ROLES = [
  'pending',
  'admin',
  'manager',
  'operations_manager',
  'room_manager',
  'reception',
  'accountant',
  'waiter',
  'kitchen',
  'gatekeeper',
  'cleaner',
]

export default function Team() {
  const [staff, setStaff] = useState([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('pending')
  const [signedFiles, setSignedFiles] = useState({})
  const { businessId } = useBusiness()
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState('staff')
  const [inviteUrl, setInviteUrl] = useState('')
  const [inviteBusy, setInviteBusy] = useState(false)
  const [invitations, setInvitations] = useState([])
  const [revokingInvite, setRevokingInvite] = useState('')

  useEffect(() => {
    setInviteUrl('')
    if (!businessId) {
      setStaff([])
      setLoading(false)
      return
    }
    load()
  }, [businessId])

  async function load() {
    if (!businessId) return
    setLoading(true)
    const { data: memberships, error: membershipError } = await supabase
      .from('business_memberships')
      .select('user_id, role, status')
      .eq('business_id', businessId)
    if (membershipError) { alert(membershipError.message); setLoading(false); return }
    const { data: inviteRows, error: inviteError } = await supabase
      .from('business_invitations')
      .select('id,email,role,status,expires_at,created_at')
      .eq('business_id', businessId)
      .order('created_at', { ascending: false })
    if (inviteError) alert(inviteError.message)
    setInvitations(inviteRows || [])
    const memberIds = (memberships || []).map((membership) => membership.user_id)
    const { data, error } = memberIds.length
      ? await supabase.from('profiles').select('*').in('id', memberIds).order('created_at', { ascending: false })
      : { data: [], error: null }

    if (error) alert(error.message)
    const membershipByUser = new Map((memberships || []).map((membership) => [membership.user_id, membership]))
    const rows = (data || []).map((profile) => ({
      ...profile,
      membership_role: membershipByUser.get(profile.id)?.role || 'staff',
      membership_status: membershipByUser.get(profile.id)?.status || 'suspended',
    }))
    setStaff(rows)
    const entries = await Promise.all(rows.flatMap(async (s) => {
      const [photo, idCard] = await Promise.all([
        s.photo_url ? supabase.storage.from('staff-photos').createSignedUrl(s.photo_url, 60 * 10) : Promise.resolve({ data: null }),
        s.id_card_url ? supabase.storage.from('staff-ids').createSignedUrl(s.id_card_url, 60 * 10) : Promise.resolve({ data: null }),
      ])
      return [[`${s.id}:photo`, photo.data?.signedUrl || ''], [`${s.id}:id`, idCard.data?.signedUrl || '']]
    }))
    setSignedFiles(Object.fromEntries(entries.flat()))
    setLoading(false)
  }

  async function updateStaff(id, patch) {
    const profilePatch = { ...patch }
    const membershipRole = profilePatch.membership_role
    const membershipStatus = profilePatch.membership_status
    delete profilePatch.membership_role
    delete profilePatch.membership_status
    if (membershipRole !== undefined || membershipStatus !== undefined) {
      const { error } = await supabase.rpc('update_business_member', {
        p_business_id: businessId, p_user_id: id,
        p_role: membershipRole ?? null, p_status: membershipStatus ?? null,
      })
      if (error) { alert(error.message); return }
    }
    if (Object.keys(profilePatch).length) {
      const { error } = await supabase.from('profiles').update(profilePatch).eq('id', id)
      if (error) { alert(error.message); return }
    }
    load()
  }

  async function sendInvite(event) {
    event.preventDefault()
    if (!businessId) return
    setInviteBusy(true)
    setInviteUrl('')
    try {
      const { data, error } = await supabase.rpc('create_business_invitation', { p_business_id: businessId, p_email: inviteEmail, p_role: inviteRole })
      if (error) throw error
      setInviteUrl(`${window.location.origin}/join?token=${encodeURIComponent(data)}`)
      setInviteEmail('')
    } catch (error) {
      alert(error.message || 'Could not create invitation')
    } finally {
      setInviteBusy(false)
    }
  }

  async function revokeInvite(id) {
    if (!window.confirm('Revoke this pending invitation?')) return
    setRevokingInvite(id)
    const { error } = await supabase.rpc('revoke_business_invitation', { p_invitation_id: id })
    if (error) alert(error.message)
    else await load()
    setRevokingInvite('')
  }

  const filtered = staff.filter((s) => {
    if (filter === 'all') return true
    if (filter === 'pending') return s.membership_status === 'invited' || s.status === 'pending' || s.role === 'pending'
    if (filter === 'active') return s.membership_status === 'active'
    return true
  })

  return (
    <div className="space-y-4 text-white">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Staff accounts</h2>
        <div className="flex gap-2">
          {[
            ['pending', 'Pending'],
            ['active', 'Active'],
            ['all', 'All'],
          ].map(([k, label]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                filter === k
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'border-zinc-700 text-zinc-400 hover:border-blue-500 hover:text-blue-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={sendInvite} className="rounded-xl border border-zinc-800 bg-zinc-900 p-4 space-y-3">
        <div><h3 className="font-semibold">Invite a team member</h3><p className="text-xs text-zinc-400 mt-1">The invitation is valid for seven days and can only be accepted by the invited email address.</p></div>
        <div className="grid sm:grid-cols-[1fr_150px_auto] gap-2">
          <input type="email" required value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="staff@example.com" className="rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm" />
          <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} className="rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm"><option value="staff">Staff</option><option value="manager">Manager</option></select>
          <button disabled={inviteBusy || !businessId} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold disabled:opacity-50">{inviteBusy ? 'Creating…' : 'Create invite'}</button>
        </div>
        {inviteUrl && <div className="rounded-lg bg-zinc-800 p-3 text-xs break-all"><div className="font-semibold mb-2">Share this invitation link with the invited person</div><div>{inviteUrl}</div><button type="button" onClick={() => navigator.clipboard.writeText(inviteUrl)} className="mt-2 text-blue-300 underline">Copy invitation link</button></div>}
      </form>

      <section className="rounded-xl border border-zinc-800 bg-zinc-900 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Business invitations</h3><span className="text-xs text-zinc-500">{invitations.length} total</span></div>
        {invitations.length === 0 ? <p className="text-sm text-zinc-500">No invitations created for this business.</p> : <div className="space-y-2">{invitations.map((invite) => { const expired = invite.status === 'pending' && new Date(invite.expires_at).getTime() <= Date.now(); const status = expired ? 'expired' : invite.status; return <div key={invite.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-zinc-800/70 p-3"><div className="min-w-0"><div className="text-sm font-medium break-all">{invite.email}</div><div className="text-xs text-zinc-400 capitalize">{invite.role} · {status} · expires {new Date(invite.expires_at).toLocaleDateString()}</div></div>{invite.status === 'pending' && !expired && <button type="button" disabled={revokingInvite === invite.id} onClick={() => revokeInvite(invite.id)} className="rounded-lg border border-red-900 px-3 py-1.5 text-xs text-red-300 disabled:opacity-50">{revokingInvite === invite.id ? 'Revoking…' : 'Revoke'}</button>}</div> })}</div>}
      </section>

      {loading ? (
        <p className="text-zinc-500">Loading...</p>
      ) : filtered.length === 0 ? (
        <p className="text-zinc-500 py-10 text-center">No staff in this filter</p>
      ) : (
        <div className="space-y-4">
          {filtered.map((s) => (
            <div key={s.id} className="bg-zinc-900 border border-zinc-800 rounded-xl p-4">
              <div className="flex flex-wrap gap-4">
                <div className="w-20 h-20 rounded-lg overflow-hidden bg-zinc-800 shrink-0">
                  {s.photo_url ? (
                    <img src={signedFiles[`${s.id}:photo`] || ''} alt={s.full_name} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-2xl">👤</div>
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-lg">{s.full_name || 'No name'}</div>
                  <div className="text-sm text-zinc-400">{s.email}</div>
                  <div className="text-sm text-zinc-400">Phone: {s.phone || '—'}</div>
                  <div className="text-sm text-zinc-400">
                    Emergency: {s.emergency_name || '—'} ({s.emergency_phone || '—'})
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2 text-[10px]">
                    <span className="px-2 py-0.5 rounded-full bg-zinc-800 capitalize">
                      staff role: {(s.role || '').replaceAll('_', ' ')}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-zinc-800 capitalize">
                      membership: {s.membership_role} · {s.membership_status}
                    </span>
                  </div>
                </div>

                <div className="w-28 h-20 rounded-lg overflow-hidden bg-zinc-800 shrink-0">
                  {s.id_card_url ? (
                    <a href={signedFiles[`${s.id}:id`] || '#'} target="_blank" rel="noreferrer">
                      <img src={signedFiles[`${s.id}:id`] || ''} alt="ID" className="w-full h-full object-cover" />
                    </a>
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-zinc-500">
                      No ID
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-end gap-3">
                <label className="text-xs text-zinc-400">
                  Set role
                  <select
                    className="mt-1 block px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700 text-sm"
                    value={s.membership_role || 'staff'}
                    onChange={(e) => updateStaff(s.id, { membership_role: e.target.value })}
                  >
                    {['staff', 'manager'].map((r) => (
                      <option key={r} value={r}>
                        {r.replaceAll('_', ' ')}
                      </option>
                    ))}
                  </select>
                </label>

                <button
                  onClick={() =>
                    updateStaff(s.id, { membership_status: 'active' })
                  }
                  className="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition"
                >
                  Activate
                </button>

                <button
                  onClick={() => updateStaff(s.id, { membership_status: 'suspended' })}
                  className="px-3 py-2 rounded-lg border border-zinc-700 text-sm hover:border-zinc-500"
                >
                  Disable
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}