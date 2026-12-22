import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'Supabase configuration is missing. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment.'
  )
}

let parsedUrl
try {
  parsedUrl = new URL(supabaseUrl)
} catch {
  throw new Error('VITE_SUPABASE_URL must be a valid HTTPS Supabase project URL.')
}

if (
  parsedUrl.protocol !== 'https:' ||
  !parsedUrl.hostname.endsWith('.supabase.co') ||
  parsedUrl.pathname !== '/' ||
  parsedUrl.search ||
  parsedUrl.hash
) {
  throw new Error('VITE_SUPABASE_URL must be the project root URL, e.g. https://YOUR_PROJECT_REF.supabase.co.')
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey)
