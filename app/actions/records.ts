'use server'

import { revalidatePath } from 'next/cache'
import { assertUser } from '@/lib/auth'
import { dbError, guard, ipHash } from '@/lib/action-utils'
import { canUpdateRecord, materialStatusesFor, nextDeviationStatuses, weldStatusesFor } from '@/lib/permissions'
import { getFormSettings } from '@/lib/data'
import { checkAgainstWps, heatInput } from '@/lib/heat-input'
import { missingRequired, type FormKey } from '@/lib/form-settings'
import { evaluateFireWatchReadiness, isPermitReadyForApproval, verifyHotWorkCertificate } from '@/lib/hot-work'
import { createClient } from '@/lib/supabase/server'
import {
  deviationSchema,
  deviationStatusSchema,
  hotWorkFireWatchSchema,
  hotWorkPermitSchema,
  hotWorkRevokeSchema,
  hotWorkStartFireWatchSchema,
  materialSchema,
  parse,
  photosBelongTo,
  reviewSchema,
  signatureBelongsTo,
  weldReportSchema,
} from '@/lib/validation'
import type { ActionResult, AppUser, Deviation, Wps } from '@/lib/types'

const badFiles: ActionResult = { ok: false, message: 'En bild eller signatur kunde inte läsas. Ladda upp den igen.' }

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

// Databasen godkänner bara med signatur i samma transaktion, via review_inspection_atomic.
async function review(
  db: Awaited<ReturnType<typeof createClient>>,
  recordType: 'material' | 'weld_report',
  recordId: string,
  status: string,
  notes: string | null,
  signaturePath: string | null,
) {
  const { error } = await db.rpc('review_inspection_atomic', {
    p_record_type: recordType,
    p_record_id: recordId,
    p_status: status,
    p_notes: notes,
    p_signature_image_url: signaturePath,
    p_ip_hash: signaturePath ? await ipHash() : null,
  })
  return error
}

export async function createMaterial(input: unknown): Promise<ActionResult> {
  return guard(async () => {
    const user = await assertUser()
    const parsed = parse(materialSchema, input)
    if (parsed.error) return parsed.error
    const { signature_path, ...row } = parsed.data

    if (!materialStatusesFor(user.role).includes(row.status))
      return { ok: false, message: 'Din roll kan inte sätta den statusen. Be en arbetsledare granska posten.', errors: { status: 'Ej tillåten status' } }
    if (!filesOk(user, row.project_id, row.photo_urls, signature_path)) return badFiles

    const db = await createClient()
    const invalid = await companyRequirements(db, user, 'material', row)
    if (invalid) return invalid

    // En ny post sparas alltid ogranskad; ett godkännande görs sedan med signatur.
    const approve = row.status === 'approved'
    const { data, error } = await db
      .from('materials')
      .insert({ ...row, status: approve ? 'pending' : row.status, created_by: user.id })
      .select('id')
      .single()
    if (error) return dbError(error)

    if (approve) {
      const reviewError = await review(db, 'material', data.id, 'approved', null, signature_path)
      if (reviewError) {
        refresh(row.project_id)
        const failed = dbError(reviewError)
        return failed.ok ? failed : { ok: false, message: `Posten sparades men kunde inte godkännas. ${failed.message}` }
      }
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
      return { ok: false, message: 'Din roll kan inte sätta den statusen. Be en arbetsledare granska posten.', errors: { status: 'Ej tillåten status' } }
    if (!filesOk(user, row.project_id, row.photo_urls, signature_path)) return badFiles

    const db = await createClient()
    const invalid = await companyRequirements(db, user, 'weld_report', row)
    if (invalid) return invalid

    // WPS:en läses via RLS, så bara företagets egna syns.
    let wps: Wps | null = null
    if (row.wps_id) {
      const { data } = await db.from('wps').select('*').eq('id', row.wps_id).maybeSingle()
      if (!data?.active) return { ok: false, message: 'Kontrollera de markerade fälten', errors: { wps_id: 'Välj en aktiv WPS.' } }
      wps = data as Wps
    }
    // Sträckenergin räknas alltid här (och igen i databasen), aldrig från klienten.
    const heat_input_kj_mm = heatInput(row, wps?.welding_method)

    // En ny post sparas alltid ogranskad; ett godkännande görs sedan med signatur.
    const approve = row.status === 'approved'
    const { data, error } = await db
      .from('weld_reports')
      .insert({
        ...row,
        wps_reference: wps?.reference ?? row.wps_reference,
        heat_input_kj_mm,
        status: approve ? 'pending' : row.status,
        created_by: user.id,
      })
      .select('id')
      .single()
    if (error) return dbError(error)

    if (approve) {
      const reviewError = await review(db, 'weld_report', data.id, 'approved', null, signature_path)
      if (reviewError) {
        refresh(row.project_id)
        const failed = dbError(reviewError)
        return failed.ok ? failed : { ok: false, message: `Posten sparades men kunde inte godkännas. ${failed.message}` }
      }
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
      return { ok: false, message: 'Material kan inte få status omarbetning. Välj godkänd eller avvikelse.' }

    const db = await createClient()
    const table = record_type === 'material' ? 'materials' : 'weld_reports'
    const { data: current } = await db.from(table).select('id, project_id').eq('id', record_id).single()
    if (!current) return { ok: false, message: 'Posten hittades inte. Ladda om sidan.' }

    // Signatur, statusbyte och kommentar sparas i en transaktion.
    const error = await review(db, record_type, record_id, status, notes, signature_path)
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
    if (!deviation) return { ok: false, message: 'Avvikelsen hittades inte. Ladda om sidan.' }

    if (!canUpdateRecord(user, deviation, 'deviation')) return { ok: false, message: 'Din roll har inte behörighet till det här. Kontakta en admin om du behöver det.' }
    if (!nextDeviationStatuses(deviation.status, user.role).includes(status))
      return { ok: false, message: 'Statusen kan inte ändras så. Ladda om sidan och välj en av de visade statusarna.', errors: { status: 'Ej tillåten status' } }

    // Signatur och statusbyte sparas i en transaktion.
    const { error } = await db.rpc('update_deviation_status_atomic', {
      p_id: id,
      p_status: status,
      p_action: action,
      p_responsible_user_id: responsible_user_id,
      p_signature_image_url: signature_path,
      p_ip_hash: signature_path ? await ipHash() : null,
    })
    if (error) return dbError(error)

    refresh(deviation.project_id)
    return { ok: true }
  })
}

// Utfärdande av Heta Arbeten-tillstånd (kräver tillståndsansvarig: admin eller supervisor).
// Tillstånd och signatur sparas atomiskt via PostgreSQL RPC create_hot_work_permit_atomic.
export async function createHotWorkPermit(input: unknown): Promise<ActionResult> {
  return guard(async () => {
    const user = await assertUser(['admin', 'supervisor'])
    const parsed = parse(hotWorkPermitSchema, input)
    if (parsed.error) return parsed.error
    const {
      signature_path,
      operator_cert_confirmed,
      fire_watch_cert_confirmed,
      ...row
    } = parsed.data
    if (!signature_path || !signatureBelongsTo(signature_path, user.company_id)) return badFiles

    const opCheck = verifyHotWorkCertificate(row.operator_cert_id, {
      holderName: row.operator_name,
      validUntil: row.operator_cert_valid_until,
      referenceDate: row.valid_from,
      verificationSource: row.operator_cert_source,
      confirmedByController: operator_cert_confirmed,
      verifiedByName: user.full_name,
    })
    if (!opCheck.verified) {
      return {
        ok: false,
        message: opCheck.message,
        errors: { operator_cert_id: opCheck.message },
      }
    }

    const fwCheck = verifyHotWorkCertificate(row.fire_watch_cert_id, {
      holderName: row.fire_watch_name,
      validUntil: row.fire_watch_cert_valid_until ?? undefined,
      referenceDate: row.valid_from,
      verificationSource: row.fire_watch_cert_source,
      confirmedByController: fire_watch_cert_confirmed,
      verifiedByName: user.full_name,
    })
    if (!fwCheck.verified) {
      return {
        ok: false,
        message: fwCheck.message,
        errors: { fire_watch_cert_id: fwCheck.message },
      }
    }

    const readiness = isPermitReadyForApproval({
      checklist: row.checklist,
      post_watch_regulation: row.post_watch_regulation,
      post_watch_minutes: row.post_watch_minutes,
      operator_cert_id: row.operator_cert_id,
      operator_cert_source: row.operator_cert_source,
      operator_verification_mode: opCheck.verificationMode,
      operator_cert_verified: opCheck.verified,
      fire_watch_cert_id: row.fire_watch_cert_id,
      fire_watch_cert_source: row.fire_watch_cert_source,
      fire_watch_verification_mode: fwCheck.verificationMode,
      fire_watch_cert_verified: fwCheck.verified,
      serverBacked: true,
    })
    if (!readiness.ready) {
      return { ok: false, message: readiness.reason ?? 'Tillståndet uppfyller inte säkerhetskraven' }
    }

    const db = await createClient()
    const { data: permitId, error } = await db.rpc('create_hot_work_permit_atomic', {
      p_project_id: row.project_id,
      p_permit_number: row.permit_number,
      p_workplace_location: row.workplace_location,
      p_work_method: row.work_method,
      p_valid_from: row.valid_from,
      p_valid_until: row.valid_until,
      p_operator_name: row.operator_name,
      p_operator_cert_id: row.operator_cert_id,
      p_operator_cert_valid_until: row.operator_cert_valid_until,
      p_operator_cert_source: row.operator_cert_source,
      p_fire_watch_name: row.fire_watch_name,
      p_fire_watch_cert_id: row.fire_watch_cert_id,
      p_fire_watch_cert_valid_until: row.fire_watch_cert_valid_until ?? null,
      p_fire_watch_cert_source: row.fire_watch_cert_source,
      p_fire_watch_user_id: row.fire_watch_user_id ?? null,
      p_extinguisher_spec: row.extinguisher_spec,
      p_post_watch_regulation: row.post_watch_regulation,
      p_post_watch_minutes: row.post_watch_minutes,
      p_checklist: row.checklist,
      p_notes: row.notes ?? null,
      p_signature_image_url: signature_path,
      p_ip_hash: await ipHash(),
    })
    if (error) return dbError(error)

    refresh(row.project_id)
    return { ok: true, id: String(permitId) }
  })
}

// Startar efterbevakningen med serverns/databasens auktoritativa tid (work_ended_at = now()).
export async function startHotWorkFireWatch(input: unknown): Promise<ActionResult> {
  return guard(async () => {
    await assertUser()
    const parsed = parse(hotWorkStartFireWatchSchema, input)
    if (parsed.error) return parsed.error
    const { permit_id } = parsed.data

    const db = await createClient()
    const { data: current } = await db
      .from('hot_work_permits')
      .select('id, project_id, status, work_ended_at')
      .eq('id', permit_id)
      .single()
    if (!current) return { ok: false, message: 'Tillståndet hittades inte. Ladda om sidan.' }
    if (current.status !== 'active') {
      return { ok: false, message: 'Tillståndet är inte längre aktivt. Ladda om sidan.' }
    }
    if (current.work_ended_at) {
      return { ok: false, message: 'Efterbevakningen är redan startad. Ladda om sidan.' }
    }

    const { error } = await db.rpc('start_hot_work_fire_watch_atomic', {
      p_permit_id: permit_id,
    })
    if (error) return dbError(error)

    refresh(current.project_id)
    return { ok: true }
  })
}

// Atomisk signering och slutförande av efterbevakning.
// Kontrollerar auktoritativ servertid mot work_ended_at + post_watch_minutes både i Server Action och i PostgreSQL RPC.
export async function completeHotWorkFireWatch(input: unknown): Promise<ActionResult> {
  return guard(async () => {
    const user = await assertUser()
    const parsed = parse(hotWorkFireWatchSchema, input)
    if (parsed.error) return parsed.error
    const { permit_id, post_watch_notes, signature_path } = parsed.data
    if (!signature_path || !signatureBelongsTo(signature_path, user.company_id)) return badFiles

    const db = await createClient()
    const { data: current } = await db
      .from('hot_work_permits')
      .select('id, project_id, status, work_ended_at, post_watch_minutes, fire_watch_user_id')
      .eq('id', permit_id)
      .single()
    if (!current) return { ok: false, message: 'Tillståndet hittades inte. Ladda om sidan.' }
    if (current.status !== 'active') {
      return { ok: false, message: 'Tillståndet är inte längre aktivt. Ladda om sidan.' }
    }

    const isManager = user.role === 'admin' || user.role === 'supervisor'
    if (current.fire_watch_user_id) {
      if (user.id !== current.fire_watch_user_id && !isManager) {
        return {
          ok: false,
          message: 'Endast den utsedda brandvakten eller en arbetsledare kan slutföra och signera efterbevakningen',
        }
      }
    } else {
      if (!isManager) {
        return {
          ok: false,
          message: 'Efterbevakning utförd av extern brandvakt måste attesteras och signeras av en arbetsledare eller admin',
        }
      }
    }

    const watchCheck = evaluateFireWatchReadiness({
      workEndedAt: current.work_ended_at,
      postWatchMinutes: current.post_watch_minutes,
    })
    if (!watchCheck.canComplete) {
      return {
        ok: false,
        message: watchCheck.reason ?? 'Efterbevakningstiden har inte löpt ut ännu enligt serverns tid',
      }
    }

    const { error } = await db.rpc('complete_hot_work_fire_watch_atomic', {
      p_permit_id: permit_id,
      p_signature_image_url: signature_path,
      p_notes: post_watch_notes ?? null,
      p_ip_hash: await ipHash(),
    })
    if (error) return dbError(error)

    refresh(current.project_id)
    return { ok: true }
  })
}

// Återkallelse av aktivt Heta Arbeten-tillstånd (endast arbetsledare eller admin).
export async function revokeHotWorkPermit(input: unknown): Promise<ActionResult> {
  return guard(async () => {
    await assertUser(['admin', 'supervisor'])
    const parsed = parse(hotWorkRevokeSchema, input)
    if (parsed.error) return parsed.error
    const { permit_id, reason } = parsed.data

    const db = await createClient()
    const { data: current } = await db
      .from('hot_work_permits')
      .select('id, project_id, status')
      .eq('id', permit_id)
      .single()
    if (!current) return { ok: false, message: 'Tillståndet hittades inte. Ladda om sidan.' }
    if (current.status !== 'active') {
      return { ok: false, message: 'Tillståndet är inte längre aktivt och kan inte återkallas. Ladda om sidan.' }
    }

    const { error } = await db.rpc('revoke_hot_work_permit_atomic', {
      p_permit_id: permit_id,
      p_reason: reason,
    })
    if (error) return dbError(error)

    refresh(current.project_id)
    return { ok: true }
  })
}
