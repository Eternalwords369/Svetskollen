'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { parse, loginSchema } from '@/lib/validation'
import type { ActionResult } from '@/lib/types'

export async function login(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const parsed = parse(loginSchema, Object.fromEntries(formData))
  if (parsed.error) return parsed.error
  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword(parsed.data)
  if (error) return { ok: false, message: 'Fel e-postadress eller lösenord' }
  redirect('/dashboard')
}

export async function logout() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/login')
}
