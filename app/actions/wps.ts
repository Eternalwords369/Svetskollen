'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { assertUser } from '@/lib/auth'
import { dbError, guard } from '@/lib/action-utils'
import { createClient } from '@/lib/supabase/server'
import { parse, wpsSchema } from '@/lib/validation'
import type { ActionResult } from '@/lib/types'

type PgError = { code?: string; message: string }

function wpsError(error: PgError): ActionResult {
  if (error.code === '23505')
    return { ok: false, message: 'Det finns redan en WPS med samma referens', errors: { reference: 'Referensen används redan' } }
  return dbError(error)
}

function refresh() {
  revalidatePath('/settings/wps')
  revalidatePath('/projects', 'layout')
}

export async function createWps(input: unknown): Promise<ActionResult> {
  return guard(async () => {
    const user = await assertUser(['admin', 'supervisor'])
    const parsed = parse(wpsSchema, input)
    if (parsed.error) return parsed.error
    const db = await createClient()
    const { data, error } = await db
      .from('wps')
      .insert({ ...parsed.data, company_id: user.company_id, created_by: user.id })
      .select('id')
      .single()
    if (error) return wpsError(error)
    refresh()
    return { ok: true, id: data.id }
  })
}

// Intervallen i en WPS som redan används är låsta i databasen (wps_lock_guard).
export async function updateWps(id: unknown, input: unknown): Promise<ActionResult> {
  return guard(async () => {
    await assertUser(['admin', 'supervisor'])
    const wpsId = z.uuid().safeParse(id)
    if (!wpsId.success) return { ok: false, message: 'WPS:en hittades inte' }
    const parsed = parse(wpsSchema, input)
    if (parsed.error) return parsed.error
    const db = await createClient()
    const { data, error } = await db.from('wps').update(parsed.data).eq('id', wpsId.data).select('id')
    if (error) return wpsError(error)
    if (!data?.length) return { ok: false, message: 'WPS:en hittades inte' }
    refresh()
    return { ok: true, id: wpsId.data }
  })
}
