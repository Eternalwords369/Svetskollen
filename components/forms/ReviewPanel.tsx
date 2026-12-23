'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { reviewRecord } from '@/app/actions/records'
import {
  readOwnCachedSignature,
  SignaturePad,
  uploadCachedSignature,
  type SignatureHandle,
} from '@/components/SignaturePad'
import { Button, Field, FormMessage } from '@/components/ui'
import { statusLabel } from '@/lib/labels'
import { requiresSignature } from '@/lib/permissions'
import { StatusChoice, TextArea } from './fields'
import { useSubmit } from './use-submit'

// Arbetsledarens granskning av en material- eller svetspost, inklusive 1-klicks snabbgranskning med sparad signatur.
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
  const [hasCachedSig, setHasCachedSig] = useState(false)
  const { pending, errors, message, submit } = useSubmit()
  const signature = useRef<SignatureHandle>(null)
  const options = recordType === 'material' ? ['approved', 'deviation'] : ['approved', 'rework', 'deviation']

  useEffect(() => {
    let cancelled = false
    // Bara den inloggade användarens egen sparade signatur aktiverar 1-klick.
    readOwnCachedSignature().then((dataUrl) => {
      if (!cancelled) setHasCachedSig(!!dataUrl)
    })
    return () => {
      cancelled = true
    }
  }, [open])

  function quickApproveWithSavedSignature() {
    submit(
      async () => {
        const signature_path = await uploadCachedSignature(companyId)
        if (!signature_path) {
          setOpen(true)
          return { ok: false, message: 'Signera första gången i rutan nedan för att aktivera 1-klickssignering.' }
        }
        return reviewRecord({
          record_type: recordType,
          record_id: recordId,
          status: 'approved',
          notes: null,
          signature_path,
        })
      },
      () => {
        setOpen(false)
        router.refresh()
      },
    )
  }

  if (!open)
    return (
      <div className="flex flex-wrap items-center gap-2">
        {hasCachedSig && (
          <Button
            type="button"
            disabled={pending}
            onClick={quickApproveWithSavedSignature}
            className="w-full sm:w-auto bg-ok hover:bg-ok/90 text-white"
          >
            {pending ? 'Signerar…' : '✓ Godkänn & signera (1 klick)'}
          </Button>
        )}
        <Button variant="secondary" onClick={() => setOpen(true)} className="w-full sm:w-auto">
          Granska
        </Button>
      </div>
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
          <SignaturePad ownSignature ref={signature} name={`sig-${recordId}`} invalid={!!errors.signature_path} />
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
