'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { updateDeviationStatus } from '@/app/actions/records'
import { SignaturePad, type SignatureHandle } from '@/components/SignaturePad'
import { Button, Field, FormMessage } from '@/components/ui'
import { statusLabel } from '@/lib/labels'
import type { DeviationStatus } from '@/lib/types'
import { SelectField, StatusChoice, TextArea } from './fields'
import { formValues, useSubmit } from './use-submit'

export function DeviationStatusPanel({
  deviationId,
  companyId,
  allowed,
  action,
  responsibleId,
  colleagues,
}: {
  deviationId: string
  companyId: string
  allowed: DeviationStatus[]
  action: string | null
  responsibleId: string | null
  colleagues: { id: string; full_name: string }[]
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [chosen, setStatus] = useState<string>(allowed[0])
  // Efter ett statusbyte uppdateras allowed men state ligger kvar; fall tillbaka på första tillåtna.
  const status = allowed.includes(chosen as DeviationStatus) ? chosen : allowed[0]
  const { pending, errors, message, submit } = useSubmit()
  const signature = useRef<SignatureHandle>(null)
  const finishing = status === 'resolved' || status === 'closed'
  // Från löst kan avvikelsen bara stängas; åtgärd och ansvarig är då låsta i databasen.
  const locked = allowed.length === 1 && allowed[0] === 'closed'

  if (!open)
    return (
      <Button variant="secondary" onClick={() => setOpen(true)} className="w-full sm:w-auto">
        Ändra status
      </Button>
    )

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const values = formValues(e.currentTarget)
    submit(
      async () => {
        const signature_path = finishing ? await signature.current?.upload(companyId) : null
        return updateDeviationStatus({ ...values, id: deviationId, status, signature_path })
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
        name={`dstatus-${deviationId}`}
        label="Ny status"
        value={status}
        onChange={setStatus}
        options={allowed.map((s) => [s, statusLabel[s]])}
        error={errors.status}
      />
      <TextArea
        name="action"
        label="Åtgärd"
        required={finishing}
        readOnly={locked}
        defaultValue={action ?? ''}
        error={errors.action}
      />
      {locked && <input type="hidden" name="responsible_user_id" value={responsibleId ?? ''} />}
      <SelectField
        name={locked ? 'responsible_user_id_display' : 'responsible_user_id'}
        label="Ansvarig"
        required={finishing}
        disabled={locked}
        placeholder="Välj…"
        defaultValue={responsibleId ?? ''}
        options={colleagues.map((c) => [c.id, c.full_name])}
        error={errors.responsible_user_id}
      />
      {finishing && (
        <Field name={`dsig-${deviationId}`} label="Signatur" required error={errors.signature_path}>
          <SignaturePad ownSignature ref={signature} name={`dsig-${deviationId}`} invalid={!!errors.signature_path} />
        </Field>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending} className="flex-1">
          {pending ? 'Sparar…' : 'Spara status'}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Avbryt
        </Button>
      </div>
    </form>
  )
}
