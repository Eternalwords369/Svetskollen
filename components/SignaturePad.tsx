'use client'

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { clearCachedSignature, readCachedSignature, writeCachedSignature } from '@/lib/signature-cache'
import { createClient } from '@/lib/supabase/browser'
import { uploadFile } from '@/lib/upload'

// Signaturcachen är bunden till inloggad användare (se lib/signature-cache.ts).
// Den får aldrig kunna användas av nästa person på en delad enhet.
async function currentUserId(): Promise<string | null> {
  try {
    const { data } = await createClient().auth.getUser()
    return data.user?.id ?? null
  } catch {
    return null
  }
}

export async function readOwnCachedSignature(): Promise<string | null> {
  const userId = await currentUserId()
  try {
    return readCachedSignature(sessionStorage, userId)
  } catch {
    return null
  }
}

export function forgetCachedSignature() {
  try {
    clearCachedSignature(sessionStorage)
  } catch {}
}

export async function uploadCachedSignature(companyId: string): Promise<string | null> {
  try {
    const dataUrl = await readOwnCachedSignature()
    if (!dataUrl) return null
    const res = await fetch(dataUrl)
    const blob = await res.blob()
    return uploadFile(`${companyId}/signatures/${crypto.randomUUID()}.png`, blob)
  } catch {
    return null
  }
}

export type SignatureHandle = { isEmpty: () => boolean; upload: (companyId: string) => Promise<string | null> }

// ownSignature: signaturen är den inloggade användarens egen och får sparas
// i den användarbundna cachen. Sätt aldrig detta när någon annan signerar
// på enheten, till exempel en brandvakt – då ska signaturen ritas varje gång.
export function SignaturePad({
  ref,
  invalid,
  name,
  ownSignature = false,
}: {
  ref: Ref<SignatureHandle>
  invalid?: boolean
  name: string
  ownSignature?: boolean
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const hasDrawn = useRef(false)
  const [empty, setEmpty] = useState(true)
  const [hasSaved, setHasSaved] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current!
    const ratio = window.devicePixelRatio || 1
    canvas.width = canvas.offsetWidth * ratio
    canvas.height = canvas.offsetHeight * ratio
    const ctx = canvas.getContext('2d')!
    ctx.scale(ratio, ratio)
    ctx.lineWidth = 2.5
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#0f172a'
    if (!ownSignature) return
    let cancelled = false
    readOwnCachedSignature().then((dataUrl) => {
      if (!cancelled && dataUrl) setHasSaved(true)
    })
    return () => {
      cancelled = true
    }
  }, [ownSignature])

  function point(e: React.PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top] as const
  }

  function clear() {
    const c = canvasRef.current!
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height)
    hasDrawn.current = false
    setEmpty(true)
  }

  async function applySaved() {
    try {
      const dataUrl = await readOwnCachedSignature()
      if (!dataUrl) {
        setHasSaved(false)
        return
      }
      if (!canvasRef.current) return
      const img = new Image()
      img.onload = () => {
        const c = canvasRef.current!
        const ctx = c.getContext('2d')!
        ctx.clearRect(0, 0, c.width, c.height)
        ctx.drawImage(img, 0, 0, c.offsetWidth, c.offsetHeight)
        hasDrawn.current = true
        setEmpty(false)
      }
      img.src = dataUrl
    } catch {}
  }

  async function persistToSession() {
    try {
      if (!ownSignature || !canvasRef.current || !hasDrawn.current) return
      const userId = await currentUserId()
      if (!userId) return
      if (writeCachedSignature(sessionStorage, userId, canvasRef.current.toDataURL('image/png'))) {
        setHasSaved(true)
      }
    } catch {}
  }

  function forgetSaved() {
    forgetCachedSignature()
    setHasSaved(false)
  }

  useImperativeHandle(ref, () => ({
    isEmpty: () => empty,
    upload: async (companyId) => {
      if (empty) return null
      await persistToSession()
      const blob = await new Promise<Blob | null>((res) => canvasRef.current!.toBlob(res, 'image/png'))
      if (!blob) return null
      return uploadFile(`${companyId}/signatures/${crypto.randomUUID()}.png`, blob)
    },
  }))

  return (
    <div className="space-y-2">
      <div className={`relative rounded-lg border-2 bg-surface ${invalid ? 'border-bad' : 'border-line'}`}>
        <canvas
          ref={canvasRef}
          id={name}
          aria-label="Signaturyta – rita din signatur"
          className="block h-40 w-full touch-none"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            const ctx = e.currentTarget.getContext('2d')!
            const [x, y] = point(e)
            ctx.beginPath()
            ctx.moveTo(x, y)
            drawing.current = true
          }}
          onPointerMove={(e) => {
            if (!drawing.current) return
            const ctx = e.currentTarget.getContext('2d')!
            const [x, y] = point(e)
            ctx.lineTo(x, y)
            ctx.stroke()
            hasDrawn.current = true
            setEmpty(false)
          }}
          onPointerUp={() => {
            drawing.current = false
            persistToSession()
          }}
          onPointerCancel={() => (drawing.current = false)}
        />
        {empty && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-muted">
            Signera här med fingret
          </span>
        )}
        <span className="pointer-events-none absolute inset-x-6 bottom-8 border-b border-line" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={clear} className="min-h-11 text-sm font-medium text-muted underline">
          Rensa signatur
        </button>
        {hasSaved && empty && (
          <button
            type="button"
            onClick={applySaved}
            className="min-h-11 rounded-lg border border-line bg-canvas px-3 text-sm font-semibold text-ink hover:border-accent"
          >
            Använd min sparade signatur
          </button>
        )}
        {hasSaved && (
          <button type="button" onClick={forgetSaved} className="min-h-11 text-sm font-medium text-muted underline">
            Ta bort sparad signatur
          </button>
        )}
      </div>
    </div>
  )
}
