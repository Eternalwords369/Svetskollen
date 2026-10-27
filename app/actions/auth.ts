'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { parse, loginSchema } from '@/lib/validation'
import type { ActionResult } from '@/lib/types'

export async function login(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const parsed = parse(loginSchema, Object.fromEntries(formData))
  if (parsed.error) return parsed.error
  const supabase = await createClient()
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data)
  if (error) {
    if (error.code === 'user_banned') return { ok: false, message: 'Kontot är avaktiverat. Kontakta din administratör.' }
    return { ok: false, message: 'E-postadressen eller lösenordet stämmer inte. Kontrollera och försök igen.' }
  }
  // RLS döljer profilen för avaktiverade konton.
  const { data: profile } = await supabase.from('users').select('id').eq('id', data.user.id).maybeSingle()
  if (!profile) {
    await supabase.auth.signOut()
    return { ok: false, message: 'Kontot är avaktiverat. Kontakta din administratör.' }
  }
  redirect('/dashboard')
}

export async function logout() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/login')
}
