import type { Metadata } from 'next'
import { requireUser } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { projectStatusLabel } from '@/lib/labels'
import { isIsoDate, likePattern, param } from '@/lib/search'
import { PROJECT_STATUSES, type Project } from '@/lib/types'
import { ProjectList } from '@/components/ProjectList'
import { Button, Card, PageHeader, inputCls } from '@/components/ui'

export const metadata: Metadata = { title: 'Arkiv' }

export default async function ArchivePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser()
  const sp = await searchParams
  const q = param(sp.q)
  const customer = param(sp.customer)
  const from = param(sp.from)
  const to = param(sp.to)
  const welder = param(sp.welder)
  const status = param(sp.status)
  const searched = Boolean(q || customer || from || to || welder || status)

  const db = await createClient()
  const { data: users } = await db.from('users').select('id, full_name').order('full_name')

  let projects: Project[] = []
  if (searched) {
    let query = db.from('projects').select('*').order('created_at', { ascending: false }).limit(200)
    if (q) query = query.or(`project_number.ilike."${likePattern(q)}",title.ilike."${likePattern(q)}"`)
    if (customer) query = query.ilike('customer_name', likePattern(customer))
    if (isIsoDate(from)) query = query.gte('created_at', from)
    if (isIsoDate(to)) query = query.lt('created_at', `${to}T23:59:59.999`)
    if ((PROJECT_STATUSES as readonly string[]).includes(status)) query = query.eq('status', status)
    if (welder) {
      const { data: welds } = await db.from('weld_reports').select('project_id').eq('welder_id', welder)
      query = query.in('id', [...new Set((welds ?? []).map((w) => w.project_id))])
    }
    projects = ((await query).data ?? []) as Project[]
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Arkiv" />
      <Card>
        <form className="grid gap-3 sm:grid-cols-3">
          <label className="space-y-1 text-sm font-medium sm:col-span-2">
            Projektnummer eller titel
            <input name="q" defaultValue={q} type="search" className={inputCls} />
          </label>
          <label className="space-y-1 text-sm font-medium">
            Kund
            <input name="customer" defaultValue={customer} className={inputCls} />
          </label>
          <label className="space-y-1 text-sm font-medium">
            Svetsare
            <select name="welder" defaultValue={welder} className={inputCls}>
              <option value="">Alla</option>
              {(users ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm font-medium">
            Status
            <select name="status" defaultValue={status} className={inputCls}>
              <option value="">Alla</option>
              {PROJECT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {projectStatusLabel[s]}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-sm font-medium">
              Från
              <input type="date" name="from" defaultValue={from} className={inputCls} />
            </label>
            <label className="space-y-1 text-sm font-medium">
              Till
              <input type="date" name="to" defaultValue={to} className={inputCls} />
            </label>
          </div>
          <Button type="submit" className="sm:col-span-3">
            Sök i arkivet
          </Button>
        </form>
      </Card>
      {searched ? (
        <ProjectList projects={projects} empty="Inga projekt matchar sökningen. Prova med färre filter." />
      ) : (
        <p className="text-center text-muted">Sök på projektnummer, kund, datum, svetsare eller status.</p>
      )}
    </div>
  )
}
