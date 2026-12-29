import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { requireUser } from '@/lib/auth'
import { DataLoadError, getProjectBundle, signedUrls } from '@/lib/data'
import { formatDate, projectStatusLabel } from '@/lib/labels'
import { canExportPdf, canManageProjects } from '@/lib/permissions'
import { createClient } from '@/lib/supabase/server'
import { ProjectStatusSelect } from '@/components/ProjectStatusSelect'
import { ProjectRecordsInteractive } from '@/components/ProjectRecordsInteractive'
import { Card, Dl, LinkButton, PageHeader } from '@/components/ui'

export const metadata: Metadata = { title: 'Projekt' }

const savedText: Record<string, string> = {
  material: 'Materialkontrollen är sparad.',
  weld: 'Svetsprotokollet är sparat.',
  deviation: 'Avvikelsen är registrerad.',
  hot_work: 'Heta Arbeten-tillståndet är sparat.',
}

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ saved?: string }>
}) {
  const [{ id }, { saved }] = await Promise.all([params, searchParams])
  const user = await requireUser()
  const db = await createClient()
  let bundle
  try {
    bundle = await getProjectBundle(db, id)
  } catch (e) {
    if (e instanceof DataLoadError) {
      return (
        <div className="space-y-6">
          <PageHeader title="Projekt" back="/projects" />
          <Card>
            <p>Projektets uppgifter kunde inte hämtas. Ladda om sidan och försök igen.</p>
          </Card>
        </div>
      )
    }
    throw e
  }
  if (!bundle) notFound()

  const { project, materials, weldReports, deviations, hotWorkPermits, signatures } = bundle
  const usersRecord = Object.fromEntries(bundle.users.map((u) => [u.id, u]))
  const name = (uid: string | null) => (uid ? (usersRecord[uid]?.full_name ?? 'Okänd') : '–')

  const urlsMap = await signedUrls(db, [
    ...[...materials, ...weldReports, ...deviations].flatMap((r) => r.photo_urls),
    ...signatures.map((s) => s.signature_image_url),
  ])
  const urlsRecord = Object.fromEntries(urlsMap.entries())

  const colleagues = bundle.users.filter((u) => !u.deactivated_at).map((u) => ({ id: u.id, full_name: u.full_name }))
  const base = `/projects/${project.id}`

  return (
    <div className="space-y-6">
      <PageHeader title={project.title} back="/projects" />

      {saved && savedText[saved] && (
        <p role="status" className="rounded-lg border border-ok/30 bg-ok/10 p-3 font-medium text-ok">
          {savedText[saved]}
        </p>
      )}

      <Card className="space-y-4">
        <Dl
          items={[
            ['Projektnummer', project.project_number],
            ['Kund', project.customer_name],
            ...(canManageProjects(user.role) ? [] : ([['Status', projectStatusLabel[project.status]]] as [string, string][])),
            ['Skapat', `${formatDate(project.created_at)} av ${name(project.created_by)}`],
          ]}
        />

        {(canManageProjects(user.role) || canExportPdf(user.role)) && (
          <div className="flex flex-wrap items-end gap-3 border-t border-line pt-4">
            {canManageProjects(user.role) && (
              <div className="min-w-48 flex-1">
                <ProjectStatusSelect projectId={project.id} status={project.status} />
              </div>
            )}
            {canExportPdf(user.role) && (
              <div className="flex flex-wrap gap-2">
                <LinkButton href={`${base}/pdf`} variant="secondary">
                  Förhandsgranska PDF
                </LinkButton>
                <a
                  href={`${base}/pdf/download`}
                  className="inline-flex min-h-12 items-center justify-center rounded-lg border border-line bg-surface px-5 font-semibold text-ink hover:bg-canvas"
                >
                  Ladda ner PDF
                </a>
              </div>
            )}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <LinkButton href={`${base}/materials/new`}>Registrera material</LinkButton>
        <LinkButton href={`${base}/weld-reports/new`}>Registrera svets</LinkButton>
        <LinkButton href={`${base}/deviations/new`} variant="secondary">
          Rapportera avvikelse
        </LinkButton>
      </div>

      <ProjectRecordsInteractive
        projectId={project.id}
        user={user}
        materials={materials}
        weldReports={weldReports}
        deviations={deviations}
        hotWorkPermits={hotWorkPermits}
        signatures={signatures}
        usersRecord={usersRecord}
        urlsRecord={urlsRecord}
        colleagues={colleagues}
        wps={bundle.wps}
      />
    </div>
  )
}
