// Ren funktion: projektdata in, färdigformaterat PDF-innehåll ut. Testbar utan rendering.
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
import type { AppUser, Company, Deviation, Material, Project, Signature, WeldReport, Wps } from './types'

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
  materials: PdfRecord[]
  weldReports: PdfRecord[]
  deviations: PdfRecord[]
}

type Input = {
  company: Company
  project: Project
  materials: Material[]
  weldReports: WeldReport[]
  deviations: Deviation[]
  signatures: Signature[]
  users: AppUser[]
  wps?: Wps[]
}

const dash = (v: string | null | undefined) => (v && v.trim() ? v : '–')

export function buildPdfData(
  input: Input,
  meta: { documentId: string; generatedAt: Date; generatedBy: string },
): PdfData {
  const names = new Map(input.users.map((u) => [u.id, u.full_name]))
  const name = (id: string | null) => (id ? (names.get(id) ?? 'Okänd användare') : '–')
  const checked = (by: string | null, at: string | null) => (at ? `${name(by)}, ${formatDateTime(at)}` : '–')
  const sigs = (recordId: string): PdfSignature[] =>
    input.signatures
      .filter((s) => s.record_id === recordId)
      .map((s) => ({ name: name(s.user_id), signedAt: formatDateTime(s.signed_at), imagePath: s.signature_image_url }))

  const materialById = new Map(input.materials.map((m) => [m.id, m]))
  const weldById = new Map(input.weldReports.map((w) => [w.id, w]))
  const wpsById = new Map((input.wps ?? []).map((w) => [w.id, w]))

  const materials = input.materials.map((m) => ({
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

  const weldReports = input.weldReports.map((w) => ({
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

  const deviations = input.deviations.map((d, i) => {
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

  const count = <T extends { status: string }>(rows: T[], status: string) => rows.filter((r) => r.status === status).length
  const openDeviations = input.deviations.filter((d) => d.status === 'open' || d.status === 'in_progress').length

  return {
    documentId: meta.documentId,
    generatedAt: formatDateTime(meta.generatedAt.toISOString()),
    generatedBy: meta.generatedBy,
    company: { name: input.company.name, orgNumber: input.company.org_number, logoPath: input.company.logo_url },
    project: {
      number: input.project.project_number,
      title: input.project.title,
      customer: input.project.customer_name,
      status: projectStatusLabel[input.project.status],
      created: formatDate(input.project.created_at),
    },
    summary: [
      ['Materialkontroller', `${input.materials.length} st, varav ${count(input.materials, 'approved')} godkända`],
      ['Svetsprotokoll', `${input.weldReports.length} st, varav ${count(input.weldReports, 'approved')} godkända`],
      ['Avvikelser', `${input.deviations.length} st, varav ${openDeviations} öppna`],
    ],
    materials,
    weldReports,
    deviations,
  }
}

// Alla filer PDF:en behöver hämta från lagringen.
export function pdfImagePaths(data: PdfData) {
  const records = [...data.materials, ...data.weldReports, ...data.deviations]
  return [
    ...(data.company.logoPath ? [data.company.logoPath] : []),
    ...records.flatMap((r) => [...r.photos, ...r.signatures.map((s) => s.imagePath)]),
  ]
}
