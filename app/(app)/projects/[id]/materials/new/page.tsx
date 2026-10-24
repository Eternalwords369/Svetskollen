import type { Metadata } from 'next'
import { requireUser } from '@/lib/auth'
import { getProjectOr404 } from '@/lib/project'
import { MaterialForm } from '@/components/forms/MaterialForm'
import { PageHeader } from '@/components/ui'

export const metadata: Metadata = { title: 'Ny materialkontroll' }

export default async function NewMaterialPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const user = await requireUser()
  const { project } = await getProjectOr404(id)
  return (
    <>
      <PageHeader title="Material- och mottagningskontroll" back={`/projects/${id}`} />
      <p className="-mt-3 mb-5 text-muted">
        {project.project_number} · {project.title}
      </p>
      <MaterialForm projectId={project.id} companyId={user.company_id} role={user.role} />
    </>
  )
}
