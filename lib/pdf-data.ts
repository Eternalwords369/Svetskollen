import { HOT_WORK_SOURCE_LABELS, HOT_WORK_VERIFICATION_MODE_LABELS } from './hot-work'
import {
  certificateTypeLabel,
  deviationTypeLabel,
  dispositionLabel,
  formatDate,
  formatDateTime,
  projectStatusLabel,
  statusLabel,
} from './labels'
import { processRows } from './heat-input'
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

export type PdfSignature = { name: string; signedAt: string; imagePath: string }

export type PdfRecord = {
  heading: string
  status: string
  statusKey: string
  rows: [string, string][]
  photos: string[]
  signatures: PdfSignature[]
}

export type PdfData = {
  documentId: string
  generatedAt: string
  generatedBy: string
  company: { name: string; orgNumber: string | null; logoPath: string | null }
  project: { number: string; title: string; customer: string; status: string; created: string }
  summary: [string, string][]
  // Rapport för en enda post (PDF-knappen på en post) i stället för hela projektet.
  single: boolean
  // Det som återstår innan projektet kan lämnas över.
  open: { pendingControls: number; openDeviations: number; activeHotWork: number }
  materials: PdfRecord[]
  weldReports: PdfRecord[]
  deviations: PdfRecord[]
  hotWorkPermits: PdfRecord[]
}

export type PdfFilter = {
  type: 'material' | 'weld' | 'deviation' | 'hot_work'
  recordId: string
}

type Input = {
  company: Company
  project: Project
  materials: Material[]
  weldReports: WeldReport[]
  deviations: Deviation[]
  hotWorkPermits?: HotWorkPermitRecord[]
  signatures: Signature[]
  users: AppUser[]
  wps?: Wps[]
}

const dash = (v: string | null | undefined) => (v && v.trim() ? v : '–')

const hotWorkStatusLabel: Record<string, string> = {
  active: 'Aktivt – efterbevakning återstår',
  completed: 'Avslutat',
  revoked: 'Återkallat',
}

export function buildPdfData(
  input: Input,
  meta: { documentId: string; generatedAt: Date; generatedBy: string; filter?: PdfFilter },
): PdfData {
  const names = new Map(input.users.map((u) => [u.id, u.full_name]))
  const name = (id: string | null) => (id ? (names.get(id) ?? 'Okänd användare') : '–')
  const checked = (by: string | null, at: string | null) =>
    at ? `${name(by)}, ${formatDateTime(at)}` : '–'
  const sigs = (recordId: string): PdfSignature[] =>
    input.signatures
      .filter((s) => s.record_id === recordId)
      .map((s) => ({
        name: name(s.user_id),
        signedAt: formatDateTime(s.signed_at),
        imagePath: s.signature_image_url,
      }))

  const materialById = new Map(input.materials.map((m) => [m.id, m]))
  const weldById = new Map(input.weldReports.map((w) => [w.id, w]))
  const wpsById = new Map((input.wps ?? []).map((w) => [w.id, w]))

  const rawMaterials =
    meta.filter && meta.filter.type === 'material'
      ? input.materials.filter((m) => m.id === meta.filter!.recordId)
      : meta.filter
        ? []
        : input.materials

  const rawWelds =
    meta.filter && meta.filter.type === 'weld'
      ? input.weldReports.filter((w) => w.id === meta.filter!.recordId)
      : meta.filter
        ? []
        : input.weldReports

  const rawDeviations =
    meta.filter && meta.filter.type === 'deviation'
      ? input.deviations.filter((d) => d.id === meta.filter!.recordId)
      : meta.filter
        ? []
        : input.deviations

  const allHotWork = input.hotWorkPermits ?? []
  const rawHotWork =
    meta.filter && meta.filter.type === 'hot_work'
      ? allHotWork.filter((h) => h.id === meta.filter!.recordId)
      : meta.filter
        ? []
        : allHotWork

  const materials = rawMaterials.map((m) => ({
    heading: `${m.material_type} ${m.grade}${m.dimension ? ` – ${m.dimension}` : ''}`,
    status: statusLabel[m.status],
    statusKey: m.status,
    rows: [
      ['Leverantör', m.supplier],
      ['Leveransdatum', formatDate(m.delivery_date)],
      ['Chargenummer', m.charge_number],
      ['Certifikat', certificateTypeLabel[m.certificate_type] ?? m.certificate_type],
      ['Certifikatnummer', dash(m.certificate_number)],
      ['Registrerad av', `${name(m.created_by)}, ${formatDateTime(m.created_at)}`],
      ['Kontrollerad av', checked(m.checked_by, m.checked_at)],
      ['Anteckningar', dash(m.notes)],
    ] as [string, string][],
    photos: m.photo_urls,
    signatures: sigs(m.id),
  }))

  const weldReports = rawWelds.map((w) => ({
    heading: `${w.drawing_position} – ${w.wps_reference}`,
    status: statusLabel[w.status],
    statusKey: w.status,
    rows: [
      ['Svetsare', `${name(w.welder_id)}${w.welder_certificate ? ` (${w.welder_certificate})` : ''}`],
      ['Svetsdatum', formatDate(w.weld_date)],
      ['Svetsmetod', w.welding_method],
      ['WPS', w.wps_reference],
      ['Grundmaterial', dash(w.base_material)],
      ['Tillsatsmaterial', dash(w.filler_material)],
      // Processdata och WPS-bedömning – bara ifyllda värden.
      ...processRows(w, w.wps_id ? wpsById.get(w.wps_id) : null),
      ['Visuell kontroll', w.visual_inspection_result],
      ['Kontrollerad av', checked(w.checked_by, w.checked_at)],
      ['Anteckningar', dash(w.notes)],
    ] as [string, string][],
    photos: w.photo_urls,
    signatures: sigs(w.id),
  }))

  const deviations = rawDeviations.map((d, i) => {
    const m = d.material_id ? materialById.get(d.material_id) : undefined
    const w = d.weld_report_id ? weldById.get(d.weld_report_id) : undefined
    const linked = m
      ? `Material ${m.material_type} ${m.grade}, charge ${m.charge_number}`
      : w
        ? `Svets ${w.drawing_position}`
        : 'Projektet'
    return {
      heading: `Avvikelse ${i + 1}: ${deviationTypeLabel[d.type] ?? d.type}`,
      status: statusLabel[d.status],
      statusKey: d.status,
      rows: [
        ['Gäller', linked],
        ['Beskrivning', d.description],
        ['Disposition', dispositionLabel[d.disposition]],
        ['Åtgärd', dash(d.action)],
        ['Ansvarig', name(d.responsible_user_id)],
        ['Rapporterad av', `${name(d.created_by)}, ${formatDateTime(d.created_at)}`],
        ['Åtgärdad', formatDateTime(d.resolved_at)],
      ] as [string, string][],
      photos: d.photo_urls,
      signatures: sigs(d.id),
    }
  })

  const hotWorkPermits = rawHotWork.map((h) => {
    const checkedRules = h.checklist.filter((c) => c.checked).length
    // Källan ("Manuell kontroll mot …") säger redan att kontrollen var manuell, så läget skrivs bara ut när det är något annat.
    const modePrefix = (mode: string | null) =>
      mode && mode !== 'manual_check' ? `${HOT_WORK_VERIFICATION_MODE_LABELS[mode as keyof typeof HOT_WORK_VERIFICATION_MODE_LABELS]} · ` : ''
    const opMode = modePrefix(h.operator_verification_mode)
    const fwMode = modePrefix(h.fire_watch_verification_mode)
    return {
      heading: `${h.permit_number} – ${h.workplace_location}`,
      status: hotWorkStatusLabel[h.status] ?? h.status,
      statusKey: h.status === 'completed' ? 'approved' : h.status === 'revoked' ? 'deviation' : 'rework',
      rows: [
        ['Arbetsmetod', h.work_method],
        ['Giltighetstid', `${formatDateTime(h.valid_from)} – ${formatDateTime(h.valid_until)}`],
        ['Tillståndsansvarig', name(h.issuer_id)],
        [
          'Hetarbetare',
          `${h.operator_name} (${h.operator_cert_id}, giltigt t.o.m. ${formatDate(h.operator_cert_valid_until)})`,
        ],
        [
          'Kontroll hetarbetare',
          `${opMode}${HOT_WORK_SOURCE_LABELS[h.operator_cert_source] ?? h.operator_cert_source} (${checked(
            h.operator_cert_verified_by,
            h.operator_cert_verified_at,
          )})`,
        ],
        ['Brandvakt', `${h.fire_watch_name} (${h.fire_watch_cert_id})`],
        [
          'Kontroll brandvakt',
          `${fwMode}${HOT_WORK_SOURCE_LABELS[h.fire_watch_cert_source] ?? h.fire_watch_cert_source} (${checked(
            h.fire_watch_cert_verified_by,
            h.fire_watch_cert_verified_at,
          )})`,
        ],
        ['Släckutrustning', h.extinguisher_spec],
        ['Säkerhetsregler', `${checkedRules} av ${h.checklist.length} kontrollerade på plats`],
        ['Tillämplig regel efterbevakning', h.post_watch_regulation || 'SBF 2023:1 (minst 60 min)'],
        [
          'Efterbevakning',
          h.post_watch_completed_at
            ? `Slutförd ${formatDateTime(h.post_watch_completed_at)} av ${name(h.post_watch_completed_by)} (${h.post_watch_minutes} min, startad ${formatDateTime(h.work_ended_at)})`
            : h.work_ended_at
              ? `Pågår sedan ${formatDateTime(h.work_ended_at)} (kräver minst ${h.post_watch_minutes} min)`
              : `Minst ${h.post_watch_minutes} minuter efter avslutat arbete`,
        ],
        ...(h.status === 'revoked'
          ? ([[
              'Återkallat',
              `${formatDateTime(h.revoked_at)} av ${name(h.revoked_by)}: ${dash(h.revoked_reason)}`,
            ]] as [string, string][])
          : []),
        ['Anteckningar', dash(h.post_watch_notes ?? h.notes)],
      ] as [string, string][],
      photos: [],
      signatures: sigs(h.id),
    }
  })

  const count = <T extends { status: string }>(rows: T[], status: string) =>
    rows.filter((r) => r.status === status).length
  const openDeviations = rawDeviations.filter(
    (d) => d.status === 'open' || d.status === 'in_progress',
  ).length

  const summary: [string, string][] = [
    [
      'Materialkontroller',
      `${rawMaterials.length} st, varav ${count(rawMaterials, 'approved')} godkända`,
    ],
    [
      'Svetsprotokoll',
      `${rawWelds.length} st, varav ${count(rawWelds, 'approved')} godkända`,
    ],
    ['Avvikelser', `${rawDeviations.length} st, varav ${openDeviations} öppna`],
  ]

  if (rawHotWork.length > 0) {
    summary.push([
      'Heta Arbeten-tillstånd',
      `${rawHotWork.length} st, varav ${count(rawHotWork, 'completed')} med avslutad efterbevakning`,
    ])
  }

  return {
    documentId: meta.documentId,
    generatedAt: formatDateTime(meta.generatedAt.toISOString()),
    generatedBy: meta.generatedBy,
    company: {
      name: input.company.name,
      orgNumber: input.company.org_number,
      logoPath: input.company.logo_url,
    },
    project: {
      number: input.project.project_number,
      title: input.project.title,
      customer: input.project.customer_name,
      status: projectStatusLabel[input.project.status],
      created: formatDate(input.project.created_at),
    },
    summary,
    single: Boolean(meta.filter),
    open: {
      pendingControls: [...rawMaterials, ...rawWelds].filter((r) => r.status !== 'approved').length,
      openDeviations,
      activeHotWork: count(rawHotWork, 'active'),
    },
    materials,
    weldReports,
    deviations,
    hotWorkPermits,
  }
}

// Samma urval som PDF:en, så bilderna kan hämtas innan exporten registreras.
export function pdfImagePathsFromBundle(input: Input, filter?: PdfFilter) {
  return pdfImagePaths(
    buildPdfData(input, { documentId: '', generatedAt: new Date(0), generatedBy: '', filter }),
  )
}

// Alla filer PDF:en behöver hämta från lagringen.
export function pdfImagePaths(data: PdfData) {
  const records = [
    ...data.materials,
    ...data.weldReports,
    ...data.deviations,
    ...data.hotWorkPermits,
  ]
  return [
    ...(data.company.logoPath ? [data.company.logoPath] : []),
    ...records.flatMap((r) => [...r.photos, ...r.signatures.map((s) => s.imagePath)]),
  ]
}
