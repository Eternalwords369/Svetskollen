import 'server-only'
import { createHash } from 'node:crypto'
import { headers } from 'next/headers'
import { AuthError } from './auth'
import type { ActionResult } from './types'

type PgError = { code?: string; message: string }

// Översätter databasfel till begripliga meddelanden. Triggers skriver redan på svenska.
export function dbError(error: PgError): ActionResult {
  if (error.code === '23505') return { ok: false, message: 'Det finns redan en post med samma nummer' }
  if (error.code === '42501' && /row-level security/i.test(error.message))
    return { ok: false, message: 'Du saknar behörighet för detta' }
  if (['23503', '23514', '42501', 'P0001'].includes(error.code ?? '')) return { ok: false, message: error.message }
  console.error(error)
  return { ok: false, message: 'Något gick fel när posten skulle sparas. Försök igen.' }
}

export async function guard(fn: () => Promise<ActionResult>): Promise<ActionResult> {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof AuthError) return { ok: false, message: e.message }
    console.error(e)
    return { ok: false, message: 'Något gick fel. Kontrollera anslutningen och försök igen.' }
  }
}

// Utan hemligt salt går IP-hashen att gissa fram, så produktion vägrar signera utan det.
function ipHashSecret() {
  const secret = process.env.IP_HASH_SECRET ?? ''
  if (secret.length >= 32) return secret
  if (process.env.NODE_ENV === 'production') throw new Error('IP_HASH_SECRET saknas eller är kortare än 32 tecken')
  return secret
}

export async function ipHash() {
  const h = await headers()
  const ip = h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || 'unknown'
  return createHash('sha256').update(`${ipHashSecret()}:${ip}`).digest('hex')
}
