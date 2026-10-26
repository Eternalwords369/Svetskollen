import 'server-only'
import { cache } from 'react'
import { redirect } from 'next/navigation'
import { createClient } from './supabase/server'
import type { AppUser, Role } from './types'

// signedIn utan user betyder att kontot är avaktiverat: RLS döljer då profilen.
const getAuth = cache(async (): Promise<{ signedIn: boolean; user: AppUser | null }> => {
  const supabase = await createClient()
  const { data } = await supabase.auth.getUser()
  if (!data.user) return { signedIn: false, user: null }
  const { data: profile } = await supabase
    .from('users')
    .select('id, email, full_name, role, company_id')
    .eq('id', data.user.id)
    .maybeSingle()
  return { signedIn: true, user: profile as AppUser | null }
})

export const getCurrentUser = async () => (await getAuth()).user

// För sidor: skickar till inloggning eller dashboard vid saknad behörighet.
export async function requireUser(roles?: Role[]) {
  const { signedIn, user } = await getAuth()
  if (!user) redirect(signedIn ? '/login?inaktiv=1' : '/login')
  if (roles && !roles.includes(user.role)) redirect('/dashboard')
  return user
}

export class AuthError extends Error {}

// För server actions och route handlers: kastar i stället för att omdirigera.
export async function assertUser(roles?: Role[]) {
  const user = await getCurrentUser()
  if (!user) throw new AuthError('Du är inte inloggad')
  if (roles && !roles.includes(user.role)) throw new AuthError('Du saknar behörighet för detta')
  return user
}
