'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createWeldReport } from '@/app/actions/records'
import { PhotoInput } from '@/components/PhotoInput'
import { SignaturePad, type SignatureHandle } from '@/components/SignaturePad'
import { Button, Field, FormMessage } from '@/components/ui'
import { statusLabel } from '@/lib/labels'
import { requiresSignature, weldStatusesFor } from '@/lib/permissions'
import { isRequired, type FormSettings } from '@/lib/form-settings'
import type { AppUser } from '@/lib/types'
import { QuickChips, SelectField, StatusChoice, Suggestions, TextArea, TextField } from './fields'
import { DraftNotice, useDraft } from './use-draft'
import { formValues, today, useSubmit } from './use-submit'

const METHODS = ['111 MMA', '135 MAG', '136 MAG rörtråd', '138 MAG metallpulvertråd', '141 TIG', '131 MIG', '121 Pulverbåge']
const BASE_MATERIALS = ['S355J2', 'S355J2+N', 'S235JR', 'EN 1.4404', 'EN 1.4301']
const FILLER_MATERIALS = ['OK AristoRod 12.50 Ø1,2', 'OK Tubrod 15.14 Ø1,2', 'OK Tigrod 316L Ø2,0', 'OK 48.00 Ø3,2']
const VISUAL_PRESETS = [
  'Utan anmärkning enligt EN ISO 5817 nivå B (EXC3)',
  'Utan anmärkning enligt EN ISO 5817 nivå C (EXC2)',
  'Utan anmärkning enligt EN ISO 5817 nivå D (EXC1)',
  'Mindre avvikelse identifierad – kräver efterbearbetning',
]

export function WeldReportForm({
  projectId,
  user,
  colleagues,
  settings,
}: {
  projectId: string
  user: AppUser
  colleagues: Pick<AppUser, 'id' | 'full_name'>[]
  settings: FormSettings
}) {
  const router = useRouter()
  const draft = useDraft(`draft:weld:${projectId}`)
  const req = (field: string) => isRequired(settings, 'weld_report', field)
  const methods = settings.presets.methods.length ? settings.presets.methods : METHODS

  const { pending, errors, message, submit } = useSubmit()
  const [photos, setPhotos] = useState<string[]>([])
  const [uploading, setUploading] = useState(false)
  const [status, setStatus] = useState('pending')
  const signature = useRef<SignatureHandle>(null)

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const values = formValues(e.currentTarget)
    submit(
      async () => {
        const signature_path = requiresSignature(status) ? await signature.current?.upload(user.company_id) : null
        return createWeldReport({ ...values, project_id: projectId, status, photo_urls: photos, signature_path })
      },
      (r) => {
        draft.clear()
        router.push(
          status === 'deviation'
            ? `/projects/${projectId}/deviations/new?weld_report_id=${r.id}`
            : `/projects/${projectId}?saved=weld`,
        )
      },
    )
  }

  return (
    <form ref={draft.ref} onSubmit={onSubmit} noValidate className="space-y-5">
      {draft.restored && <DraftNotice onDiscard={draft.discard} />}
      <FormMessage message={message} />

      <div className="grid gap-5 sm:grid-cols-2">
        <TextField name="drawing_position" label="Ritning / position" required placeholder="t.ex. R-102 pos 4" error={errors.drawing_position} />

        <div>
          <TextField name="wps_reference" label="WPS-referens" required list="wps-presets" placeholder="t.ex. WPS-135-01" error={errors.wps_reference} />
          <Suggestions id="wps-presets" values={settings.presets.wps} />
          <QuickChips targetName="wps_reference" values={settings.presets.wps.length ? settings.presets.wps.slice(0, 6) : ['WPS-135-BW-01', 'WPS-135-FW-02', 'WPS-136-FW-01', 'WPS-141-TIG-01']} />
        </div>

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
          <SignaturePad ref={signature} name="signature" invalid={!!errors.signature_path} />
        </Field>
      )}

      <Button type="submit" disabled={pending || uploading} className="w-full">
        {uploading ? 'Väntar på bilder…' : pending ? 'Sparar…' : 'Spara svetsprotokoll'}
      </Button>
    </form>
  )
}
