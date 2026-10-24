import Link from 'next/link'
import { formatDate, projectStatusLabel } from '@/lib/labels'
import type { Project } from '@/lib/types'
import { Empty } from './ui'

export function ProjectList({ projects, empty }: { projects: Project[]; empty: string }) {
  if (!projects.length) return <Empty>{empty}</Empty>
  return (
    <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
      {projects.map((p) => (
        <li key={p.id}>
          <Link href={`/projects/${p.id}`} className="flex items-center justify-between gap-3 p-4 hover:bg-canvas">
            <div className="min-w-0">
              <p className="text-sm text-muted">
                {p.project_number} · {p.customer_name} · {formatDate(p.created_at)}
              </p>
              <p className="truncate font-medium">{p.title}</p>
            </div>
            <span className="shrink-0 text-xs font-semibold text-muted">{projectStatusLabel[p.status]}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
