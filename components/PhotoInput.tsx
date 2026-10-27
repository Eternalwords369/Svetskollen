'use client'

import { useEffect, useRef, useState } from 'react'
import { compressImage, uploadFile } from '@/lib/upload'

type Photo = { key: string; preview: string; path?: string; error?: string }

export function PhotoInput({
  folder,
  onChange,
  onBusyChange,
  invalid,
}: {
  folder: string // "<company_id>/<project_id>"
  onChange: (paths: string[]) => void
  onBusyChange?: (busy: boolean) => void
  invalid?: boolean
}) {
  const [photos, setPhotos] = useState<Photo[]>([])
  const inputRef = useRef<HTMLInputElement>(null)
  const busy = photos.some((p) => !p.path && !p.error)

  useEffect(() => {
    onChange(photos.flatMap((p) => (p.path ? [p.path] : [])))
    onBusyChange?.(busy)
  }, [photos])

  useEffect(() => () => photos.forEach((p) => URL.revokeObjectURL(p.preview)), [])

  async function add(files: FileList | null) {
    if (!files) return
    for (const file of Array.from(files)) {
      const key = crypto.randomUUID()
      setPhotos((list) => [...list, { key, preview: URL.createObjectURL(file) }])
      try {
        const blob = await compressImage(file)
        const path = await uploadFile(`${folder}/${key}.jpg`, blob)
        setPhotos((list) => list.map((p) => (p.key === key ? { ...p, path } : p)))
      } catch (e) {
        const error = e instanceof Error ? e.message : 'Uppladdningen misslyckades'
        setPhotos((list) => list.map((p) => (p.key === key ? { ...p, error } : p)))
      }
    }
    if (inputRef.current) inputRef.current.value = ''
  }

  return (
    <div className="space-y-3">
      {photos.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {photos.map((p) => (
            <li key={p.key} className="relative aspect-square overflow-hidden rounded-lg border border-line bg-canvas">
              <img src={p.preview} alt="" className={`h-full w-full object-cover ${p.path ? '' : 'opacity-50'}`} />
              {!p.path && !p.error && (
                <span className="absolute inset-x-0 bottom-0 bg-ink/70 py-1 text-center text-xs text-white">Laddar upp…</span>
              )}
              {p.error && (
                <span className="absolute inset-x-0 bottom-0 bg-bad py-1 text-center text-xs text-white">Ej uppladdad</span>
              )}
              <button
                type="button"
                onClick={() => setPhotos((list) => list.filter((x) => x.key !== p.key))}
                className="group absolute right-0 top-0 flex size-11 items-center justify-center"
                aria-label="Ta bort bilden"
              >
                <span className="flex size-8 items-center justify-center rounded-full bg-ink/75 text-white group-hover:bg-ink group-focus-visible:outline-2 group-focus-visible:outline-accent" aria-hidden>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                    <path d="M6 6l12 12M18 6 6 18" />
                  </svg>
                </span>
                <span
                  role="tooltip"
                  className="pointer-events-none absolute right-1 top-full z-10 mt-0.5 whitespace-nowrap rounded-md bg-ink px-2 py-1 text-xs text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
                >
                  Ta bort bilden
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <label
        className={`flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed bg-surface px-4 font-semibold ${
          invalid ? 'border-bad text-bad' : 'border-line text-ink'
        }`}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
          <path d="M3 8a2 2 0 0 1 2-2h2l2-2h6l2 2h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          <circle cx="12" cy="13" r="3.5" />
        </svg>
        {photos.length ? 'Lägg till fler bilder' : 'Ta foto eller välj bilder'}
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          capture="environment"
          multiple
          className="sr-only"
          onChange={(e) => add(e.target.files)}
        />
      </label>
    </div>
  )
}
