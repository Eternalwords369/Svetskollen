'use server'

import { revalidatePath } from 'next/cache'
import { assertUser } from '@/lib/auth'
import { dbError, guard, insertSignature } from '@/lib/action-utils'
import { canUpdateRecord, materialStatusesFor, nextDeviationStatuses, weldStatusesFor } from '@/lib/permissions'
import { getFormSettings } from '@/lib/data'
import { checkAgainstWps, heatInput } from '@/lib/heat-input'
import { missingRequired, type FormKey } from '@/lib/form-settings'
import { createClient } from '@/lib/supabase/server'
import {
  deviationSchema,
  deviationStatusSchema,
  materialSchema,
  parse,
  photosBelongTo,
  reviewSchema,
  signatureBelongsTo,
  weldReportSchema,
} from '@/lib/validation'
import type { ActionResult, AppUser, Deviation, Wps } from '@/lib/types'

const badFiles: ActionResult = { ok: false, message: 'Ogiltig bild eller signatur – ladda upp igen' }

function refresh(projectId: string) {
  revalidatePath(`/projects/${projectId}`)
  revalidatePath('/dashboard')
}

// Företagets egna krav utöver specifikationens obligatoriska fält.
async function companyRequirements(
  db: Awaited<ReturnType<typeof createClient>>,
  user: AppUser,
  form: FormKey,
  data: Record<string, unknown>,
): Promise<ActionResult | null> {
  const errors = missingRequired(form, data, await getFormSettings(db, user.company_id))
  return Object.keys(errors).length ? { ok: false, message: 'Kontrollera de markerade fälten', errors } : null
}

function filesOk(user: AppUser, projectId: string, photos: string[], signature: string | null) {
  return photosBelongTo(photos, user.company_id, projectId) && signatureBelongsTo(signature, user.company_id)
}

export async function createMaterial(input: unknown): Promise<ActionResult> {
  return guard(async () => {
    const user = await assertUser()
    const parsed = parse(materialSchema, input)
    if (parsed.error) return parsed.error
    const { signature_path, ...row } = parsed.data
    if (!materialStatusesFor(user.role).includes(row.status))
      return { ok: false, message: 'Du kan inte sätta den statusen', errors: { status: 'Ej tillåten status' } }
    if (!filesOk(user, row.project_id, row.photo_urls, signature_path)) return badFiles

    const db = await createClient()
    const invalid = await companyRequirements(db, user, 'material', row)
    if (invalid) return invalid
    const { data, error } = await db.from('materials').insert({ ...row, created_by: user.id }).select('id').single()
    if (error) return dbError(error)
    if (signature_path) {
      const sigError = await insertSignature(db, 'material', data.id, signature_path)
      if (sigError) return dbError(sigError)
    }
    refresh(row.project_id)
    return { ok: true, id: data.id }
  })
}

export async function createWeldReport(input: unknown): Promise<ActionResult> {
  return guard(async () => {
    const user = await assertUser()
    const parsed = parse(weldReportSchema, input)
    if (parsed.error) return parsed.error
    const { signature_path, ...row } = parsed.data
    if (!weldStatusesFor(user.role).includes(row.status))
      return { ok: false, message: 'Du kan inte sätta den statusen', errors: { status: 'Ej tillåten status' } }
    if (!filesOk(user, row.project_id, row.photo_urls, signature_path)) return badFiles

    const db = await createClient()
    const invalid = await companyRequirements(db, user, 'weld_report', row)
    if (invalid) return invalid

    // WPS:en läses via RLS, så bara företagets egna syns.
    let wps: Wps | null = null
    if (row.wps_id) {
      const { data } = await db.from('wps').select('*').eq('id', row.wps_id).maybeSingle()
      if (!data?.active) return { ok: false, message: 'Kontrollera de markerade fälten', errors: { wps_id: 'Välj en aktiv WPS' } }
      wps = data as Wps
    }
    // Sträckenergin räknas alltid här (och igen i databasen), aldrig från klienten.
    const heat_input_kj_mm = heatInput(row, wps?.welding_method)
    const { data, error } = await db
      .from('weld_reports')
      .insert({ ...row, wps_reference: wps?.reference ?? row.wps_reference, heat_input_kj_mm, created_by: user.id })
      .select('id')
      .single()
    if (error) return dbError(error)
    if (signature_path) {
      const sigError = await insertSignature(db, 'weld_report', data.id, signature_path)
      if (sigError) return dbError(sigError)
    }
    refresh(row.project_id)
    return { ok: true, id: data.id, warnings: wps ? checkAgainstWps({ ...row, heat_input_kj_mm }, wps) : [] }
  })
}

export async function createDeviation(input: unknown): Promise<ActionResult> {
  return guard(async () => {
    const user = await assertUser()
    const parsed = parse(deviationSchema, input)
    if (parsed.error) return parsed.error
    const row = parsed.data
    if (!filesOk(user, row.project_id, row.photo_urls, null)) return badFiles

    const db = await createClient()
    const invalid = await companyRequirements(db, user, 'deviation', row)
    if (invalid) return invalid
    const { data, error } = await db
      .from('deviations')
      .insert({ ...row, status: 'open', created_by: user.id })
      .select('id')
      .single()
    if (error) return dbError(error)
    refresh(row.project_id)
    return { ok: true, id: data.id }
  })
}

// Arbetsledarens granskning av material/svetsprotokoll.
export async function reviewRecord(input: unknown): Promise<ActionResult> {
  return guard(async () => {
    const user = await assertUser(['admin', 'supervisor'])
    const parsed = parse(reviewSchema, input)
    if (parsed.error) return parsed.error
    const { record_type, record_id, status, notes, signature_path } = parsed.data
    if (!signatureBelongsTo(signature_path, user.company_id)) return badFiles
    if (record_type === 'material' && status === 'rework')
      return { ok: false, message: 'Material kan inte sättas till omarbetning' }

    const db = await createClient()
    const table = record_type === 'material' ? 'materials' : 'weld_reports'
    const { data: current } = await db.from(table).select('id, project_id, notes').eq('id', record_id).single()
    if (!current) return { ok: false, message: 'Posten hittades inte' }

    // Signera först: en signatur utan statusbyte är ofarlig, ett godkännande utan signatur är det inte.
    if (signature_path) {
      const sigError = await insertSignature(db, record_type, record_id, signature_path)
      if (sigError) return dbError(sigError)
    }
    const mergedNotes = notes ? [current.notes, notes].filter(Boolean).join('\n') : current.notes
    const { error } = await db.from(table).update({ status, notes: mergedNotes }).eq('id', record_id)
    if (error) return dbError(error)
    refresh(current.project_id)
    return { ok: true }
  })
}

export async function updateDeviationStatus(input: unknown): Promise<ActionResult> {
  return guard(async () => {
    const user = await assertUser()
    const parsed = parse(deviationStatusSchema, input)
    if (parsed.error) return parsed.error
    const { id, status, action, responsible_user_id, signature_path } = parsed.data
    if (!signatureBelongsTo(signature_path, user.company_id)) return badFiles

    const db = await createClient()
    const { data } = await db.from('deviations').select('*').eq('id', id).single()
    const deviation = data as Deviation | null
    if (!deviation) return { ok: false, message: 'Avvikelsen hittades inte' }
    if (!canUpdateRecord(user, deviation, 'deviation')) return { ok: false, message: 'Du saknar behörighet för detta' }
    if (!nextDeviationStatuses(deviation.status, user.role).includes(status))
      return { ok: false, message: 'Statusbytet är inte tillåtet', errors: { status: 'Ej tillåten status' } }

    if (signature_path) {
      const sigError = await insertSignature(db, 'deviation', id, signature_path)
      if (sigError) return dbError(sigError)
    }
    const { error } = await db
      .from('deviations')
      .update({
        status,
        action: action ?? deviation.action,
        responsible_user_id: responsible_user_id ?? deviation.responsible_user_id,
      })
      .eq('id', id)
    if (error) return dbError(error)
    refresh(deviation.project_id)
    return { ok: true }
  })
}
