import { z } from 'zod'
import { requiresSignature } from './permissions'
import {
  CERTIFICATE_TYPES,
  DEVIATION_STATUSES,
  DEVIATION_TYPES,
  DISPOSITIONS,
  HOT_WORK_CERT_SOURCES,
  MATERIAL_STATUSES,
  PROJECT_STATUSES,
  ROLES,
  WELD_STATUSES,
  type ActionResult,
} from './types'

// "Leverantör" blir "leverantör" i felmeddelandet, men "WPS-referens" behåller sina versaler.
const lower = (label: string) => (/^.[a-zåäö]/.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label)

const required = (label: string, max = 200) =>
  z
    .string({ error: `Fyll i ${lower(label)}.` })
    .trim()
    .min(1, `Fyll i ${lower(label)}.`)
    .max(max, `Korta ner ${lower(label)} till högst ${max} tecken.`)

// Tomma fält från formulär blir null.
const optional = (max = 2000) =>
  z
    .string()
    .trim()
    .max(max, `Korta ner texten till högst ${max} tecken.`)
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
      .number({ error: `Ange ${lower(label)} som ett tal.` })
      .min(min, `${label} måste vara minst ${fmt(min)}${unit}.`)
      .max(max, `${label} får vara högst ${fmt(max)}${unit}.`)
      .nullable(),
  )

// Ja/Nej-val där tomt betyder "ej angivet".
const optionalBool = z
  .union([z.boolean(), z.enum(['true', 'false', ''])])
  .nullish()
  .transform((v) => (v === true || v === 'true' ? true : v === false || v === 'false' ? false : null))

const date = (label: string) => z.iso.date({ error: `Välj ${lower(label)} i kalendern.` })
const choice = <T extends readonly [string, ...string[]]>(values: T, msg: string) => z.enum(values, { error: msg })
const photos = z.array(z.string().min(1)).max(20, 'Välj högst 20 bilder per post.')
const signaturePath = optional(500)

export const loginSchema = z.object({
  email: z.email({ error: 'Skriv e-postadressen som namn@foretag.se.' }),
  password: z.string().min(1, 'Fyll i lösenordet.'),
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
    photo_urls: photos.min(1, 'Ta minst ett foto av märkningen eller certifikatet.'),
    status: choice(MATERIAL_STATUSES, 'Välj status').default('pending'),
    signature_path: signaturePath,
  })
  .refine((d) => !requiresSignature(d.status) || d.signature_path, {
    path: ['signature_path'],
    message: 'Signera i rutan för att godkänna.',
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
    message: 'Signera i rutan för att godkänna.',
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
      .string({ error: 'Fyll i svetsmetod.' })
      .trim()
      .regex(/^\d{2,3}(\s.*)?$/, 'Ange ISO 4063-kod, till exempel 135.')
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
        ctx.addIssue({ code: 'custom', path: [max], message: 'Max måste vara minst lika stort som min.' })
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
    message: 'Signera i rutan för att godkänna.',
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
    if (!d.action) ctx.addIssue({ code: 'custom', path: ['action'], message: 'Beskriv vilken åtgärd som gjordes.' })
    if (!d.responsible_user_id)
      ctx.addIssue({ code: 'custom', path: ['responsible_user_id'], message: 'Välj vem som är ansvarig.' })
    if (!d.signature_path) ctx.addIssue({ code: 'custom', path: ['signature_path'], message: 'Signera i rutan.' })
  })

export const hotWorkSafetyItemSchema = z.object({
  id: required('Regel-ID', 50),
  ruleNumber: required('Regelnummer', 50),
  label: required('Regeltext', 500),
  checked: z.boolean(),
})

export const hotWorkPermitSchema = z
  .object({
    project_id: z.uuid({ error: 'Välj projekt' }),
    permit_number: required('Tillståndsnummer', 80),
    workplace_location: required('Arbetsplats / Zon', 200),
    work_method: required('Arbetsmetod', 150),
    valid_from: required('Giltig från', 80),
    valid_until: required('Giltig till', 80),
    operator_name: required('Hetarbetare', 150),
    operator_cert_id: required('Certifikat-ID för hetarbetare', 80),
    operator_cert_valid_until: date('Certifikatets giltighetsdatum'),
    operator_cert_source: choice(HOT_WORK_CERT_SOURCES, 'Välj verifieringskälla för hetarbetare'),
    operator_cert_confirmed: z.literal(true, {
      error: 'Bekräfta att du har kontrollerat hetarbetarens certifikat.',
    }),
    fire_watch_name: required('Brandvakt', 150),
    fire_watch_cert_id: required('Certifikat-ID för brandvakt', 80),
    fire_watch_cert_valid_until: optional(20),
    fire_watch_cert_source: choice(HOT_WORK_CERT_SOURCES, 'Välj verifieringskälla för brandvakt'),
    fire_watch_cert_confirmed: z.literal(true, {
      error: 'Bekräfta att du har kontrollerat brandvaktens certifikat.',
    }),
    fire_watch_user_id: optionalId,
    extinguisher_spec: required('Släckutrustning', 200),
    post_watch_regulation: optional(200).transform((v) => v ?? 'SBF 2023:1 (minst 60 min)'),
    post_watch_minutes: z
      .number()
      .int()
      .min(15, 'Efterbevakningstiden måste vara minst 15 minuter enligt tillämplig regel')
      .max(1440, 'Efterbevakningstiden kan inte överstiga 1440 minuter (24 timmar)'),
    checklist: z.array(hotWorkSafetyItemSchema).min(6, 'Alla obligatoriska säkerhetsregler måste ingå'),
    notes: optional(),
    signature_path: signaturePath,
  })
  .superRefine((d, ctx) => {
    if (d.operator_cert_source === 'external_api') {
      ctx.addIssue({
        code: 'custom',
        path: ['operator_cert_source'],
        message: 'Välj en manuell kontroll som källa för certifikatet.',
      })
    }
    if (d.fire_watch_cert_source === 'external_api') {
      ctx.addIssue({
        code: 'custom',
        path: ['fire_watch_cert_source'],
        message: 'Välj en manuell kontroll som källa för certifikatet.',
      })
    }
    const fromTime = new Date(d.valid_from).getTime()
    const untilTime = new Date(d.valid_until).getTime()
    if (Number.isNaN(fromTime) || Number.isNaN(untilTime) || untilTime <= fromTime) {
      ctx.addIssue({
        code: 'custom',
        path: ['valid_until'],
        message: 'Välj en sluttid som ligger efter starttiden.',
      })
    }
    if (!d.checklist.every((item) => item.checked === true)) {
      ctx.addIssue({
        code: 'custom',
        path: ['checklist'],
        message: 'Kryssa i alla säkerhetsregler när du har kontrollerat dem på plats.',
      })
    }
    if (!d.signature_path) {
      ctx.addIssue({
        code: 'custom',
        path: ['signature_path'],
        message: 'Signera i rutan innan du utfärdar tillståndet.',
      })
    }
  })

export const hotWorkStartFireWatchSchema = z.object({
  permit_id: z.uuid({ error: 'Tillståndet hittades inte. Ladda om sidan.' }),
})

export const hotWorkFireWatchSchema = z
  .object({
    permit_id: z.uuid({ error: 'Tillståndet hittades inte. Ladda om sidan.' }),
    post_watch_notes: optional(1000),
    signature_path: signaturePath,
  })
  .refine((d) => Boolean(d.signature_path), {
    path: ['signature_path'],
    message: 'Signera i rutan innan du avslutar efterbevakningen.',
  })

export const hotWorkRevokeSchema = z.object({
  permit_id: z.uuid({ error: 'Tillståndet hittades inte. Ladda om sidan.' }),
  reason: required('Orsak till återkallelse', 500),
})

export const createUserSchema = z.object({
  email: z.email({ error: 'Skriv e-postadressen som namn@foretag.se.' }),
  full_name: required('Namn'),
  role: choice(ROLES, 'Välj roll'),
  password: z.string().min(10, 'Använd minst 10 tecken i lösenordet.'),
})

export const updateRoleSchema = z.object({ user_id: z.uuid(), role: choice(ROLES, 'Välj roll') })

export const setUserActiveSchema = z.object({ user_id: z.uuid(), active: z.boolean() })

const newPassword = z.string().min(10, 'Använd minst 10 tecken i lösenordet.').max(72, 'Använd högst 72 tecken i lösenordet.')

export const resetPasswordSchema = z.object({ user_id: z.uuid(), password: newPassword })

export const changePasswordSchema = z
  .object({ password: newPassword, confirm: z.string() })
  .refine((d) => d.password === d.confirm, { path: ['confirm'], message: 'Skriv samma lösenord i båda fälten.' })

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
