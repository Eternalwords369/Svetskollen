'use client'

import { useActionState } from 'react'
import { login } from '@/app/actions/auth'
import { TextField } from '@/components/forms/fields'
import { Button, FormMessage } from '@/components/ui'

export function LoginForm() {
  const [state, action, pending] = useActionState(login, null)
  const errors = state && !state.ok ? (state.errors ?? {}) : {}
  return (
    <form action={action} noValidate className="space-y-4 rounded-xl border border-line bg-surface p-5">
      <FormMessage message={state && !state.ok && !state.errors ? state.message : null} />
      <TextField name="email" label="E-post" type="email" autoComplete="email" inputMode="email" required error={errors.email} />
      <TextField name="password" label="Lösenord" type="password" autoComplete="current-password" required error={errors.password} />
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? 'Loggar in…' : 'Logga in'}
      </Button>
    </form>
  )
}
