import type { Metadata } from 'next'
import { requireUser } from '@/lib/auth'
import { getProjectOr404 } from '@/lib/project'
import { Card, Dl, PageHeader } from '@/components/ui'

export const metadata: Metadata = { title: 'PDF-rapport' }

export default async function PdfPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  await requireUser(['admin', 'supervisor'])
  const { db, project } = await getProjectOr404(id)

  const [materials, welds, deviations] = await Promise.all(
    (['materials', 'weld_reports', 'deviations'] as const).map(async (t) => {
      const { data } = await db.from(t).select('status').eq('project_id', id)
      return (data ?? []).map((r) => r.status as string)
    }),
  )
  const open = deviations.filter((st) => st === 'open' || st === 'in_progress').length
  const pending = [...materials, ...welds].filter((st) => st === 'pending').length
  const warnings = [
    open ? (open === 1 ? '1 avvikelse är fortfarande öppen.' : `${open} avvikelser är fortfarande öppna.`) : null,
    pending ? (pending === 1 ? '1 post väntar på granskning.' : `${pending} poster väntar på granskning.`) : null,
  ].filter(Boolean)

  return (
    <div className="space-y-5">
      <PageHeader title="PDF-rapport" back={`/projects/${id}`} />
      <Card className="space-y-4">
        <Dl
          items={[
            ['Projekt', `${project.project_number} · ${project.title}`],
            ['Kund', project.customer_name],
            ['Materialkontroller', String(materials.length)],
            ['Svetsprotokoll', String(welds.length)],
            ['Avvikelser', String(deviations.length)],
          ]}
        />
        {warnings.length > 0 && (
          <div className="rounded-lg border border-warn/30 bg-warn/5 p-3 text-sm text-warn">
            {warnings.map((w) => (
              <p key={w}>{w}</p>
            ))}
            <p className="mt-1">Rapporten kan ändå skapas och visar aktuell status.</p>
          </div>
        )}
        <p className="text-sm text-muted">
          Rapporten innehåller företagsuppgifter, alla kontroller med bilder, signaturer och ett unikt dokument-ID. Varje
          export loggas.
        </p>
        <a
          href={`/projects/${id}/pdf/download`}
          className="inline-flex min-h-12 w-full items-center justify-center rounded-lg bg-accent px-5 font-semibold text-white hover:bg-accent-dark sm:w-auto"
        >
          Ladda ner PDF
        </a>
      </Card>
    </div>
  )
}
