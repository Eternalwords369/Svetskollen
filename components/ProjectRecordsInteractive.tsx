'use client'

import { useState, useMemo } from 'react'
import { Card, StatusBadge, Dl, Empty } from '@/components/ui'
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
import type {
  AppUser,
  Material,
  WeldReport,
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

  return (
    <div className="space-y-6">
      {/* EN 1090 / ISO 3834 Traceability Progress Bar */}
      <div className="rounded-xl border border-line bg-surface p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-muted">
              EN 1090 / ISO 3834 Spårbarhets- &amp; Signeringsstatus
            </p>
            <p className="text-base font-bold text-ink tabular-nums mt-0.5">
              {approvedControls} av {totalControls} kontroller signerade ({progressPct}%)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold tabular-nums">
            {openDevs > 0 ? (
              <span className="rounded-md bg-bad/10 px-2.5 py-1 text-bad">
                {openDevs} öppen avvikelse
              </span>
            ) : (
              <span className="rounded-md bg-ok/10 px-2.5 py-1 text-ok">
                ✓ Inga öppna avvikelser · Redo för slut-PDF
              </span>
            )}
            {allowPdf && (
              <a
                href={`/projects/${resolvedProjectId}/pdf/download`}
                className="inline-flex min-h-9 items-center rounded-lg bg-accent px-3 py-1.5 text-xs font-bold text-white hover:bg-accent-dark"
              >
                Ladda ner Komplett PDF (.pdf)
              </a>
            )}
          </div>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-canvas">
          <div
            className="h-full bg-ok transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Category & Review Queue Tabs + Live Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-1 overflow-x-auto rounded-lg border border-line bg-surface p-1">
          {(
            [
              ['all', `Alla (${totalControls + deviations.length + hotWorkPermits.length})`],
              ['pending_review', `Granskakö (${pendingReviewCount})`],
              ['weld', `Svets (${weldReports.length})`],
              ['material', `Material (${materials.length})`],
              ['deviation', `Avvikelser (${deviations.length})`],
              ['hot_work', `Heta Arbeten® (${hotWorkPermits.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`min-h-10 rounded-md px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
                activeTab === key
                  ? 'bg-ink text-white'
                  : 'text-muted hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {activeTab !== 'hot_work' && (
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Sök ritningspos, WPS, charge, stålsort..."
            className="min-h-11 rounded-lg border border-line bg-surface px-3.5 text-sm text-ink outline-none focus:border-accent sm:w-72"
          />
        )}
      </div>

      {/* Heta Arbeten® (SBF 2023) Section */}
      {(activeTab === 'hot_work' || activeTab === 'all') && (
        <section className="space-y-3" id="heta-arbeten">
          <h2 className="text-base font-bold uppercase tracking-wider text-muted">
            Heta Arbeten® &amp; Brandskyddstillstånd ({hotWorkPermits.length})
          </h2>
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

      {/* Weld Reports Section */}
      {activeTab !== 'material' && activeTab !== 'deviation' && activeTab !== 'hot_work' && (
        <section className="space-y-3" id="svets">
          <h2 className="text-base font-bold uppercase tracking-wider text-muted">
            Svetsprotokoll ({filteredWelds.length})
          </h2>
          {filteredWelds.length ? (
            filteredWelds.map((w) => {
              const isOpen = !!expandedIds[w.id] || w.status !== 'approved'
              return (
                <Card key={w.id} className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => toggleExpand(w.id)}
                      className="text-left flex-1 min-w-0"
                    >
                      <p className="font-bold text-ink">{w.drawing_position}</p>
                      <p className="text-xs font-mono text-muted tabular-nums mt-0.5">
                        {w.wps_reference} · {w.welding_method} · {w.base_material || '–'} · {formatDate(w.weld_date)}
                      </p>
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      {allowPdf && (
                        <a
                          href={`/projects/${resolvedProjectId}/pdf/download?type=weld&recordId=${w.id}`}
                          className="rounded-md border border-line bg-canvas px-2.5 py-1 text-xs font-bold text-ink hover:border-ink"
                        >
                          PDF
                        </a>
                      )}
                      <StatusBadge status={w.status} />
                      <button
                        type="button"
                        onClick={() => toggleExpand(w.id)}
                        className="text-xs font-bold text-muted hover:text-ink px-2 py-1"
                      >
                        {isOpen ? 'Dölj ▲' : 'Visa ▼'}
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="space-y-3 border-t border-line pt-3">
                      <Dl
                        items={[
                          [
                            'Svetsare',
                            `${name(w.welder_id)}${w.welder_certificate ? ` (${w.welder_certificate})` : ''}`,
                          ],
                          ['Tillsats', w.filler_material],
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
          ) : (
            <Empty>Inga matchande svetsprotokoll.</Empty>
          )}
        </section>
      )}

      {/* Materials Section */}
      {activeTab !== 'weld' && activeTab !== 'deviation' && activeTab !== 'hot_work' && (
        <section className="space-y-3" id="material">
          <h2 className="text-base font-bold uppercase tracking-wider text-muted">
            Materialkontroller ({filteredMaterials.length})
          </h2>
          {filteredMaterials.length ? (
            filteredMaterials.map((m) => {
              const isOpen = !!expandedIds[m.id] || m.status !== 'approved'
              return (
                <Card key={m.id} className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => toggleExpand(m.id)}
                      className="text-left flex-1 min-w-0"
                    >
                      <p className="font-bold text-ink">
                        {m.material_type} {m.grade} {m.dimension && `· ${m.dimension}`}
                      </p>
                      <p className="text-xs font-mono text-muted tabular-nums mt-0.5">
                        Charge: {m.charge_number} · {m.supplier} · {formatDate(m.delivery_date)}
                      </p>
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      {allowPdf && (
                        <a
                          href={`/projects/${resolvedProjectId}/pdf/download?type=material&recordId=${m.id}`}
                          className="rounded-md border border-line bg-canvas px-2.5 py-1 text-xs font-bold text-ink hover:border-ink"
                        >
                          PDF
                        </a>
                      )}
                      <StatusBadge status={m.status} />
                      <button
                        type="button"
                        onClick={() => toggleExpand(m.id)}
                        className="text-xs font-bold text-muted hover:text-ink px-2 py-1"
                      >
                        {isOpen ? 'Dölj ▲' : 'Visa ▼'}
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="space-y-3 border-t border-line pt-3">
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
          ) : (
            <Empty>Inga matchande materialkontroller.</Empty>
          )}
        </section>
      )}

      {/* Deviations Section */}
      {activeTab !== 'weld' &&
        activeTab !== 'material' &&
        activeTab !== 'pending_review' &&
        activeTab !== 'hot_work' && (
          <section className="space-y-3 scroll-mt-20" id="avvikelser">
            <h2 className="text-base font-bold uppercase tracking-wider text-muted">
              Avvikelser ({filteredDeviations.length})
            </h2>
            {filteredDeviations.length ? (
              filteredDeviations.map((d) => {
                const allowed = canUpdateRecord(user, d, 'deviation')
                  ? nextDeviationStatuses(d.status, user.role)
                  : []
                const material = materials.find((m) => m.id === d.material_id)
                const weld = weldReports.find((w) => w.id === d.weld_report_id)
                return (
                  <Card key={d.id} className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-bold text-ink">{deviationTypeLabel[d.type] ?? d.type}</p>
                        <p className="text-xs font-mono text-muted">
                          {formatDateTime(d.created_at)} av {name(d.created_by)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {allowPdf && (
                          <a
                            href={`/projects/${resolvedProjectId}/pdf/download?type=deviation&recordId=${d.id}`}
                            className="rounded-md border border-line bg-canvas px-2.5 py-1 text-xs font-bold text-ink hover:border-ink"
                          >
                            PDF
                          </a>
                        )}
                        <StatusBadge status={d.status} />
                      </div>
                    </div>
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
            ) : (
              <Empty>Inga matchande avvikelser.</Empty>
            )}
          </section>
        )}
    </div>
  )
}
