import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { requireUser } from '@/lib/auth'
import { getProjectBundle, signedUrls } from '@/lib/data'
import {
  certificateTypeLabel,
  deviationTypeLabel,
  dispositionLabel,
  formatDate,
  formatDateTime,
  projectStatusLabel,
} from '@/lib/labels'
import { canExportPdf, canManageProjects, canReview, canUpdateRecord, nextDeviationStatuses } from '@/lib/permissions'
import { processRows } from '@/lib/heat-input'
import { createClient } from '@/lib/supabase/server'
import type { Signature } from '@/lib/types'
import { DeviationStatusPanel } from '@/components/forms/DeviationStatusPanel'
import { ReviewPanel } from '@/components/forms/ReviewPanel'
import { ProjectStatusSelect } from '@/components/ProjectStatusSelect'
import { PhotoGrid, SignatureList } from '@/components/RecordParts'
import { Card, Dl, Empty, LinkButton, PageHeader, StatusBadge } from '@/components/ui'

export const metadata: Metadata = { title: 'Projekt' }

const savedText: Record<string, string> = {
  material: 'Materialkontrollen är sparad.',
  weld: 'Svetsprotokollet är sparat.',
  deviation: 'Avvikelsen är registrerad.',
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
  const bundle = await getProjectBundle(db, id)
  if (!bundle) notFound()

  const { project, materials, weldReports, deviations, signatures } = bundle
  const users = new Map(bundle.users.map((u) => [u.id, u]))
  const wpsById = new Map(bundle.wps.map((w) => [w.id, w]))
  const name = (uid: string | null) => (uid ? (users.get(uid)?.full_name ?? 'Okänd') : '–')
  const sigsFor = (recordId: string): Signature[] => signatures.filter((s) => s.record_id === recordId)
  const urls = await signedUrls(db, [
    ...[...materials, ...weldReports, ...deviations].flatMap((r) => r.photo_urls),
    ...signatures.map((s) => s.signature_image_url),
  ])
  const colleagues = bundle.users.map((u) => ({ id: u.id, full_name: u.full_name }))
  const base = `/projects/${project.id}`

  return (
    <div className="space-y-8">
      <PageHeader title={project.title} back="/projects" />

      {saved && savedText[saved] && (
        <p role="status" className="rounded-lg bg-ok/10 p-3 font-medium text-ok">
          {savedText[saved]}
        </p>
      )}

      <Card className="space-y-4">
        <Dl
          items={[
            ['Projektnummer', project.project_number],
            ['Kund', project.customer_name],
            ['Status', projectStatusLabel[project.status]],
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
              <LinkButton href={`${base}/pdf`} variant="secondary">
                PDF-rapport
              </LinkButton>
            )}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <LinkButton href={`${base}/materials/new`}>+ Materialkontroll</LinkButton>
        <LinkButton href={`${base}/weld-reports/new`}>+ Svetsprotokoll</LinkButton>
        <LinkButton href={`${base}/deviations/new`} variant="secondary">
          + Avvikelse
        </LinkButton>
      </div>

      <section className="space-y-3" id="material">
        <h2 className="text-lg font-semibold">Materialkontroller ({materials.length})</h2>
        {materials.length ? (
          materials.map((m) => (
            <Card key={m.id} className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">
                    {m.material_type} {m.grade} {m.dimension && `· ${m.dimension}`}
                  </p>
                  <p className="text-sm text-muted">
                    {m.supplier} · levererad {formatDate(m.delivery_date)}
                  </p>
                </div>
                <StatusBadge status={m.status} />
              </div>
              <Dl
                items={[
                  ['Charge', m.charge_number],
                  ['Certifikat', `${certificateTypeLabel[m.certificate_type] ?? m.certificate_type}${m.certificate_number ? ` · ${m.certificate_number}` : ''}`],
                  ['Registrerad', `${formatDateTime(m.created_at)} av ${name(m.created_by)}`],
                  ['Kontrollerad', m.checked_at ? `${formatDateTime(m.checked_at)} av ${name(m.checked_by)}` : '–'],
                  ['Anteckningar', m.notes],
                ]}
              />
              <PhotoGrid paths={m.photo_urls} urls={urls} />
              <SignatureList signatures={sigsFor(m.id)} users={users} urls={urls} />
              {canReview(user.role) && m.status !== 'approved' && (
                <ReviewPanel recordType="material" recordId={m.id} companyId={user.company_id} />
              )}
            </Card>
          ))
        ) : (
          <Empty>Inga materialkontroller registrerade.</Empty>
        )}
      </section>

      <section className="space-y-3" id="svets">
        <h2 className="text-lg font-semibold">Svetsprotokoll ({weldReports.length})</h2>
        {weldReports.length ? (
          weldReports.map((w) => (
            <Card key={w.id} className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">{w.drawing_position}</p>
                  <p className="text-sm text-muted">
                    {w.wps_reference} · {w.welding_method} · {formatDate(w.weld_date)}
                  </p>
                </div>
                <StatusBadge status={w.status} />
              </div>
              <Dl
                items={[
                  ['Svetsare', `${name(w.welder_id)}${w.welder_certificate ? ` (${w.welder_certificate})` : ''}`],
                  ['Grundmaterial', w.base_material],
                  ['Tillsats', w.filler_material],
                  ...processRows(w, w.wps_id ? wpsById.get(w.wps_id) : null).map(([k, v]): [string, React.ReactNode] =>
                    k === 'Inom WPS' && v.startsWith('Nej') ? [k, <span className="font-medium text-bad">{v}</span>] : [k, v],
                  ),
                  ['Visuell kontroll', w.visual_inspection_result],
                  ['Kontrollerad', w.checked_at ? `${formatDateTime(w.checked_at)} av ${name(w.checked_by)}` : '–'],
                  ['Anteckningar', w.notes],
                ]}
              />
              <PhotoGrid paths={w.photo_urls} urls={urls} />
              <SignatureList signatures={sigsFor(w.id)} users={users} urls={urls} />
              {canReview(user.role) && w.status !== 'approved' && (
                <ReviewPanel recordType="weld_report" recordId={w.id} companyId={user.company_id} />
              )}
            </Card>
          ))
        ) : (
          <Empty>Inga svetsprotokoll registrerade.</Empty>
        )}
      </section>

      <section className="space-y-3 scroll-mt-20" id="avvikelser">
        <h2 className="text-lg font-semibold">Avvikelser ({deviations.length})</h2>
        {deviations.length ? (
          deviations.map((d) => {
            const allowed = canUpdateRecord(user, d, 'deviation') ? nextDeviationStatuses(d.status, user.role) : []
            const material = materials.find((m) => m.id === d.material_id)
            const weld = weldReports.find((w) => w.id === d.weld_report_id)
            return (
              <Card key={d.id} className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">{deviationTypeLabel[d.type] ?? d.type}</p>
                    <p className="text-sm text-muted">
                      {formatDateTime(d.created_at)} av {name(d.created_by)}
                    </p>
                  </div>
                  <StatusBadge status={d.status} />
                </div>
                <p className="whitespace-pre-line">{d.description}</p>
                <Dl
                  items={[
                    ['Gäller', material ? `Material: ${material.material_type} ${material.grade}, charge ${material.charge_number}` : weld ? `Svets: ${weld.drawing_position}` : 'Projektet'],
                    ['Disposition', dispositionLabel[d.disposition]],
                    ['Åtgärd', d.action],
                    ['Ansvarig', name(d.responsible_user_id)],
                    ['Åtgärdad', formatDateTime(d.resolved_at)],
                  ]}
                />
                <PhotoGrid paths={d.photo_urls} urls={urls} />
                <SignatureList signatures={sigsFor(d.id)} users={users} urls={urls} />
                {allowed.length > 0 && (
                  <DeviationStatusPanel
                    deviationId={d.id}
                    companyId={user.company_id}
                    allowed={allowed}
                    action={d.action}
                    responsibleId={d.responsible_user_id}
                    colleagues={colleagues}
                  />
                )}
              </Card>
            )
          })
        ) : (
          <Empty>Inga avvikelser registrerade.</Empty>
        )}
      </section>
    </div>
  )
}
