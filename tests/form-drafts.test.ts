import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  areDraftWritesFrozen,
  clearAllDrafts,
  DRAFT_MAX_AGE_MS,
  forgetDraftsOnLogout,
  isLegacyDraftKey,
  readDraft,
  registerPendingDraftSave,
  removeDraft,
  resumeDraftWrites,
  scopedDraftKey,
  writeDraft,
} from '@/lib/form-drafts'

const FORM_KEY = 'draft:weld:project-1'
const VALUES = { drawing_position: 'A1', notes: 'Rotsträng' }

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    get length() {
      return map.size
    },
    key: (index: number) => [...map.keys()][index] ?? null,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    has: (key: string) => map.has(key),
    keys: () => [...map.keys()],
  }
}

afterEach(() => {
  resumeDraftWrites()
  vi.useRealTimers()
})

describe('formulärutkast', () => {
  it('returnerar utkastet till samma användare som sparade det', () => {
    const storage = fakeStorage()
    expect(writeDraft(storage, 'user-a', FORM_KEY, VALUES)).toBe(true)
    expect(readDraft(storage, 'user-a', FORM_KEY)).toEqual(VALUES)
    expect(storage.has(scopedDraftKey('user-a', FORM_KEY)!)).toBe(true)
    expect(storage.has(FORM_KEY)).toBe(false)
  })

  it('vägrar en annan användare på samma enhet', () => {
    const storage = fakeStorage()
    writeDraft(storage, 'user-a', FORM_KEY, VALUES)
    expect(readDraft(storage, 'user-b', FORM_KEY)).toBeNull()
    expect(readDraft(storage, 'user-a', FORM_KEY)).toEqual(VALUES)
  })

  it('vägrar utloggad användning', () => {
    const storage = fakeStorage()
    writeDraft(storage, 'user-a', FORM_KEY, VALUES)
    expect(readDraft(storage, null, FORM_KEY)).toBeNull()
    expect(readDraft(storage, 'user-a', FORM_KEY)).toEqual(VALUES)
  })

  it('använder aldrig det gamla formatet utan ägare', () => {
    const storage = fakeStorage({
      [FORM_KEY]: JSON.stringify({ at: Date.now(), values: VALUES }),
    })
    expect(isLegacyDraftKey(FORM_KEY)).toBe(true)
    expect(readDraft(storage, 'user-a', FORM_KEY)).toBeNull()
    expect(storage.has(FORM_KEY)).toBe(false)
  })

  it('raderar ett utkast som tillhör någon annan i stället för att visa det', () => {
    const key = scopedDraftKey('user-a', FORM_KEY)!
    const storage = fakeStorage({
      [key]: JSON.stringify({ userId: 'user-b', at: Date.now(), values: VALUES }),
    })
    expect(readDraft(storage, 'user-a', FORM_KEY)).toBeNull()
    expect(storage.has(key)).toBe(false)
  })

  it('raderar trasigt utkast i stället för att kasta', () => {
    const key = scopedDraftKey('user-a', FORM_KEY)!
    const storage = fakeStorage({ [key]: '{inte json' })
    expect(readDraft(storage, 'user-a', FORM_KEY)).toBeNull()
    expect(storage.has(key)).toBe(false)
  })

  it('raderar utkast äldre än sju dagar', () => {
    const storage = fakeStorage()
    const savedAt = Date.now() - DRAFT_MAX_AGE_MS
    writeDraft(storage, 'user-a', FORM_KEY, VALUES, savedAt)
    expect(readDraft(storage, 'user-a', FORM_KEY, Date.now())).toBeNull()
    expect(storage.has(scopedDraftKey('user-a', FORM_KEY)!)).toBe(false)
  })

  it('sparar inte utan användare', () => {
    const storage = fakeStorage()
    expect(writeDraft(storage, '', FORM_KEY, VALUES)).toBe(false)
    expect(storage.keys()).toEqual([])
  })

  it('removeDraft tar bara bort den egna nyckeln', () => {
    const storage = fakeStorage()
    writeDraft(storage, 'user-a', FORM_KEY, VALUES)
    writeDraft(storage, 'user-b', FORM_KEY, { notes: 'annan' })
    removeDraft(storage, 'user-a', FORM_KEY)
    expect(readDraft(storage, 'user-a', FORM_KEY)).toBeNull()
    expect(readDraft(storage, 'user-b', FORM_KEY)).toEqual({ notes: 'annan' })
  })

  it('clearAllDrafts tar bort alla utkast men lämnar övrig lagring', () => {
    const storage = fakeStorage({ other: 'kvar' })
    writeDraft(storage, 'user-a', FORM_KEY, VALUES)
    writeDraft(storage, 'user-b', 'draft:material:project-1', VALUES)
    storage.setItem('draft:deviation:project-1', JSON.stringify({ at: Date.now(), values: VALUES }))
    clearAllDrafts(storage)
    expect(storage.has(scopedDraftKey('user-a', FORM_KEY)!)).toBe(false)
    expect(storage.has(scopedDraftKey('user-b', 'draft:material:project-1')!)).toBe(false)
    expect(storage.has('draft:deviation:project-1')).toBe(false)
    expect(storage.getItem('other')).toBe('kvar')
  })

  it('skriver inte tillbaka utkast när en väntande sparning eller blur körs under utloggning', () => {
    vi.useFakeTimers()
    const storage = fakeStorage()
    expect(writeDraft(storage, 'user-a', FORM_KEY, VALUES)).toBe(true)

    let timer: ReturnType<typeof setTimeout> | undefined
    const save = () => {
      if (areDraftWritesFrozen()) return
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (areDraftWritesFrozen()) return
        writeDraft(storage, 'user-a', FORM_KEY, VALUES)
      }, 400)
    }
    const unregister = registerPendingDraftSave(() => {
      clearTimeout(timer)
      timer = undefined
    })

    save()
    forgetDraftsOnLogout(storage)
    expect(areDraftWritesFrozen()).toBe(true)
    expect(storage.has(scopedDraftKey('user-a', FORM_KEY)!)).toBe(false)

    // Blur/change efter att utloggningen startat får inte schemalägga en ny sparning.
    save()
    vi.advanceTimersByTime(400)
    expect(writeDraft(storage, 'user-a', FORM_KEY, VALUES)).toBe(false)
    expect(readDraft(storage, 'user-a', FORM_KEY)).toBeNull()
    expect(storage.keys().filter((key) => key.startsWith('draft:'))).toEqual([])
    unregister()

    resumeDraftWrites()
    expect(writeDraft(storage, 'user-b', FORM_KEY, { notes: 'nästa' })).toBe(true)
    expect(readDraft(storage, 'user-b', FORM_KEY)).toEqual({ notes: 'nästa' })
  })

  it('återupptar sparning om utloggningen misslyckas och användaren blir kvar', () => {
    const storage = fakeStorage()
    writeDraft(storage, 'user-a', FORM_KEY, VALUES)
    forgetDraftsOnLogout(storage)
    expect(writeDraft(storage, 'user-a', FORM_KEY, VALUES)).toBe(false)

    resumeDraftWrites()
    expect(areDraftWritesFrozen()).toBe(false)
    expect(writeDraft(storage, 'user-a', FORM_KEY, VALUES)).toBe(true)
    expect(readDraft(storage, 'user-a', FORM_KEY)).toEqual(VALUES)
  })
})
