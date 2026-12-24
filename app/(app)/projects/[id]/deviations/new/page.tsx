import type { Metadata } from 'next'
import { requireUser } from '@/lib/auth'
import { getFormSettings } from '@/lib/data'
import { getProjectOr404 } from '@/lib/project'
import { DeviationForm } from '@/components/forms/DeviationForm'
import { PageHeader } from '@/components/ui'

export const metadata: Metadata = { title: 'Ny avvikelse' }

export default async function NewDeviationPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ material_id?: string; weld_report_id?: string; description?: string }>
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams])
  const user = await requireUser()
  const { db, project } = await getProjectOr404(id)
  const [colleagues, materials, welds, settings] = await Promise.all([
    db.from('users').select('id, full_name').is('deactivated_at', null).order('full_name'),
    db.from('materials').select('id, material_type, grade, charge_number').eq('project_id', id).order('created_at'),
    db.from('weld_reports').select('id, drawing_position, wps_reference').eq('project_id', id).order('created_at'),
    getFormSettings(db, user.company_id),
  ])
  const linked = sp.material_id ? `m:${sp.material_id}` : sp.weld_report_id ? `w:${sp.weld_report_id}` : undefined

  return (
    <>
      <PageHeader title="Avvikelse- och åtgärdsrapport" back={`/projects/${id}`} />
      <p className="-mt-3 mb-5 text-muted">
        {project.project_number} · {project.title}
      </p>
      <DeviationForm
        projectId={project.id}
        companyId={user.company_id}
        userId={user.id}
        colleagues={colleagues.data ?? []}
        materials={(materials.data ?? []).map((m) => ({ id: m.id, label: `${m.material_type} ${m.grade} – charge ${m.charge_number}` }))}
        weldReports={(welds.data ?? []).map((w) => ({ id: w.id, label: `${w.drawing_position} – ${w.wps_reference}` }))}
        linked={linked}
        description={sp.description?.slice(0, 2000)}
        settings={settings}
      />
    </>
  )
}
