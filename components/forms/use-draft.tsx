'use client'

import { useEffect, useRef, useState } from 'react'
import {
  areDraftWritesFrozen,
  forgetDraftsOnLogout,
  readDraft,
  registerPendingDraftSave,
  removeDraft,
  writeDraft,
} from '@/lib/form-drafts'

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
const SKIP = new Set(['file', 'radio', 'checkbox', 'hidden', 'password', 'submit', 'button'])

function fields(form: HTMLFormElement) {
  return Array.from(form.elements).filter(
    (el): el is Field =>
      (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) &&
      !!el.name &&
      !SKIP.has(el.type),
  )
}

export function forgetFormDrafts() {
  try {
    forgetDraftsOnLogout(localStorage)
  } catch {}
}

// Sparar formulärets textfält lokalt medan man skriver, så att tappad täckning
// eller ett felklick inte kostar ifyllda uppgifter. Bilder och signatur sparas inte.
// Utkastet är bundet till userId och läses aldrig av en annan inloggad användare.
export function useDraft(key: string, userId: string) {
  const ref = useRef<HTMLFormElement>(null)
  const [restored, setRestored] = useState(false)

  useEffect(() => {
    const form = ref.current
    if (!form) return
    try {
      const saved = readDraft(localStorage, userId, key)
      if (saved) {
        for (const el of fields(form)) if (el.name in saved) el.value = saved[el.name]
        setRestored(true)
      } else {
        setRestored(false)
      }
    } catch {
      // Lagring kan vara avstängd (privat läge) – formuläret fungerar ändå.
    }

    let timer: number | undefined
    const cancelPendingSave = () => {
      window.clearTimeout(timer)
      timer = undefined
    }
    const unregister = registerPendingDraftSave(cancelPendingSave)
    const save = () => {
      if (areDraftWritesFrozen()) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        timer = undefined
        if (areDraftWritesFrozen()) return
        const values = Object.fromEntries(fields(form).map((el) => [el.name, el.value]))
        try {
          writeDraft(localStorage, userId, key, values)
        } catch {}
      }, 400)
    }
    form.addEventListener('input', save)
    form.addEventListener('change', save)
    return () => {
      cancelPendingSave()
      unregister()
      form.removeEventListener('input', save)
      form.removeEventListener('change', save)
    }
  }, [key, userId])

  function clear() {
    try {
      removeDraft(localStorage, userId, key)
    } catch {}
    setRestored(false)
  }

  function discard() {
    clear()
    ref.current?.reset()
  }

  return { ref, restored, clear, discard }
}

export function DraftNotice({ onDiscard }: { onDiscard: () => void }) {
  return (
    <div role="status" className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface p-3 text-sm">
      <span>Ett osparat utkast har återställts.</span>
      <button type="button" onClick={onDiscard} className="min-h-11 shrink-0 font-semibold text-accent underline">
        Börja om
      </button>
    </div>
  )
}
