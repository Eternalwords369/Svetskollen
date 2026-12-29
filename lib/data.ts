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

export class DataLoadError extends Error {
  constructor(message = 'Projektets uppgifter kunde inte hämtas. Försök igen.') {
    super(message)
    this.name = 'DataLoadError'
  }
}

// PostgREST lägger .in()-filter i URL:en (standardtak 8000 tecken). UUID:n chunkas därför.
export const IN_FILTER_CHUNK = 40
// Under Supabases standardtak på 1000 rader; paginering hämtar resten.
export const QUERY_PAGE_SIZE = 500

type QueryError = { message: string } | null
type PageResult<T> = { data: T[] | null; error: QueryError; count: number | null }

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

async function fetchPages<T>(
  query: (from: number, to: number) => PromiseLike<PageResult<T>>,
): Promise<T[]> {
  const rows: T[] = []
  let expected: number | null = null
  for (let from = 0; from <= 100_000; ) {
    const { data, error, count } = await query(from, from + QUERY_PAGE_SIZE - 1)
    if (error) throw new DataLoadError()
    if (count != null) {
      if (expected != null && count !== expected) throw new DataLoadError()
      expected = count
    }
    const page = data ?? []
    rows.push(...page)
    if (expected != null && rows.length > expected) throw new DataLoadError()
    if (page.length === 0) break
    from += page.length
    if (expected != null && rows.length >= expected) break
  }
  if (expected != null && rows.length !== expected) throw new DataLoadError()
  if (rows.length > 100_000) throw new DataLoadError()
  return rows
}

async function fetchByIds<T>(
  ids: string[],
  query: (chunk: string[], from: number, to: number) => PromiseLike<PageResult<T>>,
): Promise<T[]> {
  if (!ids.length) return []
  const rows: T[] = []
  for (const chunk of chunks(ids, IN_FILTER_CHUNK)) {
    rows.push(...(await fetchPages((from, to) => query(chunk, from, to))))
  }
  return rows
}

// Allt som hör till ett projekt, i ett svep. RLS avgör vad som syns.
// Saknat projekt ger null. Frågefel, avhuggen data eller saknat företag ger DataLoadError.
export async function getProjectBundle(db: Db, projectId: string): Promise<ProjectBundle | null> {
  const { data: project, error: projectError } = await db.from('projects').select('*').eq('id', projectId).maybeSingle()
  if (projectError) throw new DataLoadError()
  if (!project) return null

  const [companyResult, materials, weldReports, deviations, hotWorkPermits, users] = await Promise.all([
    db.from('companies').select('id, name, org_number, logo_url').eq('id', project.company_id).single(),
    fetchPages<Material>((from, to) =>
      db.from('materials').select('*', { count: 'exact' }).eq('project_id', projectId).order('created_at').order('id').range(from, to),
    ),
    fetchPages<WeldReport>((from, to) =>
      db.from('weld_reports').select('*', { count: 'exact' }).eq('project_id', projectId).order('created_at').order('id').range(from, to),
    ),
    fetchPages<Deviation>((from, to) =>
      db.from('deviations').select('*', { count: 'exact' }).eq('project_id', projectId).order('created_at').order('id').range(from, to),
    ),
    fetchPages<HotWorkPermitRecord>((from, to) =>
      db
        .from('hot_work_permits')
        .select('*', { count: 'exact' })
        .eq('project_id', projectId)
        .order('created_at')
        .order('id')
        .range(from, to),
    ),
    fetchPages<AppUser>((from, to) =>
      db
        .from('users')
        .select('id, email, full_name, role, company_id, deactivated_at', { count: 'exact' })
        .order('full_name')
        .order('id')
        .range(from, to),
    ),
  ])

  if (companyResult.error || !companyResult.data) throw new DataLoadError()

  const recordIds = [...materials, ...weldReports, ...deviations, ...hotWorkPermits].map((r) => r.id)
  const wpsIds = [...new Set(weldReports.flatMap((w) => (w.wps_id ? [w.wps_id] : [])))]
  const [signatures, wps] = await Promise.all([
    fetchByIds<Signature>(recordIds, (chunk, from, to) =>
      db.from('signatures').select('*', { count: 'exact' }).in('record_id', chunk).order('signed_at').order('id').range(from, to),
    ),
    fetchByIds<Wps>(wpsIds, (chunk, from, to) =>
      db.from('wps').select('*', { count: 'exact' }).in('id', chunk).order('id').range(from, to),
    ),
  ])

  signatures.sort((a, b) => a.signed_at.localeCompare(b.signed_at) || a.id.localeCompare(b.id))

  return {
    company: companyResult.data as Company,
    project: project as Project,
    materials,
    weldReports,
    deviations,
    hotWorkPermits,
    signatures,
    users,
    wps,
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
