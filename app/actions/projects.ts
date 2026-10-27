'use server'

import { revalidatePath } from 'next/cache'
import { assertUser } from '@/lib/auth'
import { dbError, guard } from '@/lib/action-utils'
import { createClient } from '@/lib/supabase/server'
import { parse, projectSchema } from '@/lib/validation'
import type { ActionResult, ProjectStatus } from '@/lib/types'
import { PROJECT_STATUSES } from '@/lib/types'

export async function createProject(input: unknown): Promise<ActionResult> {
  return guard(async () => {
    const user = await assertUser(['admin', 'supervisor'])
    const parsed = parse(projectSchema, input)
    if (parsed.error) return parsed.error
    const db = await createClient()
    const { data, error } = await db
      .from('projects')
      .insert({ ...parsed.data, company_id: user.company_id, created_by: user.id })
      .select('id')
      .single()
    if (error) return dbError(error)
    revalidatePath('/projects')
    revalidatePath('/dashboard')
    return { ok: true, id: data.id }
  })
}

export async function setProjectStatus(projectId: string, status: ProjectStatus): Promise<ActionResult> {
  return guard(async () => {
    await assertUser(['admin', 'supervisor'])
    if (!PROJECT_STATUSES.includes(status)) return { ok: false, message: 'Välj en status i listan.' }
    const db = await createClient()
    const { error } = await db.from('projects').update({ status }).eq('id', projectId)
    if (error) return dbError(error)
    revalidatePath(`/projects/${projectId}`)
    revalidatePath('/projects')
    return { ok: true }
  })
}
