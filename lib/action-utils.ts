import 'server-only'
import { createHash } from 'node:crypto'
import { headers } from 'next/headers'
import { AuthError } from './auth'
import type { ActionResult, RecordType } from './types'
import type { createClient } from './supabase/server'

type Db = Awaited<ReturnType<typeof createClient>>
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

export async function ipHash() {
  const h = await headers()
  const ip = h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || 'unknown'
  return createHash('sha256').update(`${process.env.IP_HASH_SECRET ?? ''}:${ip}`).digest('hex')
}

export async function insertSignature(db: Db, recordType: RecordType, recordId: string, imagePath: string) {
  const { error } = await db
    .from('signatures')
    .insert({ record_type: recordType, record_id: recordId, signature_image_url: imagePath, ip_hash: await ipHash() })
  return error
}
