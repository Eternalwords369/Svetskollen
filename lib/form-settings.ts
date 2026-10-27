// Formulärinställningar per företag. Lagras som jsonb i companies.form_settings.
import { z } from 'zod'

export const FORMS = ['material', 'weld_report', 'deviation'] as const
export type FormKey = (typeof FORMS)[number]

export const formLabel: Record<FormKey, string> = {
  material: 'Materialkontroll',
  weld_report: 'Svetsprotokoll',
  deviation: 'Avvikelse',
}

// Valfria fält som admin kan göra obligatoriska.
export const OPTIONAL_FIELDS: Record<FormKey, Record<string, string>> = {
  material: { dimension: 'Dimension', certificate_number: 'Certifikatnummer', notes: 'Anteckningar' },
  weld_report: {
    welder_certificate: 'Svetsarcertifikat',
    base_material: 'Grundmaterial',
    filler_material: 'Tillsatsmaterial',
    photo_urls: 'Bilder',
    notes: 'Anteckningar',
    wps_id: 'WPS ur registret',
    current_a: 'Ström',
    voltage_v: 'Spänning',
    weld_length_mm: 'Svetslängd',
    arc_time_s: 'Båglängdstid',
    thickness_mm: 'Godstjocklek',
    preheat_c: 'Förvärmning',
    interpass_c: 'Interpasstemperatur',
    distortion_mm: 'Deformation',
    straightening_min: 'Riktningstid',
    weld_sequence: 'Svetsordning',
    clamped: 'Fastspänd',
  },
  deviation: { photo_urls: 'Bilder', action: 'Planerad åtgärd', responsible_user_id: 'Ansvarig' },
}

export const PRESETS = {
  wps: 'WPS-referenser',
  methods: 'Svetsmetoder',
  suppliers: 'Leverantörer',
} as const
export type PresetKey = keyof typeof PRESETS

const list = z.array(z.string().trim().min(1).max(100)).max(100, 'Max 100 rader per lista')

export const formSettingsSchema = z.object({
  required: z
    .object({
      material: z.array(z.string()).default([]),
      weld_report: z.array(z.string()).default([]),
      deviation: z.array(z.string()).default([]),
    })
    .default({ material: [], weld_report: [], deviation: [] }),
  presets: z
    .object({ wps: list.default([]), methods: list.default([]), suppliers: list.default([]) })
    .default({ wps: [], methods: [], suppliers: [] }),
})
export type FormSettings = z.output<typeof formSettingsSchema>

// Tål tomma eller gamla värden i databasen; okända fält filtreras bort.
export function readFormSettings(raw: unknown): FormSettings {
  const parsed = formSettingsSchema.safeParse(raw ?? {})
  const settings = parsed.success ? parsed.data : formSettingsSchema.parse({})
  for (const form of FORMS) {
    settings.required[form] = settings.required[form].filter((f) => f in OPTIONAL_FIELDS[form])
  }
  return settings
}

const isEmpty = (v: unknown) => v == null || v === '' || (Array.isArray(v) && v.length === 0)

// Fältfel för valfria fält som företaget har gjort obligatoriska.
export function missingRequired(form: FormKey, data: Record<string, unknown>, settings: FormSettings) {
  const errors: Record<string, string> = {}
  for (const field of settings.required[form]) {
    if (isEmpty(data[field])) errors[field] = `${OPTIONAL_FIELDS[form][field]} är obligatoriskt`
  }
  return errors
}

export const isRequired = (settings: FormSettings, form: FormKey, field: string) =>
  settings.required[form].includes(field)
