import { z } from 'zod'
import { requiresSignature } from './permissions'
import {
  CERTIFICATE_TYPES,
  DEVIATION_STATUSES,
  DEVIATION_TYPES,
  DISPOSITIONS,
  MATERIAL_STATUSES,
  PROJECT_STATUSES,
  ROLES,
  WELD_STATUSES,
  type ActionResult,
} from './types'

const required = (label: string, max = 200) =>
  z.string({ error: `${label} är obligatoriskt` }).trim().min(1, `${label} är obligatoriskt`).max(max, `${label} är för långt`)

// Tomma fält från formulär blir null.
const optional = (max = 2000) =>
  z
    .string()
    .trim()
    .max(max, 'Texten är för lång')
    .nullish()
    .transform((v) => (v ? v : null))

const optionalId = z
  .union([z.uuid(), z.literal('')])
  .nullish()
  .transform((v) => (v ? v : null))

const date = (label: string) => z.iso.date({ error: `Ange ${label.toLowerCase()} (ÅÅÅÅ-MM-DD)` })
const choice = <T extends readonly [string, ...string[]]>(values: T, msg: string) => z.enum(values, { error: msg })
const photos = z.array(z.string().min(1)).max(20, 'Max 20 bilder per post')
const signaturePath = optional(500)

export const loginSchema = z.object({
  email: z.email({ error: 'Ange en giltig e-postadress' }),
  password: z.string().min(1, 'Ange lösenord'),
})

export const projectSchema = z.object({
  project_number: required('Projektnummer', 50),
  customer_name: required('Kund'),
  title: required('Titel'),
  status: choice(PROJECT_STATUSES, 'Välj status').default('active'),
})

export const materialSchema = z
  .object({
    project_id: z.uuid({ error: 'Välj projekt' }),
    supplier: required('Leverantör'),
    delivery_date: date('Leveransdatum'),
    material_type: required('Materialtyp'),
    dimension: optional(100),
    grade: required('Kvalitet'),
    charge_number: required('Chargenummer', 100),
    certificate_type: choice(CERTIFICATE_TYPES, 'Välj certifikattyp'),
    certificate_number: optional(100),
    notes: optional(),
    photo_urls: photos.min(1, 'Lägg till minst ett foto av märkning eller certifikat'),
    status: choice(MATERIAL_STATUSES, 'Välj status').default('pending'),
    signature_path: signaturePath,
  })
  .refine((d) => !requiresSignature(d.status) || d.signature_path, {
    path: ['signature_path'],
    message: 'Signera för att godkänna',
  })

export const weldReportSchema = z
  .object({
    project_id: z.uuid({ error: 'Välj projekt' }),
    drawing_position: required('Ritning/position'),
    wps_reference: required('WPS-referens', 100),
    welder_id: z.uuid({ error: 'Välj svetsare' }),
    weld_date: date('Svetsdatum'),
    welding_method: required('Svetsmetod', 100),
    visual_inspection_result: required('Resultat visuell kontroll', 500),
    base_material: optional(200),
    filler_material: optional(200),
    welder_certificate: optional(100),
    notes: optional(),
    photo_urls: photos.default([]),
    status: choice(WELD_STATUSES, 'Välj status').default('pending'),
    signature_path: signaturePath,
  })
  .refine((d) => !requiresSignature(d.status) || d.signature_path, {
    path: ['signature_path'],
    message: 'Signera för att godkänna',
  })

export const deviationSchema = z.object({
  project_id: z.uuid({ error: 'Välj projekt' }),
  material_id: optionalId,
  weld_report_id: optionalId,
  type: choice(DEVIATION_TYPES, 'Välj typ av avvikelse'),
  description: required('Beskrivning', 2000),
  disposition: choice(DISPOSITIONS, 'Välj disposition'),
  action: optional(),
  responsible_user_id: optionalId,
  photo_urls: photos.default([]),
})

export const reviewSchema = z
  .object({
    record_type: z.enum(['material', 'weld_report']),
    record_id: z.uuid(),
    status: z.enum(['approved', 'rework', 'deviation']),
    notes: optional(),
    signature_path: signaturePath,
  })
  .refine((d) => !requiresSignature(d.status) || d.signature_path, {
    path: ['signature_path'],
    message: 'Signera för att godkänna',
  })

export const deviationStatusSchema = z
  .object({
    id: z.uuid(),
    status: choice(DEVIATION_STATUSES, 'Välj status'),
    action: optional(),
    responsible_user_id: optionalId,
    signature_path: signaturePath,
  })
  .superRefine((d, ctx) => {
    if (d.status !== 'resolved' && d.status !== 'closed') return
    if (!d.action) ctx.addIssue({ code: 'custom', path: ['action'], message: 'Beskriv vidtagen åtgärd' })
    if (!d.responsible_user_id)
      ctx.addIssue({ code: 'custom', path: ['responsible_user_id'], message: 'Välj ansvarig person' })
    if (!d.signature_path) ctx.addIssue({ code: 'custom', path: ['signature_path'], message: 'Signatur krävs' })
  })

export const createUserSchema = z.object({
  email: z.email({ error: 'Ange en giltig e-postadress' }),
  full_name: required('Namn'),
  role: choice(ROLES, 'Välj roll'),
  password: z.string().min(10, 'Lösenordet måste ha minst 10 tecken'),
})

export const updateRoleSchema = z.object({ user_id: z.uuid(), role: choice(ROLES, 'Välj roll') })

export const companySchema = z.object({
  name: required('Företagsnamn'),
  org_number: optional(20),
  logo_url: optional(500),
})

// Returnerar data eller ett ActionResult med fältfel (första felet per fält).
export function parse<T extends z.ZodType>(
  schema: T,
  input: unknown,
): { data: z.output<T>; error?: never } | { data?: never; error: ActionResult } {
  const result = schema.safeParse(input)
  if (result.success) return { data: result.data }
  const errors: Record<string, string> = {}
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? '_')
    errors[key] ??= issue.message
  }
  return { error: { ok: false, message: 'Kontrollera de markerade fälten', errors } }
}

// Bildsökvägar måste ligga under företagets och projektets mapp i lagringen.
export function photosBelongTo(paths: string[], companyId: string, projectId: string) {
  const prefix = `${companyId}/${projectId}/`
  return paths.every((p) => p.startsWith(prefix) && !p.includes('..'))
}

export function signatureBelongsTo(path: string | null, companyId: string) {
  return !path || (path.startsWith(`${companyId}/signatures/`) && !path.includes('..'))
}
