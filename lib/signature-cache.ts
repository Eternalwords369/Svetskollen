// Signaturcachen är bunden till den inloggade användaren.
//
// Tidigare sparades signaturbilden utan ägare i sessionStorage och rensades
// inte vid utloggning. På en delad verkstadsplatta kunde nästa person då
// signera med föregående persons signatur. Cachen lagrar därför alltid
// användar-id tillsammans med bilden, och en cache som tillhör någon annan
// (eller det gamla formatet utan ägare) raderas i stället för att användas.

export const SESSION_SIG_KEY = 'svetskollen:session_signature_png'

type CachedSignature = { userId: string; dataUrl: string }

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function parseCached(raw: string | null): CachedSignature | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<CachedSignature>
    if (typeof parsed.userId !== 'string' || !parsed.userId) return null
    if (typeof parsed.dataUrl !== 'string' || !parsed.dataUrl.startsWith('data:image/png')) return null
    return { userId: parsed.userId, dataUrl: parsed.dataUrl }
  } catch {
    // Gammalt format: enbart data-URL utan ägare. Får aldrig användas.
    return null
  }
}

export function writeCachedSignature(storage: StorageLike, userId: string, dataUrl: string): boolean {
  if (!userId || !dataUrl.startsWith('data:image/png')) return false
  try {
    storage.setItem(SESSION_SIG_KEY, JSON.stringify({ userId, dataUrl } satisfies CachedSignature))
    return true
  } catch {
    return false
  }
}

// Returnerar bara signaturen om den tillhör den angivna användaren.
// En cache som tillhör någon annan, eller saknar ägare, raderas.
export function readCachedSignature(storage: StorageLike, userId: string | null): string | null {
  try {
    const raw = storage.getItem(SESSION_SIG_KEY)
    if (!raw) return null
    const cached = parseCached(raw)
    if (!cached || !userId || cached.userId !== userId) {
      storage.removeItem(SESSION_SIG_KEY)
      return null
    }
    return cached.dataUrl
  } catch {
    return null
  }
}

export function clearCachedSignature(storage: StorageLike): void {
  try {
    storage.removeItem(SESSION_SIG_KEY)
  } catch {}
}
