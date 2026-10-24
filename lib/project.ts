import 'server-only'
import { notFound } from 'next/navigation'
import { createClient } from './supabase/server'
import type { Project } from './types'

// Hämtar projektet eller ger 404 – RLS döljer andra företags projekt.
export async function getProjectOr404(id: string) {
  const db = await createClient()
  const { data } = await db.from('projects').select('*').eq('id', id).maybeSingle()
  if (!data) notFound()
  return { db, project: data as Project }
}
