import Link from 'next/link'
import type { Metadata } from 'next'
import { requireUser } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { deviationTypeLabel, formatDate, formatDateTime } from '@/lib/labels'
import { Card, Empty, LinkButton, StatusBadge } from '@/components/ui'

export const metadata: Metadata = { title: 'Översikt' }

type Ref = { project_number: string; title: string } | null
type Recent = { kind: string; id: string; project_id: string; status: string; created_at: string; text: string; projects: Ref }

export default async function DashboardPage() {
  const user = await requireUser()
  const db = await createClient()
  const embed = 'projects(project_number, title)'

  const [projects, openDeviations, materials, welds, deviations] = await Promise.all([
    db.from('projects').select('id, project_number, customer_name, title, created_at', { count: 'exact' }).eq('status', 'active').order('created_at', { ascending: false }).limit(6),
    db.from('deviations').select(`id, project_id, type, description, status, created_at, ${embed}`, { count: 'exact' }).in('status', ['open', 'in_progress']).order('created_at').limit(8),
    db.from('materials').select(`id, project_id, status, created_at, material_type, grade, ${embed}`).order('created_at', { ascending: false }).limit(8),
    db.from('weld_reports').select(`id, project_id, status, created_at, drawing_position, wps_reference, ${embed}`).order('created_at', { ascending: false }).limit(8),
    db.from('deviations').select(`id, project_id, status, created_at, type, ${embed}`).order('created_at', { ascending: false }).limit(8),
  ])

  const recent: Recent[] = [
    ...(materials.data ?? []).map((m) => ({ ...m, kind: 'Material', text: `${m.material_type} ${m.grade}` })),
    ...(welds.data ?? []).map((w) => ({ ...w, kind: 'Svets', text: `${w.drawing_position} · ${w.wps_reference}` })),
    ...(deviations.data ?? []).map((d) => ({ ...d, kind: 'Avvikelse', text: deviationTypeLabel[d.type] ?? d.type })),
  ]
    .map((r) => r as unknown as Recent)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 8)

  return (
    <div className="space-y-8">
      <div>
        <p className="text-muted">Hej {user.full_name.split(' ')[0]}</p>
        <h1 className="text-2xl font-semibold tracking-tight">Översikt</h1>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Card>
          <p className="text-sm text-muted">Aktiva projekt</p>
          <p className="text-3xl font-semibold tabular-nums">{projects.count ?? 0}</p>
        </Card>
        <Card className={openDeviations.count ? 'border-bad/40' : ''}>
          <p className="text-sm text-muted">Öppna avvikelser</p>
          <p className={`text-3xl font-semibold tabular-nums ${openDeviations.count ? 'text-bad' : ''}`}>{openDeviations.count ?? 0}</p>
        </Card>
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Öppna avvikelser</h2>
        {openDeviations.data?.length ? (
          <ul className="space-y-2">
            {openDeviations.data.map((d) => {
              const p = d.projects as unknown as Ref
              return (
                <li key={d.id}>
                  <Link href={`/projects/${d.project_id}#avvikelser`} className="block rounded-xl border border-line bg-surface p-4 hover:border-ink/30">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm text-muted">
                          {p?.project_number} · {deviationTypeLabel[d.type] ?? d.type} · {formatDate(d.created_at)}
                        </p>
                        <p className="truncate font-medium">{d.description}</p>
                      </div>
                      <StatusBadge status={d.status} />
                    </div>
                  </Link>
                </li>
              )
            })}
          </ul>
        ) : (
          <Empty>Inga öppna avvikelser.</Empty>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Aktiva projekt</h2>
          <Link href="/projects" className="inline-flex min-h-11 items-center text-sm font-medium text-accent">
            Visa alla projekt
          </Link>
        </div>
        {projects.data?.length ? (
          <ul className="grid gap-2 sm:grid-cols-2">
            {projects.data.map((p) => (
              <li key={p.id}>
                <Link href={`/projects/${p.id}`} className="block rounded-xl border border-line bg-surface p-4 hover:border-ink/30">
                  <p className="text-sm text-muted">
                    {p.project_number} · {p.customer_name}
                  </p>
                  <p className="font-medium">{p.title}</p>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="space-y-3">
            <Empty>Inga aktiva projekt ännu.</Empty>
            {user.role !== 'welder' && <LinkButton href="/projects">Skapa projekt</LinkButton>}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Senaste registreringar</h2>
        {recent.length ? (
          <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
            {recent.map((r) => (
              <li key={`${r.kind}-${r.id}`}>
                <Link href={`/projects/${r.project_id}`} className="flex items-center justify-between gap-3 p-4 hover:bg-canvas">
                  <div className="min-w-0">
                    <p className="text-sm text-muted">
                      {r.kind} · {r.projects?.project_number} · {formatDateTime(r.created_at)}
                    </p>
                    <p className="truncate font-medium">{r.text}</p>
                  </div>
                  <StatusBadge status={r.status} />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Inga registreringar ännu.</Empty>
        )}
      </section>
    </div>
  )
}
