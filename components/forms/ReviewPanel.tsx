'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { reviewRecord } from '@/app/actions/records'
import { SignaturePad, type SignatureHandle } from '@/components/SignaturePad'
import { Button, Field, FormMessage } from '@/components/ui'
import { statusLabel } from '@/lib/labels'
import { requiresSignature } from '@/lib/permissions'
import { StatusChoice, TextArea } from './fields'
import { useSubmit } from './use-submit'

// Arbetsledarens granskning av en material- eller svetspost.
export function ReviewPanel({
  recordType,
  recordId,
  companyId,
}: {
  recordType: 'material' | 'weld_report'
  recordId: string
  companyId: string
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState('approved')
  const { pending, errors, message, submit } = useSubmit()
  const signature = useRef<SignatureHandle>(null)
  const options = recordType === 'material' ? ['approved', 'deviation'] : ['approved', 'rework', 'deviation']

  if (!open)
    return (
      <Button variant="secondary" onClick={() => setOpen(true)} className="w-full sm:w-auto">
        Granska
      </Button>
    )

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const notes = new FormData(e.currentTarget).get('notes')
    submit(
      async () => {
        const signature_path = requiresSignature(status) ? await signature.current?.upload(companyId) : null
        return reviewRecord({ record_type: recordType, record_id: recordId, status, notes, signature_path })
      },
      () => {
        setOpen(false)
        router.refresh()
      },
    )
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4 rounded-lg border border-line bg-canvas p-3">
      <FormMessage message={message} />
      <StatusChoice
        name={`status-${recordId}`}
        label="Beslut"
        value={status}
        onChange={setStatus}
        options={options.map((s) => [s, statusLabel[s as keyof typeof statusLabel]])}
      />
      <TextArea name="notes" label="Kommentar" rows={2} />
      {requiresSignature(status) && (
        <Field name={`sig-${recordId}`} label="Signatur" required error={errors.signature_path}>
          <SignaturePad ref={signature} name={`sig-${recordId}`} invalid={!!errors.signature_path} />
        </Field>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending} className="flex-1">
          {pending ? 'Sparar…' : 'Spara beslut'}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Avbryt
        </Button>
      </div>
    </form>
  )
}
