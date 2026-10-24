import 'server-only'
import { cache } from 'react'
import { redirect } from 'next/navigation'
import { createClient } from './supabase/server'
import type { AppUser, Role } from './types'

export const getCurrentUser = cache(async (): Promise<AppUser | null> => {
  const supabase = await createClient()
  const { data } = await supabase.auth.getUser()
  if (!data.user) return null
  const { data: profile } = await supabase
    .from('users')
    .select('id, email, full_name, role, company_id')
    .eq('id', data.user.id)
    .single()
  return profile as AppUser | null
})

// För sidor: skickar till inloggning eller dashboard vid saknad behörighet.
export async function requireUser(roles?: Role[]) {
  const user = await getCurrentUser()
  if (!user) redirect('/login')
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
