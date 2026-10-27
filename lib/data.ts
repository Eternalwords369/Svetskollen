import 'server-only'
import { readFormSettings } from './form-settings'
import type { createClient } from './supabase/server'
import type {
  AppUser,
  Company,
  Deviation,
  HotWorkPermitRecord,
  Material,
  Project,
  Signature,
  WeldReport,
  Wps,
} from './types'

type Db = Awaited<ReturnType<typeof createClient>>

export type ProjectBundle = {
  company: Company
  project: Project
  materials: Material[]
  weldReports: WeldReport[]
  deviations: Deviation[]
  hotWorkPermits: HotWorkPermitRecord[]
  signatures: Signature[]
  users: AppUser[]
  wps: Wps[]
}

// Allt som hör till ett projekt, i ett svep. RLS avgör vad som syns.
export async function getProjectBundle(db: Db, projectId: string): Promise<ProjectBundle | null> {
  const { data: project } = await db.from('projects').select('*').eq('id', projectId).maybeSingle()
  if (!project) return null

  const [company, materials, weldReports, deviations, hotWorkPermits, users] = await Promise.all([
    db.from('companies').select('id, name, org_number, logo_url').eq('id', project.company_id).single(),
    db.from('materials').select('*').eq('project_id', projectId).order('created_at'),
    db.from('weld_reports').select('*').eq('project_id', projectId).order('created_at'),
    db.from('deviations').select('*').eq('project_id', projectId).order('created_at'),
    db.from('hot_work_permits').select('*').eq('project_id', projectId).order('created_at'),
    db.from('users').select('id, email, full_name, role, company_id, deactivated_at').order('full_name'),
  ])

  const recordIds = [
    ...(materials.data ?? []),
    ...(weldReports.data ?? []),
    ...(deviations.data ?? []),
    ...(hotWorkPermits.data ?? []),
  ].map((r) => r.id)
  const wpsIds = [...new Set((weldReports.data ?? []).flatMap((w) => (w.wps_id ? [w.wps_id] : [])))]
  const [{ data: signatures }, { data: wps }] = await Promise.all([
    recordIds.length
      ? db.from('signatures').select('*').in('record_id', recordIds).order('signed_at')
      : Promise.resolve({ data: [] }),
    wpsIds.length ? db.from('wps').select('*').in('id', wpsIds) : Promise.resolve({ data: [] }),
  ])

  return {
    company: company.data as Company,
    project: project as Project,
    materials: (materials.data ?? []) as Material[],
    weldReports: (weldReports.data ?? []) as WeldReport[],
    deviations: (deviations.data ?? []) as Deviation[],
    hotWorkPermits: (hotWorkPermits.data ?? []) as HotWorkPermitRecord[],
    signatures: (signatures ?? []) as Signature[],
    users: (users.data ?? []) as AppUser[],
    wps: (wps ?? []) as Wps[],
  }
}

// Kortlivade länkar till privata filer, en förfrågan för alla sökvägar.
export async function signedUrls(db: Db, paths: string[], expiresIn = 3600) {
  const unique = [...new Set(paths.filter(Boolean))]
  if (!unique.length) return new Map<string, string>()
  const { data } = await db.storage.from('attachments').createSignedUrls(unique, expiresIn)
  return new Map((data ?? []).flatMap((d) => (d.path && d.signedUrl ? [[d.path, d.signedUrl] as const] : [])))
}

export async function getFormSettings(db: Db, companyId: string) {
  const { data } = await db.from('companies').select('form_settings').eq('id', companyId).single()
  return readFormSettings(data?.form_settings)
}
