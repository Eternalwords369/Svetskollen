'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { updateFormSettings } from '@/app/actions/settings'
import { Button, Card, FormMessage } from '@/components/ui'
import { FORMS, OPTIONAL_FIELDS, PRESETS, formLabel, type FormSettings, type PresetKey } from '@/lib/form-settings'
import { TextArea } from './fields'
import { useSubmit } from './use-submit'

const lines = (v: FormDataEntryValue | null) =>
  String(v ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

export function FormSettingsForm({ settings }: { settings: FormSettings }) {
  const router = useRouter()
  const { pending, errors, message, submit } = useSubmit()
  const [saved, setSaved] = useState(false)

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    const input = {
      required: Object.fromEntries(FORMS.map((f) => [f, fd.getAll(`required.${f}`).map(String)])),
      presets: Object.fromEntries(Object.keys(PRESETS).map((k) => [k, lines(fd.get(`presets.${k}`))])),
    }
    setSaved(false)
    submit(
      () => updateFormSettings(input),
      () => {
        setSaved(true)
        router.refresh()
      },
    )
  }

  return (
    <form onSubmit={onSubmit} className="space-y-6">
      <FormMessage message={message} />
      {saved && <p className="rounded-lg bg-ok/10 p-3 text-sm font-medium text-ok">Formulärinställningarna är sparade.</p>}

      <Card className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold">Extra obligatoriska fält</h2>
          <p className="text-sm text-muted">Fälten är valfria som standard. Markera dem som era kunder kräver.</p>
        </div>
        <div className="grid gap-5 sm:grid-cols-3">
          {FORMS.map((form) => (
            <fieldset key={form} className="space-y-1">
              <legend className="mb-1 font-medium">{formLabel[form]}</legend>
              {Object.entries(OPTIONAL_FIELDS[form]).map(([field, label]) => (
                <label key={field} className="flex min-h-11 items-center gap-3">
                  <input
                    type="checkbox"
                    name={`required.${form}`}
                    value={field}
                    defaultChecked={settings.required[form].includes(field)}
                    className="h-5 w-5 accent-accent"
                  />
                  {label}
                </label>
              ))}
            </fieldset>
          ))}
        </div>
      </Card>

      <Card className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold">Förval</h2>
          <p className="text-sm text-muted">En rad per värde. Visas som förslag när fältet fylls i, men annat värde går också att skriva.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {(Object.keys(PRESETS) as PresetKey[]).map((key) => (
            <TextArea
              key={key}
              name={`presets.${key}`}
              label={PRESETS[key]}
              rows={6}
              defaultValue={settings.presets[key].join('\n')}
              error={errors.presets}
            />
          ))}
        </div>
      </Card>

      <Button type="submit" disabled={pending}>
        {pending ? 'Sparar…' : 'Spara formulärinställningar'}
      </Button>
    </form>
  )
}
