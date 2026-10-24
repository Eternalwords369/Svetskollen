'use server'

import { revalidatePath } from 'next/cache'
import { assertUser } from '@/lib/auth'
import { dbError, guard } from '@/lib/action-utils'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { formSettingsSchema, readFormSettings } from '@/lib/form-settings'
import { companySchema, createUserSchema, parse, updateRoleSchema } from '@/lib/validation'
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
    if (parsed.data.user_id === admin.id) return { ok: false, message: 'Du kan inte ändra din egen roll' }
    const db = await createClient()
    const { error } = await db.from('users').update({ role: parsed.data.role }).eq('id', parsed.data.user_id)
    if (error) return dbError(error)
    revalidatePath('/settings/users')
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
      return { ok: false, message: 'Ogiltig logotyp – ladda upp igen' }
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
