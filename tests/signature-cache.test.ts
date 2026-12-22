import { describe, expect, it } from 'vitest'
import {
  clearCachedSignature,
  readCachedSignature,
  SESSION_SIG_KEY,
  writeCachedSignature,
} from '@/lib/signature-cache'

const PNG = 'data:image/png;base64,iVBORw0KGgo='

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    has: (key: string) => map.has(key),
  }
}

describe('signaturcache', () => {
  it('returnerar signaturen till samma användare som sparade den', () => {
    const storage = fakeStorage()
    expect(writeCachedSignature(storage, 'user-a', PNG)).toBe(true)
    expect(readCachedSignature(storage, 'user-a')).toBe(PNG)
  })

  it('vägrar en annan användare på samma enhet och raderar cachen', () => {
    const storage = fakeStorage()
    writeCachedSignature(storage, 'user-a', PNG)
    expect(readCachedSignature(storage, 'user-b')).toBeNull()
    expect(storage.has(SESSION_SIG_KEY)).toBe(false)
    // Inte heller ägaren kan få tillbaka den efter att den raderats.
    expect(readCachedSignature(storage, 'user-a')).toBeNull()
  })

  it('vägrar utloggad användning och raderar cachen', () => {
    const storage = fakeStorage()
    writeCachedSignature(storage, 'user-a', PNG)
    expect(readCachedSignature(storage, null)).toBeNull()
    expect(storage.has(SESSION_SIG_KEY)).toBe(false)
  })

  it('använder aldrig det gamla formatet utan ägare', () => {
    const storage = fakeStorage({ [SESSION_SIG_KEY]: PNG })
    expect(readCachedSignature(storage, 'user-a')).toBeNull()
    expect(storage.has(SESSION_SIG_KEY)).toBe(false)
  })

  it('raderar trasig cache i stället för att kasta', () => {
    const storage = fakeStorage({ [SESSION_SIG_KEY]: '{inte json' })
    expect(readCachedSignature(storage, 'user-a')).toBeNull()
    expect(storage.has(SESSION_SIG_KEY)).toBe(false)
  })

  it('sparar inte utan användare eller med fel format', () => {
    const storage = fakeStorage()
    expect(writeCachedSignature(storage, '', PNG)).toBe(false)
    expect(writeCachedSignature(storage, 'user-a', 'inte-en-bild')).toBe(false)
    expect(storage.has(SESSION_SIG_KEY)).toBe(false)
  })

  it('clearCachedSignature tar bort cachen', () => {
    const storage = fakeStorage()
    writeCachedSignature(storage, 'user-a', PNG)
    clearCachedSignature(storage)
    expect(readCachedSignature(storage, 'user-a')).toBeNull()
  })
})
