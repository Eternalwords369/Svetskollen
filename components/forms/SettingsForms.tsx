'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { changeOwnPassword, createUser, resetUserPassword, setUserActive, updateCompany, updateRole } from '@/app/actions/settings'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button, Field, FormMessage, inputCls } from '@/components/ui'
import { roleLabel } from '@/lib/labels'
import { uploadFile } from '@/lib/upload'
import { ROLES, type Company, type Role } from '@/lib/types'
import { SelectField, TextField } from './fields'
import { formValues, useSubmit } from './use-submit'

const roleOptions = ROLES.map((r) => [r, roleLabel[r]] as [string, string])

export function CreateUserForm() {
  const router = useRouter()
  const { pending, errors, message, submit } = useSubmit()
  const [done, setDone] = useState<string | null>(null)

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const values = formValues(form)
    submit(
      () => createUser(values),
      () => {
        setDone(`${values.full_name} har lagts till och kan logga in direkt.`)
        form.reset()
        router.refresh()
      },
    )
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <FormMessage message={message} />
      {done && <p className="rounded-lg bg-ok/10 p-3 text-sm font-medium text-ok">{done}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField name="full_name" label="Namn" required error={errors.full_name} />
        <TextField name="email" label="E-post" type="email" required autoComplete="off" error={errors.email} />
        <SelectField name="role" label="Roll" required defaultValue="welder" options={roleOptions} error={errors.role} />
        <TextField
          name="password"
          label="Tillfälligt lösenord"
          type="text"
          required
          autoComplete="new-password"
          hint="Minst 10 tecken. Lämna över personligen."
          error={errors.password}
        />
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? 'Lägger till…' : 'Lägg till användare'}
      </Button>
    </form>
  )
}

export function RoleSelect({ userId, role, disabled }: { userId: string; role: Role; disabled?: boolean }) {
  const router = useRouter()
  const { pending, message, submit } = useSubmit()
  return (
    <div>
      <select
        aria-label="Roll"
        defaultValue={role}
        disabled={disabled || pending}
        className={`${inputCls} min-h-10 py-1.5`}
        onChange={(e) => submit(() => updateRole({ user_id: userId, role: e.target.value }), () => router.refresh())}
      >
        {roleOptions.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
      {message && <p className="mt-1 text-sm text-bad">{message}</p>}
    </div>
  )
}

export function UserAccessActions({ userId, name, active }: { userId: string; name: string; active: boolean }) {
  const router = useRouter()
  const { pending, errors, message, submit } = useSubmit()
  const [resetting, setResetting] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)

  function toggle() {
    setConfirming(false)
    setDone(null)
    submit(
      () => setUserActive({ user_id: userId, active: !active }),
      () => router.refresh(),
    )
  }

  function onReset(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const password = formValues(e.currentTarget)[`password-${userId}`]
    submit(
      () => resetUserPassword({ user_id: userId, password }),
      () => {
        setResetting(false)
        setDone(`Nytt lösenord är satt för ${name}. Lämna över det personligen.`)
      },
    )
  }

  return (
    <div className="w-full space-y-2">
      {message && <p className="text-sm text-bad">{message}</p>}
      {done && <p className="text-sm font-medium text-ok">{done}</p>}
      {resetting ? (
        <form onSubmit={onReset} noValidate className="flex flex-wrap items-end gap-2">
          <div className="min-w-48 flex-1">
            <TextField
              name={`password-${userId}`}
              label="Nytt tillfälligt lösenord"
              type="text"
              autoComplete="new-password"
              required
              hint="Minst 10 tecken."
              error={errors.password}
            />
          </div>
          <Button type="submit" disabled={pending}>
            {pending ? 'Sparar…' : 'Spara lösenord'}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setResetting(false)}>
            Avbryt
          </Button>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          {active && (
            <Button type="button" variant="secondary" onClick={() => setResetting(true)}>
              Sätt nytt lösenord
            </Button>
          )}
          <Button
            type="button"
            variant={active ? 'danger' : 'secondary'}
            disabled={pending}
            onClick={() => (active ? setConfirming(true) : toggle())}
          >
            {active ? 'Avaktivera konto' : 'Aktivera konto'}
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        title={`Avaktivera ${name}?`}
        body="Personen loggas ut direkt och kommer inte åt något förrän du aktiverar kontot igen. Allt personen har registrerat finns kvar."
        confirmLabel="Avaktivera konto"
        onConfirm={toggle}
        onCancel={() => setConfirming(false)}
      />
    </div>
  )
}

export function ChangePasswordForm() {
  const { pending, errors, message, submit } = useSubmit()
  const [saved, setSaved] = useState(false)

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    setSaved(false)
    submit(
      () => changeOwnPassword(formValues(form)),
      () => {
        setSaved(true)
        form.reset()
      },
    )
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <FormMessage message={message} />
      {saved && <p className="rounded-lg bg-ok/10 p-3 text-sm font-medium text-ok">Lösenordet är bytt.</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField name="password" label="Nytt lösenord" type="password" autoComplete="new-password" required hint="Minst 10 tecken." error={errors.password} />
        <TextField name="confirm" label="Upprepa lösenordet" type="password" autoComplete="new-password" required error={errors.confirm} />
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? 'Sparar…' : 'Byt lösenord'}
      </Button>
    </form>
  )
}

export function CompanyForm({ company }: { company: Company }) {
  const router = useRouter()
  const { pending, errors, message, submit } = useSubmit()
  const [logo, setLogo] = useState<File | null>(null)
  const [saved, setSaved] = useState(false)

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const { logo: _file, ...values } = formValues(e.currentTarget)
    setSaved(false)
    submit(
      async () => {
        let logo_url = company.logo_url
        if (logo) {
          if (logo.size > 5 * 1024 * 1024) return { ok: false, message: 'Logotypen är större än 5 MB. Välj en mindre bild.' }
          const ext = logo.type === 'image/png' ? 'png' : 'jpg'
          logo_url = await uploadFile(`${company.id}/logo/${crypto.randomUUID()}.${ext}`, logo)
        }
        return updateCompany({ ...values, logo_url })
      },
      () => {
        setSaved(true)
        router.refresh()
      },
    )
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <FormMessage message={message} />
      {saved && <p className="rounded-lg bg-ok/10 p-3 text-sm font-medium text-ok">Företagsuppgifterna är sparade.</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField name="name" label="Företagsnamn" required defaultValue={company.name} error={errors.name} />
        <TextField name="org_number" label="Organisationsnummer" defaultValue={company.org_number ?? ''} error={errors.org_number} />
      </div>
      <Field name="logo" label="Logotyp (visas i PDF)" hint="PNG eller JPG, helst liggande format.">
        <input
          id="logo"
          name="logo"
          type="file"
          accept="image/png,image/jpeg"
          onChange={(e) => setLogo(e.target.files?.[0] ?? null)}
          className="block w-full text-sm file:mr-3 file:min-h-10 file:rounded-lg file:border file:border-line file:bg-surface file:px-4 file:font-semibold"
        />
      </Field>
      <Button type="submit" disabled={pending}>
        {pending ? 'Sparar…' : 'Spara företagsuppgifter'}
      </Button>
    </form>
  )
}
