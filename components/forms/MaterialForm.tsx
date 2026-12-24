'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createMaterial } from '@/app/actions/records'
import { PhotoInput } from '@/components/PhotoInput'
import { SignaturePad, type SignatureHandle } from '@/components/SignaturePad'
import { Button, Field, FormMessage } from '@/components/ui'
import { certificateTypeLabel, statusLabel } from '@/lib/labels'
import { materialStatusesFor, requiresSignature } from '@/lib/permissions'
import { isRequired, type FormSettings } from '@/lib/form-settings'
import { CERTIFICATE_TYPES, type Role } from '@/lib/types'
import { QuickChips, SelectField, StatusChoice, Suggestions, TextArea, TextField } from './fields'
import { DraftNotice, useDraft } from './use-draft'
import { formValues, today, useSubmit } from './use-submit'

const MATERIAL_TYPES = ['Plåt', 'HEA-balk', 'HEB-balk', 'IPE-balk', 'KKR / Profilrör', 'Rundstång']
const MATERIAL_GRADES = ['S355J2', 'S355J2+N', 'S235JR', 'EN 1.4404', 'EN 1.4301']

export function MaterialForm({
  projectId,
  companyId,
  userId,
  role,
  settings,
}: {
  projectId: string
  companyId: string
  userId: string
  role: Role
  settings: FormSettings
}) {
  const router = useRouter()
  const draft = useDraft(`draft:material:${projectId}`, userId)
  const req = (field: string) => isRequired(settings, 'material', field)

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
        const signature_path = requiresSignature(status) ? await signature.current?.upload(companyId) : null
        return createMaterial({ ...values, project_id: projectId, status, photo_urls: photos, signature_path })
      },
      (r) => {
        draft.clear()
        router.push(
          status === 'deviation'
            ? `/projects/${projectId}/deviations/new?material_id=${r.id}`
            : `/projects/${projectId}?saved=material`,
        )
      },
    )
  }

  return (
    <form ref={draft.ref} onSubmit={onSubmit} noValidate className="space-y-5">
      {draft.restored && <DraftNotice onDiscard={draft.discard} />}
      <FormMessage message={message} />

      <div>
        <TextField name="supplier" label="Leverantör" required list="supplier-presets" error={errors.supplier} autoComplete="organization" />
        <Suggestions id="supplier-presets" values={settings.presets.suppliers} />
        <QuickChips targetName="supplier" values={settings.presets.suppliers.length ? settings.presets.suppliers.slice(0, 5) : ['Tibnor AB', 'BE Group', 'Stena Stål', 'Ahlsell']} />
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <TextField name="delivery_date" label="Leveransdatum" type="date" required defaultValue={today()} error={errors.delivery_date} />

        <div>
          <TextField name="material_type" label="Materialtyp" required placeholder="t.ex. Plåt, Rör, HEA" error={errors.material_type} />
          <QuickChips targetName="material_type" values={MATERIAL_TYPES} />
        </div>

        <div>
          <TextField name="grade" label="Kvalitet / Stålsort" required placeholder="t.ex. S355J2+N" error={errors.grade} />
          <QuickChips targetName="grade" values={MATERIAL_GRADES} />
        </div>

        <TextField name="dimension" label="Dimension" required={req('dimension')} placeholder="t.ex. 10 × 2000 × 6000" error={errors.dimension} />
        <TextField name="charge_number" label="Chargenummer" required error={errors.charge_number} />
        <SelectField
          name="certificate_type"
          label="Certifikattyp (EN 10204)"
          required
          placeholder="Välj…"
          defaultValue="3.1"
          options={CERTIFICATE_TYPES.map((t) => [t, certificateTypeLabel[t]])}
          error={errors.certificate_type}
        />
        <TextField name="certificate_number" label="Certifikatnummer" required={req('certificate_number')} error={errors.certificate_number} />
      </div>

      <Field name="photo_urls" label="Foto på märkning eller certifikat" required error={errors.photo_urls}>
        <PhotoInput
          folder={`${companyId}/${projectId}`}
          onChange={setPhotos}
          onBusyChange={setUploading}
          invalid={!!errors.photo_urls}
        />
      </Field>

      <TextArea name="notes" label="Anteckningar" required={req('notes')} error={errors.notes} />

      <StatusChoice
        name="status"
        label="Resultat av kontrollen"
        value={status}
        onChange={setStatus}
        options={materialStatusesFor(role).map((s) => [s, statusLabel[s]])}
        error={errors.status}
      />

      {requiresSignature(status) && (
        <Field name="signature" label="Signatur" required error={errors.signature_path}>
          <SignaturePad ownSignature ref={signature} name="signature" invalid={!!errors.signature_path} />
        </Field>
      )}

      <Button type="submit" disabled={pending || uploading} className="w-full">
        {uploading ? 'Väntar på bilder…' : pending ? 'Sparar…' : 'Spara materialkontroll'}
      </Button>
    </form>
  )
}
