'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createUser, updateCompany, updateRole } from '@/app/actions/settings'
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
          if (logo.size > 5 * 1024 * 1024) return { ok: false, message: 'Logotypen får vara max 5 MB' }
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
