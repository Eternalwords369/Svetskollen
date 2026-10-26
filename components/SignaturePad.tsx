'use client'

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { uploadFile } from '@/lib/upload'

export const SESSION_SIG_KEY = 'svetskollen:session_signature_png'

export async function uploadCachedSignature(companyId: string): Promise<string | null> {
  try {
    const dataUrl = sessionStorage.getItem(SESSION_SIG_KEY)
    if (!dataUrl) return null
    const res = await fetch(dataUrl)
    const blob = await res.blob()
    return uploadFile(`${companyId}/signatures/${crypto.randomUUID()}.png`, blob)
  } catch {
    return null
  }
}

export type SignatureHandle = { isEmpty: () => boolean; upload: (companyId: string) => Promise<string | null> }

export function SignaturePad({ ref, invalid, name }: { ref: Ref<SignatureHandle>; invalid?: boolean; name: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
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
    try {
      if (sessionStorage.getItem(SESSION_SIG_KEY)) setHasSaved(true)
    } catch {}
  }, [])

  function point(e: React.PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top] as const
  }

  function clear() {
    const c = canvasRef.current!
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height)
    setEmpty(true)
  }

  function applySaved() {
    try {
      const dataUrl = sessionStorage.getItem(SESSION_SIG_KEY)
      if (!dataUrl || !canvasRef.current) return
      const img = new Image()
      img.onload = () => {
        const c = canvasRef.current!
        const ctx = c.getContext('2d')!
        ctx.clearRect(0, 0, c.width, c.height)
        ctx.drawImage(img, 0, 0, c.offsetWidth, c.offsetHeight)
        setEmpty(false)
      }
      img.src = dataUrl
    } catch {}
  }

  function persistToSession() {
    try {
      if (!canvasRef.current) return
      sessionStorage.setItem(SESSION_SIG_KEY, canvasRef.current.toDataURL('image/png'))
      setHasSaved(true)
    } catch {}
  }

  useImperativeHandle(ref, () => ({
    isEmpty: () => empty,
    upload: async (companyId) => {
      if (empty) return null
      persistToSession()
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
        <button type="button" onClick={clear} className="min-h-10 text-sm font-medium text-muted underline">
          Rensa signatur
        </button>
        {hasSaved && empty && (
          <button
            type="button"
            onClick={applySaved}
            className="min-h-10 rounded-lg border border-line bg-canvas px-3 py-1.5 text-xs font-semibold text-ink hover:border-accent"
          >
            Använd sparad signatur från passet
          </button>
        )}
      </div>
    </div>
  )
}
