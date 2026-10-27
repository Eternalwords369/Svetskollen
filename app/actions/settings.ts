'use server'

import { revalidatePath } from 'next/cache'
import { assertUser } from '@/lib/auth'
import { dbError, guard } from '@/lib/action-utils'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { formSettingsSchema, readFormSettings } from '@/lib/form-settings'
import {
  changePasswordSchema,
  companySchema,
  createUserSchema,
  parse,
  resetPasswordSchema,
  setUserActiveSchema,
  updateRoleSchema,
} from '@/lib/validation'
import type { ActionResult } from '@/lib/types'

export async function createUser(input: unknown): Promise<ActionResult> {
  return guard(async () => {
    const admin = await assertUser(['admin'])
    const parsed = parse(createUserSchema, input)
    if (parsed.error) return parsed.error
    const { email, password, full_name, role } = parsed.data

    const { data, error } = await createAdminClient().auth.admin.createUser({ email, password, email_confirm: true })
    if (error || !data.user) {
      const exists = error?.message.toLowerCase().includes('already')
      return {
        ok: false,
        message: exists ? 'E-postadressen används redan' : 'Kontot kunde inte skapas',
        errors: exists ? { email: 'E-postadressen används redan' } : undefined,
      }
    }

    // Profilen skrivs som inloggad admin så att RLS och audit_log gäller.
    const db = await createClient()
    const { error: profileError } = await db
      .from('users')
      .insert({ id: data.user.id, email, full_name, role, company_id: admin.company_id })
    if (profileError) {
      await createAdminClient().auth.admin.deleteUser(data.user.id)
      return dbError(profileError)
    }
    revalidatePath('/settings/users')
    return { ok: true, id: data.user.id }
  })
}

export async function updateRole(input: unknown): Promise<ActionResult> {
  return guard(async () => {
    const admin = await assertUser(['admin'])
    const parsed = parse(updateRoleSchema, input)
    if (parsed.error) return parsed.error
    if (parsed.data.user_id === admin.id) return { ok: false, message: 'Din egen roll ändras av en annan admin.' }
    const db = await createClient()
    const { error } = await db.from('users').update({ role: parsed.data.role }).eq('id', parsed.data.user_id)
    if (error) return dbError(error)
    revalidatePath('/settings/users')
    return { ok: true }
  })
}

// Avaktivering gäller direkt i databasen (RLS) och spärrar dessutom inloggning i Supabase Auth.
export async function setUserActive(input: unknown): Promise<ActionResult> {
  return guard(async () => {
    const admin = await assertUser(['admin'])
    const parsed = parse(setUserActiveSchema, input)
    if (parsed.error) return parsed.error
    const { user_id, active } = parsed.data
    if (user_id === admin.id) return { ok: false, message: 'Ditt eget konto avaktiveras av en annan admin.' }

    const db = await createClient()
    const { data, error } = await db
      .from('users')
      .update({ deactivated_at: active ? null : new Date().toISOString() })
      .eq('id', user_id)
      .select('id')
    if (error) return dbError(error)
    if (!data?.length) return { ok: false, message: 'Användaren hittades inte. Ladda om sidan.' }

    const { error: banError } = await createAdminClient().auth.admin.updateUserById(user_id, {
      ban_duration: active ? 'none' : '876000h',
    })
    revalidatePath('/settings/users')
    if (banError) {
      console.error(banError)
      return active
        ? { ok: false, message: 'Kontot är aktiverat men inloggningsspärren kunde inte tas bort. Försök igen.' }
        : { ok: false, message: 'Kontot är avaktiverat men inloggningen kunde inte spärras. Försök igen.' }
    }
    return { ok: true }
  })
}

export async function resetUserPassword(input: unknown): Promise<ActionResult> {
  return guard(async () => {
    const admin = await assertUser(['admin'])
    const parsed = parse(resetPasswordSchema, input)
    if (parsed.error) return parsed.error
    const { user_id, password } = parsed.data
    if (user_id === admin.id) return { ok: false, message: 'Byt ditt eget lösenord under Mitt konto.' }

    // RLS visar bara användare i adminens företag.
    const db = await createClient()
    const { data: target } = await db.from('users').select('id').eq('id', user_id).maybeSingle()
    if (!target) return { ok: false, message: 'Användaren hittades inte. Ladda om sidan.' }

    const { error } = await createAdminClient().auth.admin.updateUserById(user_id, { password })
    if (error) {
      console.error(error)
      return { ok: false, message: 'Lösenordet kunde inte bytas. Försök igen om en stund.', errors: { password: 'Välj ett annat lösenord' } }
    }
    return { ok: true }
  })
}

export async function changeOwnPassword(input: unknown): Promise<ActionResult> {
  return guard(async () => {
    await assertUser()
    const parsed = parse(changePasswordSchema, input)
    if (parsed.error) return parsed.error
    const db = await createClient()
    const { error } = await db.auth.updateUser({ password: parsed.data.password })
    if (error) {
      const same = error.code === 'same_password'
      return {
        ok: false,
        message: same ? 'Välj ett annat lösenord än det nuvarande' : 'Lösenordet kunde inte bytas. Försök igen om en stund.',
        errors: { password: same ? 'Samma som nuvarande lösenord' : 'Välj ett annat lösenord' },
      }
    }
    return { ok: true }
  })
}

export async function updateCompany(input: unknown): Promise<ActionResult> {
  return guard(async () => {
    const admin = await assertUser(['admin'])
    const parsed = parse(companySchema, input)
    if (parsed.error) return parsed.error
    const logo = parsed.data.logo_url
    if (logo && (!logo.startsWith(`${admin.company_id}/logo/`) || logo.includes('..') || !/\.(png|jpg)$/.test(logo)))
      return { ok: false, message: 'Logotypen kunde inte läsas. Ladda upp den igen som PNG eller JPG.' }
    const db = await createClient()
    const { error } = await db.from('companies').update(parsed.data).eq('id', admin.company_id)
    if (error) return dbError(error)
    revalidatePath('/', 'layout')
    return { ok: true }
  })
}

export async function updateFormSettings(input: unknown): Promise<ActionResult> {
  return guard(async () => {
    const admin = await assertUser(['admin'])
    const parsed = parse(formSettingsSchema, input)
    if (parsed.error) return parsed.error
    const db = await createClient()
    const { error } = await db
      .from('companies')
      .update({ form_settings: readFormSettings(parsed.data) })
      .eq('id', admin.company_id)
    if (error) return dbError(error)
    revalidatePath('/', 'layout')
    return { ok: true }
  })
}
