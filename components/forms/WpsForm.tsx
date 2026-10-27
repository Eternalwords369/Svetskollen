'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createWps, updateWps } from '@/app/actions/wps'
import { Button, FormMessage } from '@/components/ui'
import { WELD_METHODS } from '@/lib/labels'
import type { Wps } from '@/lib/types'
import { Suggestions, TextArea, TextField } from './fields'
import { formValues, useSubmit } from './use-submit'

const num = (v: number | null | undefined) => (v == null ? '' : String(v).replace('.', ','))

const RANGES = [
  ['thickness', 'Godstjocklek', 'mm'],
  ['current', 'Ström', 'A'],
  ['voltage', 'Spänning', 'V'],
  ['heat_input', 'Sträckenergi', 'kJ/mm'],
] as const

const rangeField = (key: (typeof RANGES)[number][0], unit: string, end: 'min' | 'max') =>
  `${key}_${end}_${unit === 'kJ/mm' ? 'kj_mm' : unit.toLowerCase()}` as keyof Wps

// Skapa ny WPS eller ändra befintlig. En WPS som används i svetsprotokoll har låsta intervall.
export function WpsForm({ wps, locked = false }: { wps?: Wps; locked?: boolean }) {
  const router = useRouter()
  const { pending, errors, message, submit } = useSubmit()
  const [active, setActive] = useState(wps?.active ?? true)
  const [saved, setSaved] = useState(false)

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const values = { ...formValues(form), active: String(active) }
    setSaved(false)
    submit(
      () => (wps ? updateWps(wps.id, values) : createWps(values)),
      () => {
        if (!wps) form.reset()
        setSaved(true)
        router.refresh()
      },
    )
  }

  const decimal = { inputMode: 'decimal' as const, readOnly: locked, autoComplete: 'off' }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <FormMessage message={message} />
      {saved && (
        <p role="status" className="rounded-lg bg-ok/10 p-3 text-sm font-medium text-ok">
          {wps ? 'WPS:en är sparad.' : 'WPS:en är tillagd.'}
        </p>
      )}
      {locked && (
        <p className="rounded-lg border border-line bg-canvas p-3 text-sm text-muted">
          WPS:en används i svetsprotokoll, så referens, metod och intervall är låsta. Behöver kraven ändras: lägg upp en ny
          revision och avaktivera den här.
        </p>
      )}
      <div className="grid gap-5 sm:grid-cols-3">
        <TextField name="reference" label="WPS-referens" required readOnly={locked} defaultValue={wps?.reference} placeholder="t.ex. WPS-135-03" error={errors.reference} />
        <TextField
          name="welding_method"
          label="Svetsmetod (ISO 4063)"
          required
          readOnly={locked}
          list="wps-methods"
          defaultValue={wps?.welding_method}
          placeholder="t.ex. 135"
          error={errors.welding_method}
        />
        <Suggestions id="wps-methods" values={WELD_METHODS} />
        <TextField
          name="base_material_group"
          label="Materialgrupp"
          readOnly={locked}
          defaultValue={wps?.base_material_group ?? ''}
          placeholder="t.ex. 1.2 (S355)"
          hint="Enligt ISO/TR 15608"
          error={errors.base_material_group}
        />
      </div>

      <fieldset className="space-y-3">
        <legend className="mb-1 font-medium">Tillåtna intervall</legend>
        <p className="text-sm text-muted">Lämna tomt för att inte kontrollera. Decimalkomma går bra.</p>
        <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
          {RANGES.map(([key, label, unit]) => {
            const min = rangeField(key, unit, 'min')
            const max = rangeField(key, unit, 'max')
            return (
              <div key={key} className="grid grid-cols-2 gap-3">
                <TextField name={min} label={`${label} min (${unit})`} defaultValue={num(wps?.[min] as number | null)} error={errors[min]} {...decimal} />
                <TextField name={max} label={`${label} max (${unit})`} defaultValue={num(wps?.[max] as number | null)} error={errors[max]} {...decimal} />
              </div>
            )
          })}
          <div className="grid grid-cols-2 gap-3">
            <TextField name="preheat_min_c" label="Förvärmning min (°C)" defaultValue={num(wps?.preheat_min_c)} error={errors.preheat_min_c} {...decimal} />
            <TextField name="interpass_max_c" label="Interpass max (°C)" defaultValue={num(wps?.interpass_max_c)} error={errors.interpass_max_c} {...decimal} />
          </div>
        </div>
      </fieldset>

      <TextArea name="notes" label="Anteckningar" defaultValue={wps?.notes ?? ''} placeholder="t.ex. WPQR-nummer, fogtyp, gas" error={errors.notes} />

      {wps && (
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-5 w-5 accent-accent" />
          Aktiv – kan väljas i nya svetsprotokoll
        </label>
      )}

      <Button type="submit" disabled={pending}>
        {pending ? 'Sparar…' : wps ? 'Spara WPS' : 'Lägg till WPS'}
      </Button>
    </form>
  )
}
