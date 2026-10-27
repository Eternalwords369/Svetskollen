'use client'

import { useState, useTransition } from 'react'
import type { ActionResult } from '@/lib/types'

// Kör en server action och håller reda på fältfel och väntläge.
export function useSubmit() {
  const [pending, startTransition] = useTransition()
  const [result, setResult] = useState<ActionResult | null>(null)

  function submit(run: () => Promise<ActionResult>, onSuccess: (r: ActionResult & { ok: true }) => void) {
    startTransition(async () => {
      let r: ActionResult
      try {
        r = await run()
      } catch (e) {
        r = { ok: false, message: e instanceof Error ? e.message : 'Det gick inte att spara just nu. Kontrollera uppkopplingen och försök igen.' }
      }
      setResult(r)
      if (r.ok) onSuccess(r)
      else window.scrollTo({ top: 0, behavior: 'smooth' })
    })
  }

  const errors = result && !result.ok ? (result.errors ?? {}) : {}
  const message = result && !result.ok ? result.message : null
  return { pending, errors, message, submit }
}

export const formValues = (form: HTMLFormElement) => Object.fromEntries(new FormData(form)) as Record<string, string>

export const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })
