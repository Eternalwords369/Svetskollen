import { formatDateTime } from '@/lib/labels'
import type { AppUser, Signature } from '@/lib/types'

export function PhotoGrid({ paths, urls }: { paths: string[]; urls: Map<string, string> }) {
  if (!paths.length) return null
  return (
    <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">
      {paths.map((p) => {
        const url = urls.get(p)
        return (
          <li key={p} className="aspect-square overflow-hidden rounded-lg border border-line bg-canvas">
            {url && (
              <a href={url} target="_blank" rel="noreferrer">
                <img src={url} alt="Bild till posten" loading="lazy" className="h-full w-full object-cover" />
              </a>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function SignatureList({
  signatures,
  users,
  urls,
}: {
  signatures: Signature[]
  users: Map<string, AppUser>
  urls: Map<string, string>
}) {
  if (!signatures.length) return null
  return (
    <ul className="flex flex-wrap gap-3">
      {signatures.map((s) => (
        <li key={s.id} className="flex items-center gap-3 rounded-lg border border-line px-3 py-2">
          {urls.get(s.signature_image_url) && (
            <img src={urls.get(s.signature_image_url)} alt="Signatur" className="h-10 w-24 object-contain" />
          )}
          <div className="text-xs">
            <p className="font-semibold">{users.get(s.user_id)?.full_name ?? 'Okänd'}</p>
            <p className="text-muted">Signerad {formatDateTime(s.signed_at)}</p>
          </div>
        </li>
      ))}
    </ul>
  )
}
