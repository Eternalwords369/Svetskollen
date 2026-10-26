'use client'

import { useState } from 'react'
import { formatDateTime } from '@/lib/labels'
import type { AppUser, Signature } from '@/lib/types'

export function PhotoGrid({
  paths,
  urls,
}: {
  paths: string[]
  urls: Map<string, string> | Record<string, string>
}) {
  const [activeUrl, setActiveUrl] = useState<string | null>(null)
  if (!paths.length) return null

  const getUrl = (p: string) => (urls instanceof Map ? urls.get(p) : urls[p])

  return (
    <>
      <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">
        {paths.map((p) => {
          const url = getUrl(p)
          return (
            <li key={p} className="aspect-square overflow-hidden rounded-lg border border-line bg-canvas">
              {url && (
                <button
                  type="button"
                  onClick={() => setActiveUrl(url)}
                  className="block h-full w-full focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <img src={url} alt="Bild till posten" loading="lazy" className="h-full w-full object-cover" />
                </button>
              )}
            </li>
          )
        })}
      </ul>

      {activeUrl && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setActiveUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[90vh] max-w-4xl overflow-hidden rounded-xl bg-surface p-2"
          >
            <img src={activeUrl} alt="Förstorad bild" className="max-h-[82vh] w-auto rounded-lg object-contain" />
            <div className="mt-2 flex items-center justify-between px-2 py-1 text-xs">
              <a href={activeUrl} target="_blank" rel="noreferrer" className="font-semibold text-accent underline">
                Öppna original i ny flik
              </a>
              <button
                type="button"
                onClick={() => setActiveUrl(null)}
                className="rounded-lg bg-ink px-3 py-1.5 font-semibold text-white"
              >
                Stäng
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

export function SignatureList({
  signatures,
  users,
  urls,
}: {
  signatures: Signature[]
  users: Map<string, AppUser> | Record<string, AppUser>
  urls: Map<string, string> | Record<string, string>
}) {
  if (!signatures.length) return null
  const getUser = (uid: string) => (users instanceof Map ? users.get(uid) : users[uid])
  const getUrl = (p: string) => (urls instanceof Map ? urls.get(p) : urls[p])

  return (
    <ul className="flex flex-wrap gap-3">
      {signatures.map((s) => {
        const sigUrl = getUrl(s.signature_image_url)
        return (
          <li key={s.id} className="flex items-center gap-3 rounded-lg border border-line bg-surface px-3 py-2">
            {sigUrl && <img src={sigUrl} alt="Signatur" className="h-10 w-24 object-contain" />}
            <div className="text-xs">
              <p className="font-semibold">{getUser(s.user_id)?.full_name ?? 'Okänd'}</p>
              <p className="text-muted">Signerad {formatDateTime(s.signed_at)}</p>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
