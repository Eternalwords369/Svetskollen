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

// Tal från formulär: tom sträng blir null, decimalkomma godtas ("1,2").
const fmt = (n: number) => String(n).replace('.', ',')
const optionalNumber = (label: string, min: number, max: number, unit = '') =>
  z.preprocess(
    (v) => {
      if (v == null || (typeof v === 'string' && v.trim() === '')) return null
      return typeof v === 'string' ? Number(v.trim().replace(',', '.')) : v
    },
    z
      .number({ error: `${label} måste vara ett tal` })
      .min(min, `${label} måste vara minst ${fmt(min)}${unit}`)
      .max(max, `${label} får vara högst ${fmt(max)}${unit}`)
      .nullable(),
  )

// Ja/Nej-val där tomt betyder "ej angivet".
const optionalBool = z
  .union([z.boolean(), z.enum(['true', 'false', ''])])
  .nullish()
  .transform((v) => (v === true || v === 'true' ? true : v === false || v === 'false' ? false : null))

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
    wps_id: optionalId,
    // Processdata. Sträckenergin räknas på servern och tas aldrig emot från klienten.
    current_a: optionalNumber('Ström', 1, 1000, ' A'),
    voltage_v: optionalNumber('Spänning', 1, 60, ' V'),
    weld_length_mm: optionalNumber('Svetslängd', 1, 100000, ' mm'),
    arc_time_s: optionalNumber('Båglängdstid', 1, 36000, ' s'),
    thickness_mm: optionalNumber('Godstjocklek', 0.5, 500, ' mm'),
    preheat_c: optionalNumber('Förvärmning', -20, 600, ' °C'),
    interpass_c: optionalNumber('Interpasstemperatur', -20, 600, ' °C'),
    // Deformation – bara datainsamling.
    distortion_mm: optionalNumber('Deformation', 0, 1000, ' mm'),
    straightening_min: optionalNumber('Riktningstid', 0, 10000, ' min'),
    weld_sequence: optional(500),
    clamped: optionalBool,
    photo_urls: photos.default([]),
    status: choice(WELD_STATUSES, 'Välj status').default('pending'),
    signature_path: signaturePath,
  })
  .refine((d) => !requiresSignature(d.status) || d.signature_path, {
    path: ['signature_path'],
    message: 'Signera för att godkänna',
  })

// Intervallpar i en WPS: [min-fält, max-fält].
export const WPS_RANGES = [
  ['thickness_min_mm', 'thickness_max_mm'],
  ['current_min_a', 'current_max_a'],
  ['voltage_min_v', 'voltage_max_v'],
  ['heat_input_min_kj_mm', 'heat_input_max_kj_mm'],
] as const

export const wpsSchema = z
  .object({
    reference: required('WPS-referens', 100),
    // "135 MAG" eller "135" → "135"
    welding_method: z
      .string({ error: 'Svetsmetod är obligatoriskt' })
      .trim()
      .regex(/^\d{2,3}(\s.*)?$/, 'Ange ISO 4063-kod, t.ex. 135')
      .transform((v) => v.match(/^\d+/)![0]),
    base_material_group: optional(100),
    thickness_min_mm: optionalNumber('Min tjocklek', 0.5, 500, ' mm'),
    thickness_max_mm: optionalNumber('Max tjocklek', 0.5, 500, ' mm'),
    current_min_a: optionalNumber('Min ström', 1, 1000, ' A'),
    current_max_a: optionalNumber('Max ström', 1, 1000, ' A'),
    voltage_min_v: optionalNumber('Min spänning', 1, 60, ' V'),
    voltage_max_v: optionalNumber('Max spänning', 1, 60, ' V'),
    heat_input_min_kj_mm: optionalNumber('Min sträckenergi', 0.01, 100, ' kJ/mm'),
    heat_input_max_kj_mm: optionalNumber('Max sträckenergi', 0.01, 100, ' kJ/mm'),
    preheat_min_c: optionalNumber('Förvärmning', -20, 600, ' °C'),
    interpass_max_c: optionalNumber('Interpasstemperatur', -20, 600, ' °C'),
    notes: optional(),
    active: optionalBool.transform((v) => v ?? true),
  })
  .superRefine((d, ctx) => {
    for (const [min, max] of WPS_RANGES) {
      const lo = d[min]
      const hi = d[max]
      if (lo != null && hi != null && lo > hi)
        ctx.addIssue({ code: 'custom', path: [max], message: 'Max måste vara minst lika stort som min' })
    }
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
