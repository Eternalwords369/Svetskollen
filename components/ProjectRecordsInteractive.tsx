'use client'

import { useState, useMemo } from 'react'
import { Button, Card, Dl, LinkButton, StatusBadge } from '@/components/ui'
import { PhotoGrid, SignatureList } from '@/components/RecordParts'
import { ReviewPanel } from '@/components/forms/ReviewPanel'
import { DeviationStatusPanel } from '@/components/forms/DeviationStatusPanel'
import { HotWorkPermitPanel } from '@/components/HotWorkPermitPanel'
import {
  formatDate,
  formatDateTime,
  certificateTypeLabel,
  deviationTypeLabel,
  dispositionLabel,
} from '@/lib/labels'
import { canExportPdf, canReview, canUpdateRecord, nextDeviationStatuses } from '@/lib/permissions'
import { processRows } from '@/lib/heat-input'
import type {
  AppUser,
  Material,
  WeldReport,
  Wps,
  Deviation,
  HotWorkPermitRecord,
  Signature,
} from '@/lib/types'

type TabKey = 'all' | 'pending_review' | 'weld' | 'material' | 'deviation' | 'hot_work'

export function ProjectRecordsInteractive({
  projectId,
  user,
  materials,
  weldReports,
  deviations,
  hotWorkPermits = [],
  signatures,
  usersRecord,
  urlsRecord,
  colleagues,
  wps = [],
}: {
  projectId?: string
  user: AppUser
  materials: Material[]
  weldReports: WeldReport[]
  deviations: Deviation[]
  hotWorkPermits?: HotWorkPermitRecord[]
  signatures: Signature[]
  usersRecord: Record<string, AppUser>
  urlsRecord: Record<string, string>
  colleagues: { id: string; full_name: string }[]
  wps?: Wps[]
}) {
  const resolvedProjectId =
    projectId ??
    weldReports[0]?.project_id ??
    materials[0]?.project_id ??
    deviations[0]?.project_id ??
    hotWorkPermits[0]?.project_id ??
    ''

  const [activeTab, setActiveTab] = useState<TabKey>('all')
  const [query, setQuery] = useState('')
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({})

  const toggleExpand = (id: string) =>
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }))

  const name = (uid: string | null) => (uid ? (usersRecord[uid]?.full_name ?? 'Okänd') : '–')
  const sigsFor = (recordId: string): Signature[] =>
    signatures.filter((s) => s.record_id === recordId)

  const pendingReviewCount = useMemo(() => {
    const mPend = materials.filter((m) => m.status !== 'approved').length
    const wPend = weldReports.filter((w) => w.status !== 'approved').length
    return mPend + wPend
  }, [materials, weldReports])

  const totalControls = materials.length + weldReports.length
  const approvedControls =
    materials.filter((m) => m.status === 'approved').length +
    weldReports.filter((w) => w.status === 'approved').length
  const progressPct = totalControls > 0 ? Math.round((approvedControls / totalControls) * 100) : 0
  const openDevs = deviations.filter((d) => d.status !== 'closed').length

  const q = query.trim().toLowerCase()

  const filteredMaterials = materials.filter((m) => {
    if (activeTab === 'weld' || activeTab === 'deviation' || activeTab === 'hot_work') return false
    if (activeTab === 'pending_review' && m.status === 'approved') return false
    if (!q) return true
    return (
      m.material_type.toLowerCase().includes(q) ||
      m.grade.toLowerCase().includes(q) ||
      m.charge_number.toLowerCase().includes(q) ||
      m.supplier.toLowerCase().includes(q) ||
      (m.certificate_number ?? '').toLowerCase().includes(q)
    )
  })

  const filteredWelds = weldReports.filter((w) => {
    if (activeTab === 'material' || activeTab === 'deviation' || activeTab === 'hot_work') return false
    if (activeTab === 'pending_review' && w.status === 'approved') return false
    if (!q) return true
    return (
      w.drawing_position.toLowerCase().includes(q) ||
      w.wps_reference.toLowerCase().includes(q) ||
      w.welding_method.toLowerCase().includes(q) ||
      (w.base_material ?? '').toLowerCase().includes(q) ||
      name(w.welder_id).toLowerCase().includes(q)
    )
  })

  const filteredDeviations = deviations.filter((d) => {
    if (
      activeTab === 'weld' ||
      activeTab === 'material' ||
      activeTab === 'pending_review' ||
      activeTab === 'hot_work'
    )
      return false
    if (!q) return true
    return (
      d.description.toLowerCase().includes(q) ||
      d.type.toLowerCase().includes(q) ||
      (d.action ?? '').toLowerCase().includes(q)
    )
  })

  const allowPdf = canExportPdf(user.role) && Boolean(resolvedProjectId)
  const pdfHref = (type: string, id: string) =>
    allowPdf ? `/projects/${resolvedProjectId}/pdf/download?type=${type}&recordId=${id}` : undefined
  const base = `/projects/${resolvedProjectId}`

  const emptyList = (total: number, noun: string, create?: [string, string]) =>
    total > 0 && q ? (
      <EmptyState text={`Inga ${noun} matchar "${query.trim()}".`}>
        <Button type="button" variant="secondary" onClick={() => setQuery('')}>
          Rensa sökningen
        </Button>
      </EmptyState>
    ) : total > 0 ? (
      <EmptyState text={`Alla ${noun} är granskade.`} />
    ) : (
      <EmptyState text={`Inga ${noun} registrerade ännu.`}>
        {create && <LinkButton href={create[0]} variant="secondary">{create[1]}</LinkButton>}
      </EmptyState>
    )

  return (
    <div className="space-y-6">
      <div className="space-y-3 rounded-xl border border-line bg-surface p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold">Signeringsstatus</h2>
            <p className="text-sm text-muted">Spårbarhet enligt EN 1090 och ISO 3834</p>
          </div>
          {openDevs > 0 ? (
            <a href="#avvikelser" className="inline-flex min-h-11 items-center text-sm font-semibold text-bad underline-offset-4 hover:underline">
              {openDevs === 1 ? '1 öppen avvikelse' : `${openDevs} öppna avvikelser`}
            </a>
          ) : (
            <p className="inline-flex min-h-11 items-center text-sm font-semibold text-ok">Inga öppna avvikelser</p>
          )}
        </div>
        <p className="tabular-nums">
          <span className="text-lg font-semibold">
            {approvedControls} av {totalControls}
          </span>{' '}
          kontroller godkända och signerade
        </p>
        <div
          className="h-2 w-full overflow-hidden rounded-full bg-canvas"
          role="progressbar"
          aria-label="Andel signerade kontroller"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="h-full bg-ok" style={{ width: `${progressPct}%` }} />
        </div>
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div role="tablist" aria-label="Visa poster" className="flex items-center gap-1 overflow-x-auto rounded-lg border border-line bg-surface p-1">
          {(
            [
              ['all', 'Alla', totalControls + deviations.length + hotWorkPermits.length],
              ['pending_review', 'Att granska', pendingReviewCount],
              ['weld', 'Svets', weldReports.length],
              ['material', 'Material', materials.length],
              ['deviation', 'Avvikelser', deviations.length],
              ['hot_work', 'Heta Arbeten', hotWorkPermits.length],
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={activeTab === key}
              onClick={() => setActiveTab(key)}
              className={`min-h-11 rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors ${
                activeTab === key ? 'bg-ink text-white' : 'text-muted hover:bg-canvas hover:text-ink'
              }`}
            >
              {label} <span className="tabular-nums opacity-70">{count}</span>
            </button>
          ))}
        </div>

        {activeTab !== 'hot_work' && (
          <label className="flex min-h-11 items-center gap-2 rounded-lg border border-line bg-surface px-3 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/20 lg:w-64">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="shrink-0 text-muted" aria-hidden>
              <path d="M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zm9 16-4-4" />
            </svg>
            <span className="text-sm font-medium text-muted">Sök</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="t.ex. R-102, WPS-135, charge"
              className="min-w-0 flex-1 bg-transparent py-2 text-ink outline-none"
            />
          </label>
        )}
      </div>

      {(activeTab === 'hot_work' || activeTab === 'all') && (
        <section className="space-y-3" id="heta-arbeten">
          <SectionTitle title="Heta Arbeten" count={hotWorkPermits.length} />
          <HotWorkPermitPanel
            projectId={resolvedProjectId}
            user={user}
            permits={hotWorkPermits}
            signatures={signatures}
            usersRecord={usersRecord}
            urlsRecord={urlsRecord}
            issuerName={user.full_name}
            canApprove={canReview(user.role)}
          />
        </section>
      )}

      {activeTab !== 'material' && activeTab !== 'deviation' && activeTab !== 'hot_work' && (
        <section className="space-y-3" id="svets">
          <SectionTitle title="Svetsprotokoll" count={filteredWelds.length} />
          {filteredWelds.length
            ? filteredWelds.map((w) => {
                const isOpen = !!expandedIds[w.id] || w.status !== 'approved'
                return (
                  <Card key={w.id} className="space-y-3">
                    <RecordHeader
                      id={w.id}
                      title={w.drawing_position}
                      meta={`${w.wps_reference} · ${w.welding_method} · ${w.base_material || '–'} · ${formatDate(w.weld_date)}`}
                      status={w.status}
                      open={isOpen}
                      collapsible={w.status === 'approved'}
                      onToggle={() => toggleExpand(w.id)}
                      pdfHref={pdfHref('weld', w.id)}
                    />
                    {isOpen && (
                      <div id={`detaljer-${w.id}`} className="space-y-3 border-t border-line pt-3">
                        <Dl
                          items={[
                            [
                              'Svetsare',
                              `${name(w.welder_id)}${w.welder_certificate ? ` (${w.welder_certificate})` : ''}`,
                            ],
                            ['Tillsats', w.filler_material],
                            ...processRows(w, wps.find((x) => x.id === w.wps_id)).map(
                              ([k, v]): [string, React.ReactNode] =>
                                k === 'Inom WPS' && v.startsWith('Nej') ? [k, <span className="font-medium text-bad">{v}</span>] : [k, v],
                            ),
                            ['Visuell kontroll', w.visual_inspection_result],
                            [
                              'Kontrollerad',
                              w.checked_at ? `${formatDateTime(w.checked_at)} av ${name(w.checked_by)}` : '–',
                            ],
                            ['Anteckningar', w.notes],
                          ]}
                        />
                        <PhotoGrid paths={w.photo_urls} urls={urlsRecord} />
                        <SignatureList signatures={sigsFor(w.id)} users={usersRecord} urls={urlsRecord} />
                        {canReview(user.role) && w.status !== 'approved' && (
                          <ReviewPanel recordType="weld_report" recordId={w.id} companyId={user.company_id} />
                        )}
                      </div>
                    )}
                  </Card>
                )
              })
            : emptyList(weldReports.length, 'svetsprotokoll', [`${base}/weld-reports/new`, 'Registrera svets'])}
        </section>
      )}

      {activeTab !== 'weld' && activeTab !== 'deviation' && activeTab !== 'hot_work' && (
        <section className="space-y-3" id="material">
          <SectionTitle title="Materialkontroller" count={filteredMaterials.length} />
          {filteredMaterials.length
            ? filteredMaterials.map((m) => {
                const isOpen = !!expandedIds[m.id] || m.status !== 'approved'
                return (
                  <Card key={m.id} className="space-y-3">
                    <RecordHeader
                      id={m.id}
                      title={`${m.material_type} ${m.grade}${m.dimension ? ` · ${m.dimension}` : ''}`}
                      meta={`Charge ${m.charge_number} · ${m.supplier} · ${formatDate(m.delivery_date)}`}
                      status={m.status}
                      open={isOpen}
                      collapsible={m.status === 'approved'}
                      onToggle={() => toggleExpand(m.id)}
                      pdfHref={pdfHref('material', m.id)}
                    />
                    {isOpen && (
                      <div id={`detaljer-${m.id}`} className="space-y-3 border-t border-line pt-3">
                        <Dl
                          items={[
                            ['Charge', m.charge_number],
                            [
                              'Certifikat',
                              `${certificateTypeLabel[m.certificate_type] ?? m.certificate_type}${
                                m.certificate_number ? ` · ${m.certificate_number}` : ''
                              }`,
                            ],
                            ['Registrerad', `${formatDateTime(m.created_at)} av ${name(m.created_by)}`],
                            [
                              'Kontrollerad',
                              m.checked_at ? `${formatDateTime(m.checked_at)} av ${name(m.checked_by)}` : '–',
                            ],
                            ['Anteckningar', m.notes],
                          ]}
                        />
                        <PhotoGrid paths={m.photo_urls} urls={urlsRecord} />
                        <SignatureList signatures={sigsFor(m.id)} users={usersRecord} urls={urlsRecord} />
                        {canReview(user.role) && m.status !== 'approved' && (
                          <ReviewPanel recordType="material" recordId={m.id} companyId={user.company_id} />
                        )}
                      </div>
                    )}
                  </Card>
                )
              })
            : emptyList(materials.length, 'materialkontroller', [`${base}/materials/new`, 'Registrera material'])}
        </section>
      )}

      {activeTab !== 'weld' &&
        activeTab !== 'material' &&
        activeTab !== 'pending_review' &&
        activeTab !== 'hot_work' && (
          <section className="scroll-mt-20 space-y-3" id="avvikelser">
            <SectionTitle title="Avvikelser" count={filteredDeviations.length} />
            {filteredDeviations.length
              ? filteredDeviations.map((d) => {
                  const allowed = canUpdateRecord(user, d, 'deviation')
                    ? nextDeviationStatuses(d.status, user.role)
                    : []
                  const material = materials.find((m) => m.id === d.material_id)
                  const weld = weldReports.find((w) => w.id === d.weld_report_id)
                  return (
                    <Card key={d.id} className="space-y-3">
                      <RecordHeader
                        id={d.id}
                        title={deviationTypeLabel[d.type] ?? d.type}
                        meta={`${formatDateTime(d.created_at)} av ${name(d.created_by)}`}
                        status={d.status}
                        pdfHref={pdfHref('deviation', d.id)}
                      />
                      <p className="whitespace-pre-line text-sm">{d.description}</p>
                      <Dl
                        items={[
                          [
                            'Gäller',
                            material
                              ? `Material: ${material.material_type} ${material.grade}, charge ${material.charge_number}`
                              : weld
                                ? `Svets: ${weld.drawing_position}`
                                : 'Projektet',
                          ],
                          ['Disposition', dispositionLabel[d.disposition]],
                          ['Åtgärd', d.action],
                          ['Ansvarig', name(d.responsible_user_id)],
                          ['Åtgärdad', formatDateTime(d.resolved_at)],
                        ]}
                      />
                      <PhotoGrid paths={d.photo_urls} urls={urlsRecord} />
                      <SignatureList signatures={sigsFor(d.id)} users={usersRecord} urls={urlsRecord} />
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
              : emptyList(deviations.length, 'avvikelser', [`${base}/deviations/new`, 'Rapportera avvikelse'])}
          </section>
        )}
    </div>
  )
}

function SectionTitle({ title, count }: { title: string; count: number }) {
  return (
    <h2 className="text-lg font-semibold">
      {title} <span className="font-normal text-muted tabular-nums">({count})</span>
    </h2>
  )
}

function EmptyState({ text, children }: { text: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line bg-surface/60 p-6 text-center">
      <p className="text-muted">{text}</p>
      {children}
    </div>
  )
}

// Rubrikrad för en post. Godkända poster är hopfällda och öppnas med hela raden.
function RecordHeader({
  id,
  title,
  meta,
  status,
  pdfHref,
  open,
  collapsible,
  onToggle,
}: {
  id: string
  title: string
  meta: string
  status: string
  pdfHref?: string
  open?: boolean
  collapsible?: boolean
  onToggle?: () => void
}) {
  const text = (
    <>
      <span className="block font-semibold text-ink">{title}</span>
      <span className="mt-0.5 block text-sm text-muted tabular-nums">{meta}</span>
    </>
  )
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      {collapsible ? (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={`detaljer-${id}`}
          className="-m-1 min-h-11 min-w-[12rem] flex-1 rounded-lg p-1 text-left hover:bg-canvas"
        >
          {text}
        </button>
      ) : (
        <div className="min-w-[12rem] flex-1">{text}</div>
      )}
      <div className="flex shrink-0 items-center gap-2">
        <StatusBadge status={status} />
        {pdfHref && (
          <a
            href={pdfHref}
            className="inline-flex min-h-11 items-center rounded-lg border border-line px-3 text-sm font-medium text-ink hover:bg-canvas"
          >
            Ladda ner PDF
          </a>
        )}
        {collapsible && (
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-controls={`detaljer-${id}`}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg px-3 text-sm font-medium text-muted hover:bg-canvas hover:text-ink"
          >
            {open ? 'Dölj' : 'Visa'}
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden className={open ? 'rotate-180' : ''}>
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
        )}
      </div>
    </div>
  )
}
