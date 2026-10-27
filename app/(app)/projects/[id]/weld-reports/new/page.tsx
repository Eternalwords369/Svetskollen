import type { Metadata } from 'next'
import { requireUser } from '@/lib/auth'
import { getFormSettings } from '@/lib/data'
import { getProjectOr404 } from '@/lib/project'
import { WeldReportForm } from '@/components/forms/WeldReportForm'
import { PageHeader } from '@/components/ui'
import type { Wps } from '@/lib/types'

export const metadata: Metadata = { title: 'Nytt svetsprotokoll' }

export default async function NewWeldReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const user = await requireUser()
  const { db, project } = await getProjectOr404(id)
  const [{ data: colleagues }, settings, { data: wpsList }] = await Promise.all([
    db.from('users').select('id, full_name').is('deactivated_at', null).order('full_name'),
    getFormSettings(db, user.company_id),
    db.from('wps').select('*').eq('active', true).order('reference'),
  ])
  return (
    <>
      <PageHeader title="Svetsprotokoll" back={`/projects/${id}`} />
      <p className="-mt-3 mb-5 text-muted">
        {project.project_number} · {project.title}
      </p>
      <WeldReportForm
        projectId={project.id}
        user={user}
        colleagues={colleagues ?? []}
        settings={settings}
        wpsList={(wpsList ?? []) as Wps[]}
      />
    </>
  )
}
