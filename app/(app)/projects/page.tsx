import type { Metadata } from 'next'
import { requireUser } from '@/lib/auth'
import { canManageProjects } from '@/lib/permissions'
import { createClient } from '@/lib/supabase/server'
import { projectStatusLabel } from '@/lib/labels'
import { isIsoDate, likePattern, param } from '@/lib/search'
import { PROJECT_STATUSES, type Project } from '@/lib/types'
import { ProjectForm } from '@/components/forms/ProjectForm'
import { ProjectList } from '@/components/ProjectList'
import { Button, Card, PageHeader, inputCls } from '@/components/ui'

export const metadata: Metadata = { title: 'Projekt' }

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser()
  const sp = await searchParams
  const status = param(sp.status) || 'active'
  const customer = param(sp.customer)
  const from = param(sp.from)
  const to = param(sp.to)

  const db = await createClient()
  let query = db.from('projects').select('*').order('created_at', { ascending: false }).limit(200)
  if ((PROJECT_STATUSES as readonly string[]).includes(status)) query = query.eq('status', status)
  if (customer) query = query.ilike('customer_name', likePattern(customer))
  if (isIsoDate(from)) query = query.gte('created_at', from)
  if (isIsoDate(to)) query = query.lt('created_at', `${to}T23:59:59.999`)
  const { data } = await query

  return (
    <div className="space-y-6">
      <PageHeader title="Projekt" />

      {canManageProjects(user.role) && (
        <details className="group rounded-xl border border-line bg-surface">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between px-4 font-semibold">
            Nytt projekt
            <span className="text-xl text-muted group-open:rotate-45">+</span>
          </summary>
          <div className="border-t border-line p-4">
            <ProjectForm />
          </div>
        </details>
      )}

      <Card>
        <form className="grid gap-3 sm:grid-cols-[1fr_1.5fr_1fr_1fr_auto] sm:items-end">
          <label className="space-y-1 text-sm font-medium">
            Status
            <select name="status" defaultValue={status} className={inputCls}>
              {PROJECT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {projectStatusLabel[s]}
                </option>
              ))}
              <option value="all">Alla</option>
            </select>
          </label>
          <label className="space-y-1 text-sm font-medium">
            Kund
            <input name="customer" defaultValue={customer} className={inputCls} />
          </label>
          <label className="space-y-1 text-sm font-medium">
            Från
            <input type="date" name="from" defaultValue={from} className={inputCls} />
          </label>
          <label className="space-y-1 text-sm font-medium">
            Till
            <input type="date" name="to" defaultValue={to} className={inputCls} />
          </label>
          <Button type="submit" variant="secondary">
            Filtrera projekt
          </Button>
        </form>
      </Card>

      <ProjectList projects={(data ?? []) as Project[]} empty="Inga projekt matchar filtret." />
    </div>
  )
}
