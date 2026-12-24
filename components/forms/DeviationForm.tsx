'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createDeviation } from '@/app/actions/records'
import { PhotoInput } from '@/components/PhotoInput'
import { Button, Field, FormMessage } from '@/components/ui'
import { deviationTypeLabel, dispositionLabel } from '@/lib/labels'
import { isRequired, type FormSettings } from '@/lib/form-settings'
import { DEVIATION_TYPES, DISPOSITIONS } from '@/lib/types'
import { SelectField, StatusChoice, TextArea } from './fields'
import { DraftNotice, useDraft } from './use-draft'
import { formValues, useSubmit } from './use-submit'

type Option = { id: string; label: string }

export function DeviationForm({
  projectId,
  companyId,
  userId,
  colleagues,
  materials,
  weldReports,
  linked,
  description,
  settings,
}: {
  projectId: string
  companyId: string
  userId: string
  colleagues: { id: string; full_name: string }[]
  materials: Option[]
  weldReports: Option[]
  linked?: string // "m:<id>" eller "w:<id>"
  description?: string // förifylld, t.ex. avvikande parametrar mot WPS
  settings: FormSettings
}) {
  const router = useRouter()
  // Med förifylld beskrivning får utkastet en egen nyckel, så att ett äldre utkast inte skriver över den.
  const draft = useDraft(`draft:deviation:${projectId}${description ? `:${linked}` : ''}`, userId)
  const req = (field: string) => isRequired(settings, 'deviation', field)
  const { pending, errors, message, submit } = useSubmit()
  const [photos, setPhotos] = useState<string[]>([])
  const [uploading, setUploading] = useState(false)
  const [disposition, setDisposition] = useState('')

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const { link, ...values } = formValues(e.currentTarget)
    submit(
      () =>
        createDeviation({
          ...values,
          disposition,
          project_id: projectId,
          material_id: link?.startsWith('m:') ? link.slice(2) : null,
          weld_report_id: link?.startsWith('w:') ? link.slice(2) : null,
          photo_urls: photos,
        }),
      () => {
        draft.clear()
        router.push(`/projects/${projectId}?saved=deviation`)
      },
    )
  }

  const linkError = errors.material_id ?? errors.weld_report_id
  return (
    <form ref={draft.ref} onSubmit={onSubmit} noValidate className="space-y-5">
      {draft.restored && <DraftNotice onDiscard={draft.discard} />}
      <FormMessage message={message} />
      <div className="grid gap-5 sm:grid-cols-2">
        <SelectField
          name="type"
          label="Typ av avvikelse"
          required
          placeholder="Välj…"
          defaultValue={linked?.startsWith('m:') ? 'material' : linked?.startsWith('w:') ? 'weld' : ''}
          options={DEVIATION_TYPES.map((t) => [t, deviationTypeLabel[t]])}
          error={errors.type}
        />
        <Field name="link" label="Gäller" error={linkError}>
          <select id="link" name="link" defaultValue={linked ?? ''} className="block w-full min-h-12 rounded-lg border border-line bg-surface px-3">
            <option value="">Hela projektet / fristående</option>
            {materials.length > 0 && (
              <optgroup label="Material">
                {materials.map((m) => (
                  <option key={m.id} value={`m:${m.id}`}>
                    {m.label}
                  </option>
                ))}
              </optgroup>
            )}
            {weldReports.length > 0 && (
              <optgroup label="Svetsprotokoll">
                {weldReports.map((w) => (
                  <option key={w.id} value={`w:${w.id}`}>
                    {w.label}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </Field>
      </div>
      <TextArea
        name="description"
        label="Beskrivning"
        required
        rows={4}
        defaultValue={description}
        placeholder="Vad är fel, var och hur upptäcktes det?"
        error={errors.description}
      />
      <Field name="photo_urls" label="Bilder" required={req('photo_urls')} error={errors.photo_urls}>
        <PhotoInput
          folder={`${companyId}/${projectId}`}
          onChange={setPhotos}
          onBusyChange={setUploading}
          invalid={!!errors.photo_urls}
        />
      </Field>
      <StatusChoice
        name="disposition"
        label="Disposition"
        required
        value={disposition}
        onChange={setDisposition}
        options={DISPOSITIONS.map((d) => [d, dispositionLabel[d]])}
        error={errors.disposition}
      />
      <TextArea name="action" label="Planerad åtgärd" required={req('action')} error={errors.action} />
      <SelectField
        name="responsible_user_id"
        label="Ansvarig"
        required={req('responsible_user_id')}
        placeholder="Ingen vald ännu"
        options={colleagues.map((c) => [c.id, c.full_name])}
        error={errors.responsible_user_id}
      />
      <Button type="submit" disabled={pending || uploading} className="w-full">
        {uploading ? 'Väntar på bilder…' : pending ? 'Sparar…' : 'Registrera avvikelse'}
      </Button>
    </form>
  )
}
