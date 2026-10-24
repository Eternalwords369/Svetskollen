'use client'

import { useRouter } from 'next/navigation'
import { createProject } from '@/app/actions/projects'
import { Button, FormMessage } from '@/components/ui'
import { TextField } from './fields'
import { formValues, useSubmit } from './use-submit'

export function ProjectForm() {
  const router = useRouter()
  const { pending, errors, message, submit } = useSubmit()

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const values = formValues(e.currentTarget)
    submit(
      () => createProject(values),
      (r) => router.push(`/projects/${r.id}`),
    )
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <FormMessage message={message} />
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField name="project_number" label="Projektnummer" required placeholder="t.ex. 24-118" error={errors.project_number} />
        <TextField name="customer_name" label="Kund" required error={errors.customer_name} />
        <TextField name="title" label="Titel" required placeholder="t.ex. Trapphus etapp 2" error={errors.title} />
      </div>
      <Button type="submit" disabled={pending} className="w-full sm:w-auto">
        {pending ? 'Skapar…' : 'Skapa projekt'}
      </Button>
    </form>
  )
}
