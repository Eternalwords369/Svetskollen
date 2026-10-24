import 'server-only'
import { createClient } from '@supabase/supabase-js'

// Service role kringgår RLS. Används endast för att administrera auth-konton
// efter att anroparen verifierats som admin.
export function createAdminClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}
