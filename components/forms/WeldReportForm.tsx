'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createWeldReport } from '@/app/actions/records'
import { PhotoInput } from '@/components/PhotoInput'
import { SignaturePad, type SignatureHandle } from '@/components/SignaturePad'
import { Button, Card, Field, FormMessage, LinkButton } from '@/components/ui'
import { checkAgainstWps, formatNumber, heatInput, wpsSummary } from '@/lib/heat-input'
import { statusLabel, WELD_METHODS } from '@/lib/labels'
import { requiresSignature, weldStatusesFor } from '@/lib/permissions'
import { isRequired, type FormSettings } from '@/lib/form-settings'
import type { AppUser, Wps } from '@/lib/types'
import { QuickChips, SelectField, StatusChoice, Suggestions, TextArea, TextField } from './fields'
import { DraftNotice, useDraft } from './use-draft'
import { formValues, today, useSubmit } from './use-submit'

const BASE_MATERIALS = ['S355J2', 'S355J2+N', 'S235JR', 'EN 1.4404', 'EN 1.4301']
const FILLER_MATERIALS = ['OK AristoRod 12.50 Ø1,2', 'OK Tubrod 15.14 Ø1,2', 'OK Tigrod 316L Ø2,0', 'OK 48.00 Ø3,2']
const VISUAL_PRESETS = [
  'Utan anmärkning enligt EN ISO 5817 nivå B (EXC3)',
  'Utan anmärkning enligt EN ISO 5817 nivå C (EXC2)',
  'Utan anmärkning enligt EN ISO 5817 nivå D (EXC1)',
  'Mindre avvikelse identifierad – kräver efterbearbetning',
]
const OTHER = 'other'
const PROCESS_FIELDS = ['current_a', 'voltage_v', 'weld_length_mm', 'arc_time_s', 'thickness_mm', 'preheat_c', 'interpass_c']
const DEFORMATION_FIELDS = ['distortion_mm', 'straightening_min', 'weld_sequence', 'clamped']

// Tal ur ett textfält; tomt eller ogiltigt ger null.
function toNumber(v: string | undefined) {
  if (!v?.trim()) return null
  const n = Number(v.trim().replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

// Beskrivning till avvikelseflödet när svetsen ligger utanför WPS:en.
const deviationText = (reference: string, warnings: string[]) =>
  `Svets utanför ${reference}:\n${warnings.map((w) => `- ${w}`).join('\n')}`

export function WeldReportForm({
  projectId,
  user,
  colleagues,
  settings,
  wpsList,
}: {
  projectId: string
  user: AppUser
  colleagues: Pick<AppUser, 'id' | 'full_name'>[]
  settings: FormSettings
  wpsList: Wps[]
}) {
  const router = useRouter()
  const draft = useDraft(`draft:weld:${projectId}`, user.id)
  const req = (field: string) => isRequired(settings, 'weld_report', field)
  const methods = settings.presets.methods.length ? settings.presets.methods : WELD_METHODS

  const { pending, errors, message, submit } = useSubmit()
  const [photos, setPhotos] = useState<string[]>([])
  const [uploading, setUploading] = useState(false)
  const [status, setStatus] = useState('pending')
  const [values, setValues] = useState<Record<string, string>>({})
  const [savedWarnings, setSavedWarnings] = useState<{ id: string; reference: string; warnings: string[] } | null>(null)
  const signature = useRef<SignatureHandle>(null)

  // Formuläret är okontrollerat (utkastet skriver direkt i fälten); läs om värdena vid ändring.
  const sync = () => {
    if (draft.ref.current) setValues(formValues(draft.ref.current))
  }
  useEffect(sync, [])

  const hasRegister = wpsList.length > 0
  const wpsChoice = values.wps_id ?? ''
  const wps = wpsList.find((w) => w.id === wpsChoice) ?? null
  const showFreeText = !hasRegister || wpsChoice === OTHER

  const process = {
    welding_method: values.welding_method ?? null,
    current_a: toNumber(values.current_a),
    voltage_v: toNumber(values.voltage_v),
    weld_length_mm: toNumber(values.weld_length_mm),
    arc_time_s: toNumber(values.arc_time_s),
    thickness_mm: toNumber(values.thickness_mm),
    preheat_c: toNumber(values.preheat_c),
    interpass_c: toNumber(values.interpass_c),
  }
  const q = heatInput(process, wps?.welding_method)
  const warnings = wps ? checkAgainstWps({ ...process, heat_input_kj_mm: q }, wps) : []

  function onWpsChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const chosen = wpsList.find((w) => w.id === e.target.value)
    const method = e.currentTarget.form?.elements.namedItem('welding_method') as HTMLInputElement | null
    if (chosen && method && !method.value.trim())
      method.value = WELD_METHODS.find((m) => m.startsWith(`${chosen.welding_method} `)) ?? chosen.welding_method
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const { wps_id, ...rest } = formValues(e.currentTarget)
    const reference = wps?.reference ?? rest.wps_reference
    submit(
      async () => {
        const signature_path = requiresSignature(status) ? await signature.current?.upload(user.company_id) : null
        return createWeldReport({
          ...rest,
          wps_id: wps_id === OTHER ? null : wps_id,
          wps_reference: reference,
          project_id: projectId,
          status,
          photo_urls: photos,
          signature_path,
        })
      },
      (r) => {
        draft.clear()
        const outside = r.warnings ?? []
        const description = outside.length ? `&description=${encodeURIComponent(deviationText(reference, outside))}` : ''
        if (status === 'deviation') router.push(`/projects/${projectId}/deviations/new?weld_report_id=${r.id}${description}`)
        else if (outside.length) {
          setSavedWarnings({ id: r.id!, reference, warnings: outside })
          window.scrollTo({ top: 0, behavior: 'smooth' })
        } else router.push(`/projects/${projectId}?saved=weld`)
      },
    )
  }

  if (savedWarnings) {
    const { id, reference, warnings: outside } = savedWarnings
    return (
      <Card className="space-y-4" role="status">
        <p className="font-semibold">
          Protokollet är sparat. {outside.length === 1 ? 'En parameter' : `${outside.length} parametrar`} ligger utanför{' '}
          {reference}.
        </p>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {outside.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
        <p className="text-sm text-muted">Vill du registrera en avvikelse? Beskrivningen fylls i åt dig.</p>
        <div className="flex flex-wrap gap-2">
          <LinkButton
            href={`/projects/${projectId}/deviations/new?weld_report_id=${id}&description=${encodeURIComponent(deviationText(reference, outside))}`}
          >
            Skapa avvikelse
          </LinkButton>
          <LinkButton href={`/projects/${projectId}?saved=weld`} variant="secondary">
            Till projektet
          </LinkButton>
        </div>
      </Card>
    )
  }

  return (
    <form ref={draft.ref} onSubmit={onSubmit} onInput={sync} onChange={sync} noValidate className="space-y-5">
      {draft.restored && (
        <DraftNotice
          onDiscard={() => {
            draft.discard()
            sync()
          }}
        />
      )}
      <FormMessage message={message} />

      <div className="grid gap-5 sm:grid-cols-2">
        <TextField name="drawing_position" label="Ritning / position" required placeholder="t.ex. R-102 pos 4" error={errors.drawing_position} />

        {hasRegister && (
          <SelectField
            name="wps_id"
            label="WPS"
            required
            placeholder="Välj WPS…"
            options={[...wpsList.map((w): [string, string] => [w.id, w.reference]), [OTHER, 'Annan WPS (fritext)']]}
            onChange={onWpsChange}
            hint={wps ? wpsSummary(wps) : undefined}
            error={errors.wps_id ?? (showFreeText ? undefined : errors.wps_reference)}
          />
        )}
        {showFreeText && (
          <div>
            <TextField name="wps_reference" label="WPS-referens" required list="wps-presets" placeholder="t.ex. WPS-135-01" error={errors.wps_reference} />
            <Suggestions id="wps-presets" values={settings.presets.wps} />
            <QuickChips
              targetName="wps_reference"
              values={settings.presets.wps.length ? settings.presets.wps.slice(0, 6) : ['WPS-135-BW-01', 'WPS-135-FW-02', 'WPS-136-FW-01', 'WPS-141-TIG-01']}
            />
          </div>
        )}

        <SelectField
          name="welder_id"
          label="Svetsare"
          required
          defaultValue={user.id}
          options={colleagues.map((c) => [c.id, c.full_name])}
          error={errors.welder_id}
        />
        <TextField name="welder_certificate" label="Svetsarcertifikat" required={req('welder_certificate')} placeholder="t.ex. EN ISO 9606-1" error={errors.welder_certificate} />

        <TextField name="weld_date" label="Svetsdatum" type="date" required defaultValue={today()} error={errors.weld_date} />

        <div>
          <TextField name="welding_method" label="Svetsmetod" required list="weld-methods" placeholder="t.ex. 135 MAG" error={errors.welding_method} />
          <Suggestions id="weld-methods" values={methods} />
          <QuickChips targetName="welding_method" values={methods.slice(0, 5)} />
        </div>

        <div>
          <TextField name="base_material" label="Grundmaterial" required={req('base_material')} placeholder="t.ex. S355J2" error={errors.base_material} />
          <QuickChips targetName="base_material" values={BASE_MATERIALS} />
        </div>

        <div>
          <TextField name="filler_material" label="Tillsatsmaterial" required={req('filler_material')} placeholder="t.ex. G3Si1 Ø1,2" error={errors.filler_material} />
          <QuickChips targetName="filler_material" values={FILLER_MATERIALS} />
        </div>
      </div>

      <Section
        title="Processdata"
        summary={q != null ? `Sträckenergi ${formatNumber(q)} kJ/mm` : undefined}
        errors={errors}
        fields={PROCESS_FIELDS}
        required={PROCESS_FIELDS.some(req)}
      >
        <p className="text-sm text-muted">Ange svetslängd och båglängdstid. Sträckenergin räknas ut enligt EN 1011-1.</p>
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
          <NumberField name="current_a" label="Ström (A)" required={req('current_a')} error={errors.current_a} />
          <NumberField name="voltage_v" label="Spänning (V)" required={req('voltage_v')} error={errors.voltage_v} />
          <NumberField name="weld_length_mm" label="Svetslängd (mm)" required={req('weld_length_mm')} error={errors.weld_length_mm} />
          <NumberField name="arc_time_s" label="Båglängdstid (s)" required={req('arc_time_s')} error={errors.arc_time_s} />
          <NumberField name="thickness_mm" label="Godstjocklek (mm)" required={req('thickness_mm')} error={errors.thickness_mm} />
          <NumberField name="preheat_c" label="Förvärmning (°C)" required={req('preheat_c')} error={errors.preheat_c} />
          <NumberField name="interpass_c" label="Interpass (°C)" required={req('interpass_c')} error={errors.interpass_c} />
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Sträckenergi</p>
            <p className="flex min-h-12 items-center text-lg font-semibold" aria-live="polite">
              {q != null ? `${formatNumber(q)} kJ/mm` : '–'}
            </p>
          </div>
        </div>
      </Section>
      {warnings.length > 0 && (
        <div role="alert" className="rounded-lg border border-warn/40 bg-warn/10 p-3 text-sm">
          <p className="font-semibold text-warn">Utanför {wps!.reference}</p>
          <ul className="mt-1 list-disc pl-5">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
          <p className="mt-1 text-muted">Du kan spara ändå och registrera en avvikelse efteråt.</p>
        </div>
      )}

      <Section title="Deformation" errors={errors} fields={DEFORMATION_FIELDS} required={DEFORMATION_FIELDS.some(req)}>
        <div className="grid gap-5 sm:grid-cols-2">
          <NumberField name="distortion_mm" label="Uppmätt deformation (mm)" required={req('distortion_mm')} error={errors.distortion_mm} />
          <NumberField name="straightening_min" label="Riktningstid (min)" required={req('straightening_min')} error={errors.straightening_min} />
          <TextField name="weld_sequence" label="Svetsordning" required={req('weld_sequence')} placeholder="t.ex. från mitten och ut, växelvis" error={errors.weld_sequence} />
          <SelectField
            name="clamped"
            label="Fastspänd under svetsning"
            required={req('clamped')}
            placeholder="Ej angivet"
            options={[
              ['true', 'Ja'],
              ['false', 'Nej'],
            ]}
            error={errors.clamped}
          />
        </div>
      </Section>

      <div>
        <TextArea
          name="visual_inspection_result"
          label="Resultat visuell kontroll (EN ISO 5817)"
          required
          rows={2}
          placeholder="t.ex. Utan anmärkning enligt EN ISO 5817 nivå C"
          error={errors.visual_inspection_result}
        />
        <QuickChips targetName="visual_inspection_result" values={VISUAL_PRESETS} />
      </div>

      <Field name="photo_urls" label="Bilder" required={req('photo_urls')} error={errors.photo_urls}>
        <PhotoInput
          folder={`${user.company_id}/${projectId}`}
          onChange={setPhotos}
          onBusyChange={setUploading}
          invalid={!!errors.photo_urls}
        />
      </Field>

      <TextArea name="notes" label="Anteckningar" required={req('notes')} error={errors.notes} />

      <StatusChoice
        name="status"
        label="Status"
        value={status}
        onChange={setStatus}
        options={weldStatusesFor(user.role).map((s) => [s, statusLabel[s]])}
        error={errors.status}
      />

      {requiresSignature(status) && (
        <Field name="signature" label="Signatur" required error={errors.signature_path}>
          <SignaturePad ownSignature ref={signature} name="signature" invalid={!!errors.signature_path} />
        </Field>
      )}

      <Button type="submit" disabled={pending || uploading} className="w-full">
        {uploading ? 'Väntar på bilder…' : pending ? 'Sparar…' : 'Spara svetsprotokoll'}
      </Button>
    </form>
  )
}

function NumberField(props: { name: string; label: string; required?: boolean; error?: string }) {
  return <TextField {...props} inputMode="decimal" autoComplete="off" />
}

// Hopfällbar sektion, stängd som standard. Öppen om företaget kräver något fält i den
// eller om ett fält har fel.
function Section({
  title,
  summary,
  errors,
  fields,
  required,
  children,
}: {
  title: string
  summary?: string
  errors: Record<string, string>
  fields: string[]
  required: boolean
  children: React.ReactNode
}) {
  const open = required || fields.some((f) => errors[f])
  return (
    <details open={open || undefined} className="group rounded-xl border border-line bg-surface">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 font-semibold">
        <span>
          {title}
          {!required && <span className="font-normal text-muted"> (valfritt)</span>}
        </span>
        <span className="flex items-center gap-3 text-sm font-normal text-muted">
          {summary}
          <span aria-hidden className="transition-transform group-open:rotate-180">
            ▾
          </span>
        </span>
      </summary>
      <div className="space-y-4 border-t border-line p-4">{children}</div>
    </details>
  )
}
