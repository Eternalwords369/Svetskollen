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
import { SelectField, StatusChoice, Suggestions, TextArea, TextField } from './fields'
import { DraftNotice, useDraft } from './use-draft'
import { formValues, today, useSubmit } from './use-submit'

const METHODS = ['111 MMA', '135 MAG', '136 MAG rörtråd', '138 MAG metallpulvertråd', '141 TIG', '131 MIG', '121 Pulverbåge']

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
        <TextField name="wps_reference" label="WPS-referens" required list="wps-presets" placeholder="t.ex. WPS-135-01" error={errors.wps_reference} />
        <Suggestions id="wps-presets" values={settings.presets.wps} />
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
        <TextField name="welding_method" label="Svetsmetod" required list="weld-methods" placeholder="t.ex. 135 MAG" error={errors.welding_method} />
        <Suggestions id="weld-methods" values={methods} />
        <TextField name="base_material" label="Grundmaterial" required={req('base_material')} placeholder="t.ex. S355J2" error={errors.base_material} />
        <TextField name="filler_material" label="Tillsatsmaterial" required={req('filler_material')} placeholder="t.ex. G3Si1 Ø1,2" error={errors.filler_material} />
      </div>
      <TextArea
        name="visual_inspection_result"
        label="Resultat visuell kontroll"
        required
        rows={2}
        placeholder="t.ex. Utan anmärkning enligt EN ISO 5817 nivå C"
        error={errors.visual_inspection_result}
      />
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
