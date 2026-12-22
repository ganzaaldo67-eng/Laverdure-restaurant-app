import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'

export default function Register() {
  const navigate = useNavigate()
  const [form, setForm] = useState({
    full_name: '',
    phone: '',
    email: '',
    password: '',
    emergency_name: '',
    emergency_phone: '',
  })
  const [idCard, setIdCard] = useState(null)
  const [photo, setPhoto] = useState(null)
  const [idPreview, setIdPreview] = useState('')
  const [photoPreview, setPhotoPreview] = useState('')
  const [loading, setLoading] = useState(false)
  const [isCompleting, setIsCompleting] = useState(() => new URLSearchParams(window.location.search).get('complete') === '1')

  useEffect(() => {
    let active = true
    async function loadPendingAccount() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user || !active) return
      const { data: profile, error } = await supabase
        .from('profiles')
        .select('id, full_name, phone, email, emergency_name, emergency_phone, role, status')
        .eq('id', user.id)
        .maybeSingle()
      if (!active || error || !profile) return
      if (profile.status === 'pending' || profile.role === 'pending') {
        setIsCompleting(true)
        setForm((current) => ({
          ...current,
          full_name: profile.full_name || current.full_name,
          phone: profile.phone || current.phone,
          email: profile.email || user.email || current.email,
          emergency_name: profile.emergency_name || current.emergency_name,
          emergency_phone: profile.emergency_phone || current.emergency_phone,
        }))
      }
    }
    loadPendingAccount()
    return () => { active = false }
  }, [])

  function onFile(e, type) {
    const file = e.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) {
      alert('Please choose an image')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      alert('Image must be under 5MB')
      return
    }
    const url = URL.createObjectURL(file)
    if (type === 'id') {
      setIdCard(file)
      setIdPreview(url)
    } else {
      setPhoto(file)
      setPhotoPreview(url)
    }
  }

  async function uploadFile(bucket, userId, file, prefix) {
    const ext = file.name.split('.').pop() || 'jpg'
    const safeExt = /^[a-z0-9]{1,8}$/i.test(ext) ? ext.toLowerCase() : 'jpg'
    const path = `${userId}/${prefix}-${crypto.randomUUID()}.${safeExt}`
    const { error } = await supabase.storage.from(bucket).upload(path, file, {
      upsert: false,
      contentType: file.type,
    })
    if (error) throw error
    // Store the private object path, never a public URL.
    return path
  }

  async function handleSubmit(e) {
    e.preventDefault()
    const {
      full_name, phone, email, password, emergency_name, emergency_phone,
    } = form

    if (!full_name.trim() || !phone.trim() || (!isCompleting && (!email.trim() || !password))) {
      alert('Please fill name, phone, email and password')
      return
    }
    if (!isCompleting && password.length < 6) {
      alert('Password must be at least 6 characters')
      return
    }
    if (!isCompleting && (!idCard || !photo)) {
      alert('Please upload ID card and face photo')
      return
    }
    if (isCompleting && (!idCard || !photo)) {
      alert('Please upload both documents to finish registration')
      return
    }
    if (!emergency_name.trim() || !emergency_phone.trim()) {
      alert('Please fill emergency contact')
      return
    }

    setLoading(true)
    try {
      if (isCompleting) {
        const { data: { user }, error: userError } = await supabase.auth.getUser()
        if (userError || !user) throw new Error('Please sign in again to complete document upload.')
        const id_card_url = await uploadFile('staff-ids', user.id, idCard, 'id')
        const photo_url = await uploadFile('staff-photos', user.id, photo, 'face')
        const { error: updateError } = await supabase.from('profiles').update({
          full_name: full_name.trim(),
          phone: phone.trim(),
          emergency_name: emergency_name.trim(),
          emergency_phone: emergency_phone.trim(),
          id_card_url,
          photo_url,
        }).eq('id', user.id)
        if (updateError) throw updateError
        alert('Documents submitted. Your account remains pending until a manager approves it.')
        await supabase.auth.signOut()
        navigate('/login')
        return
      }

      // Create the account with contact metadata only; role/status are assigned by the database trigger.
      const { data: signData, error: signError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: full_name.trim(),
            phone: phone.trim(),
            emergency_name: emergency_name.trim(),
            emergency_phone: emergency_phone.trim(),
          },
        },
      })
      if (signError) throw signError
      const user = signData.user
      if (!user) throw new Error('Signup failed. Check email confirmation settings.')

      // Email confirmation returns a user without a session. Defer private uploads
      // until the verified user signs in; never try an unauthenticated storage upload.
      if (!signData.session) {
        alert('Account created. Verify your email, then sign in to upload your ID card and photo. Your account will remain pending until approved.')
        navigate('/login')
        return
      }

      const id_card_url = await uploadFile('staff-ids', user.id, idCard, 'id')
      const photo_url = await uploadFile('staff-photos', user.id, photo, 'face')

      const { error: profileError } = await supabase.from('profiles').update({
        id: user.id,
        email: email.trim(),
        full_name: full_name.trim(),
        phone: phone.trim(),
        emergency_name: emergency_name.trim(),
        emergency_phone: emergency_phone.trim(),
        id_card_url,
        photo_url,
      }).eq('id', user.id)
      if (profileError) throw profileError

      alert('Account created. Wait for admin/manager to approve and set your role.')
      await supabase.auth.signOut()
      navigate('/login')
    } catch (err) {
      alert(err.message || 'Registration failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-white flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg bg-zinc-900 border border-zinc-800 rounded-2xl p-6 space-y-4"
      >
        <div>
          <h1 className="text-2xl font-bold">{isCompleting ? 'Complete Staff Registration' : 'Staff Registration'}</h1>
          <p className="text-sm text-zinc-400 mt-1">
            {isCompleting ? 'Upload your documents. Your account stays pending until a manager approves it.' : 'Create your account. Admin will set your role after review.'}
          </p>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <label className="text-sm block">
            Full name *
            <input
              className="mt-1 w-full px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700"
              value={form.full_name}
              onChange={(e) => setForm({ ...form, full_name: e.target.value })}
            />
          </label>
          <label className="text-sm block">
            Telephone *
            <input
              className="mt-1 w-full px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </label>
        </div>

        <label className="text-sm block">
          Email * (used to login)
          <input
            type="email"
            required
            disabled={isCompleting}
            className="mt-1 w-full px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
        </label>

        <label className="text-sm block">
          Password *
          <input
            type="password"
            required={!isCompleting}
            disabled={isCompleting}
            className="mt-1 w-full px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
        </label>

        <div className="grid sm:grid-cols-2 gap-3">
          <label className="text-sm block">
            Emergency contact name *
            <input
              className="mt-1 w-full px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700"
              value={form.emergency_name}
              onChange={(e) => setForm({ ...form, emergency_name: e.target.value })}
            />
          </label>
          <label className="text-sm block">
            Emergency phone *
            <input
              className="mt-1 w-full px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700"
              value={form.emergency_phone}
              onChange={(e) => setForm({ ...form, emergency_phone: e.target.value })}
            />
          </label>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <label className="text-sm block">
            ID card (upload / camera) *
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="mt-1 w-full text-sm"
              onChange={(e) => onFile(e, 'id')}
            />
            {idPreview && (
              <img src={idPreview} alt="ID preview" className="mt-2 h-28 w-full object-cover rounded-lg border border-zinc-700" />
            )}
          </label>

          <label className="text-sm block">
            Face photo *
            <input
              type="file"
              accept="image/*"
              capture="user"
              className="mt-1 w-full text-sm"
              onChange={(e) => onFile(e, 'photo')}
            />
            {photoPreview && (
              <img src={photoPreview} alt="Face preview" className="mt-2 h-28 w-full object-cover rounded-lg border border-zinc-700" />
            )}
          </label>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold disabled:opacity-50 transition"
        >
          {loading ? 'Saving...' : isCompleting ? 'Submit documents' : 'Create staff account'}
        </button>

        <p className="text-center text-sm text-zinc-400">
          Already registered? <Link to="/login" className="text-emerald-400 underline">Login</Link>
        </p>
      </form>
    </div>
  )
}