'use client'

import { useEffect, useRef, useState } from 'react'

const MAX_AGE = 7 * 24 * 3600 * 1000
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

// Sparar formulärets textfält lokalt medan man skriver, så att tappad täckning
// eller ett felklick inte kostar ifyllda uppgifter. Bilder och signatur sparas inte.
export function useDraft(key: string) {
  const ref = useRef<HTMLFormElement>(null)
  const [restored, setRestored] = useState(false)

  useEffect(() => {
    const form = ref.current
    if (!form) return
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as { at: number; values: Record<string, string> } | null
      if (saved && Date.now() - saved.at < MAX_AGE) {
        for (const el of fields(form)) if (el.name in saved.values) el.value = saved.values[el.name]
        setRestored(true)
      } else if (saved) localStorage.removeItem(key)
    } catch {
      // Lagring kan vara avstängd (privat läge) – formuläret fungerar ändå.
    }

    let timer: number | undefined
    const save = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        const values = Object.fromEntries(fields(form).map((el) => [el.name, el.value]))
        try {
          localStorage.setItem(key, JSON.stringify({ at: Date.now(), values }))
        } catch {}
      }, 400)
    }
    form.addEventListener('input', save)
    form.addEventListener('change', save)
    return () => {
      window.clearTimeout(timer)
      form.removeEventListener('input', save)
      form.removeEventListener('change', save)
    }
  }, [key])

  function clear() {
    try {
      localStorage.removeItem(key)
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
