// Formulärutkast är bundna till den inloggade användaren.
//
// Tidigare sparades utkast under draft:weld/deviation/material utan ägare och
// rensades inte vid utloggning. På en delad verkstadsplatta kunde nästa person
// då se föregående persons ifyllda fält. Utkast lagras därför under en nyckel
// som innehåller användar-id, och både det gamla formatet utan ägare och
// utkast som tillhör någon annan läses aldrig.

export const DRAFT_MAX_AGE_MS = 7 * 24 * 3600 * 1000
export const DRAFT_PREFIX = 'draft:'

const LEGACY_DRAFT_KEY = /^draft:(weld|material|deviation):/

export type DraftValues = Record<string, string>

type StoredDraft = { userId: string; at: number; values: DraftValues }

export type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>

// När utloggning startar får inga fler utkast skrivas. Annars kan en väntande
// debounce eller ett change-event från ett fält som tappar fokus spara tillbaka
// föregående persons fält efter att localStorage redan rensats.
let draftWritesFrozen = false
const pendingSaveCancels = new Set<() => void>()

export function areDraftWritesFrozen(): boolean {
  return draftWritesFrozen
}

export function resumeDraftWrites(): void {
  draftWritesFrozen = false
}

export function registerPendingDraftSave(cancel: () => void): () => void {
  pendingSaveCancels.add(cancel)
  return () => {
    pendingSaveCancels.delete(cancel)
  }
}

function cancelPendingDraftSaves(): void {
  for (const cancel of [...pendingSaveCancels]) cancel()
  pendingSaveCancels.clear()
}

export function forgetDraftsOnLogout(storage: DraftStorage): void {
  draftWritesFrozen = true
  cancelPendingDraftSaves()
  clearAllDrafts(storage)
}

function listKeys(storage: DraftStorage): string[] {
  const keys: string[] = []
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i)
    if (key) keys.push(key)
  }
  return keys
}

function removeKeys(storage: DraftStorage, keys: string[]): void {
  for (const key of keys) storage.removeItem(key)
}

// draft:weld:<id> blir draft:<userId>:weld:<id>. Tom användare ger ingen nyckel.
export function scopedDraftKey(userId: string, formKey: string): string | null {
  if (!userId || !formKey.startsWith(DRAFT_PREFIX)) return null
  const rest = formKey.slice(DRAFT_PREFIX.length)
  if (!rest) return null
  return `${DRAFT_PREFIX}${userId}:${rest}`
}

export function isLegacyDraftKey(key: string): boolean {
  return LEGACY_DRAFT_KEY.test(key)
}

function parseDraft(raw: string | null): StoredDraft | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<StoredDraft>
    if (typeof parsed.userId !== 'string' || !parsed.userId) return null
    if (typeof parsed.at !== 'number' || !Number.isFinite(parsed.at)) return null
    if (!parsed.values || typeof parsed.values !== 'object' || Array.isArray(parsed.values)) return null
    const values: DraftValues = {}
    for (const [name, value] of Object.entries(parsed.values)) {
      if (typeof value === 'string') values[name] = value
    }
    return { userId: parsed.userId, at: parsed.at, values }
  } catch {
    return null
  }
}

export function purgeLegacyDrafts(storage: DraftStorage): void {
  try {
    removeKeys(
      storage,
      listKeys(storage).filter((key) => isLegacyDraftKey(key)),
    )
  } catch {}
}

export function readDraft(
  storage: DraftStorage,
  userId: string | null,
  formKey: string,
  now = Date.now(),
): DraftValues | null {
  try {
    purgeLegacyDrafts(storage)
    if (isLegacyDraftKey(formKey)) storage.removeItem(formKey)
    const key = userId ? scopedDraftKey(userId, formKey) : null
    if (!key || !userId) return null
    const raw = storage.getItem(key)
    if (!raw) return null
    const draft = parseDraft(raw)
    if (!draft || draft.userId !== userId || now - draft.at >= DRAFT_MAX_AGE_MS) {
      storage.removeItem(key)
      return null
    }
    return draft.values
  } catch {
    return null
  }
}

export function writeDraft(
  storage: DraftStorage,
  userId: string,
  formKey: string,
  values: DraftValues,
  now = Date.now(),
): boolean {
  const key = scopedDraftKey(userId, formKey)
  if (!key || draftWritesFrozen) return false
  try {
    purgeLegacyDrafts(storage)
    storage.setItem(key, JSON.stringify({ userId, at: now, values } satisfies StoredDraft))
    return true
  } catch {
    return false
  }
}

export function removeDraft(storage: DraftStorage, userId: string, formKey: string): void {
  try {
    const key = scopedDraftKey(userId, formKey)
    if (key) storage.removeItem(key)
    if (isLegacyDraftKey(formKey)) storage.removeItem(formKey)
  } catch {}
}

// Rensar alla formulärutkast på enheten, inklusive gamla nycklar utan ägare.
export function clearAllDrafts(storage: DraftStorage): void {
  try {
    removeKeys(
      storage,
      listKeys(storage).filter((key) => key.startsWith(DRAFT_PREFIX)),
    )
  } catch {}
}
