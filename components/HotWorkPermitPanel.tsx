'use client'

import { useRef, useState } from 'react'
import {
  completeHotWorkFireWatch,
  createHotWorkPermit,
  revokeHotWorkPermit,
  startHotWorkFireWatch,
} from '@/app/actions/records'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { QuickChips, SelectField, TextField } from '@/components/forms/fields'
import { SignatureList } from '@/components/RecordParts'
import { SignaturePad, type SignatureHandle } from '@/components/SignaturePad'
import { Button, Card, Dl, Field, FormMessage } from '@/components/ui'
import {
  DEFAULT_POST_WATCH_MINUTES,
  DEFAULT_POST_WATCH_REGULATION,
  DEFAULT_SBF_CHECKLIST,
  evaluateFireWatchReadiness,
  HOT_WORK_SOURCE_LABELS,
  canUserCompleteFireWatch,
  isPermitReadyForApproval,
  MAX_POST_WATCH_MINUTES,
  MIN_POST_WATCH_MINUTES,
  verifyHotWorkCertificate,
  type SbfSafetyCheckItem,
} from '@/lib/hot-work'
import { formatDate, formatDateTime, roleLabel } from '@/lib/labels'
import { canExportPdf } from '@/lib/permissions'
import {
  HOT_WORK_MANUAL_CERT_SOURCES,
  type AppUser,
  type HotWorkCertSource,
  type HotWorkPermitRecord,
  type Signature,
} from '@/lib/types'

const WORKPLACE_PRESETS = [
  'Verkstad Hall A · Svetsbås',
  'Montageplats Trapphus · Plan 2',
  'Tak / Stålstomme Etapp 3 (Brandfarlig zon)',
]

const EXTINGUISHER_PRESETS = [
  '2 × 6 kg ABC-pulversläckare (Klass 43A 233BC) + brandfilt',
  '2 × 6 kg Pulversläckare + trycksatt vattenslang på plats',
]

const REGULATION_PRESETS = [
  DEFAULT_POST_WATCH_REGULATION,
  'Försäkringsvillkor Förhöjd risk (minst 120 min)',
  'Lokal verkstadsinstruktion för fasta svetsplatser',
]

export function HotWorkPermitPanel({
  projectId,
  user,
  permits = [],
  signatures = [],
  usersRecord = {},
  urlsRecord = {},
  canApprove,
  issuerName,
}: {
  projectId: string
  user?: AppUser
  permits?: HotWorkPermitRecord[]
  signatures?: Signature[]
  usersRecord?: Record<string, AppUser>
  urlsRecord?: Record<string, string>
  canApprove: boolean
  issuerName: string
}) {
  const [showForm, setShowForm] = useState(false)
  const [permitNumber, setPermitNumber] = useState(
    () => `HA-${new Date().getFullYear()}-${String(permits.length + 1).padStart(3, '0')}`,
  )
  const [location, setLocation] = useState(WORKPLACE_PRESETS[0])
  const [workMethod, setWorkMethod] = useState('135 MAG-svetsning & vinkelslipning')
  const [validFrom, setValidFrom] = useState(() => localDateTime(new Date()))
  const [validUntil, setValidUntil] = useState(() => localDateTime(new Date(Date.now() + 8 * 3600 * 1000)))
  const [operatorName, setOperatorName] = useState('')
  const [operatorCert, setOperatorCert] = useState('')
  const [operatorCertValidUntil, setOperatorCertValidUntil] = useState('')
  const [operatorCertSource, setOperatorCertSource] = useState<HotWorkCertSource>('manual_id06_portal')
  const [operatorCertConfirmed, setOperatorCertConfirmed] = useState(false)

  const [fireWatchUserId, setFireWatchUserId] = useState<string>('')
  const [fireWatchName, setFireWatchName] = useState('')
  const [fireWatchCert, setFireWatchCert] = useState('')
  const [fireWatchCertValidUntil, setFireWatchCertValidUntil] = useState('')
  const [fireWatchCertSource, setFireWatchCertSource] = useState<HotWorkCertSource>('manual_id06_portal')
  const [fireWatchCertConfirmed, setFireWatchCertConfirmed] = useState(false)

  const [extinguisher, setExtinguisher] = useState(EXTINGUISHER_PRESETS[0])
  const [postWatchRegulation, setPostWatchRegulation] = useState(DEFAULT_POST_WATCH_REGULATION)
  const [postWatchMins, setPostWatchMins] = useState(DEFAULT_POST_WATCH_MINUTES)
  const [checklist, setChecklist] = useState<SbfSafetyCheckItem[]>(() =>
    DEFAULT_SBF_CHECKLIST.map((item) => ({ ...item, checked: false })),
  )
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const [startingFireWatchId, setStartingFireWatchId] = useState<string | null>(null)
  const [signingFireWatchId, setSigningFireWatchId] = useState<string | null>(null)
  const [fireWatchNotes, setFireWatchNotes] = useState('')
  const [fireWatchError, setFireWatchError] = useState<string | null>(null)
  const [fireWatchBusy, setFireWatchBusy] = useState(false)

  const [revokingId, setRevokingId] = useState<string | null>(null)
  const [revokeReason, setRevokeReason] = useState('')
  const [revokeError, setRevokeError] = useState<string | null>(null)
  const [revokeBusy, setRevokeBusy] = useState(false)

  const formRef = useRef<HTMLFormElement>(null)
  const issuerSigRef = useRef<SignatureHandle>(null)
  const fireWatchSigRef = useRef<SignatureHandle>(null)

  const certCheck = verifyHotWorkCertificate(operatorCert, {
    holderName: operatorName,
    validUntil: operatorCertValidUntil,
    referenceDate: validFrom,
    verificationSource: operatorCertSource,
    confirmedByController: operatorCertConfirmed,
    verifiedByName: issuerName,
  })
  const watchCertCheck = verifyHotWorkCertificate(fireWatchCert, {
    holderName: fireWatchName,
    validUntil: fireWatchCertValidUntil || undefined,
    referenceDate: validFrom,
    verificationSource: fireWatchCertSource,
    confirmedByController: fireWatchCertConfirmed,
    verifiedByName: issuerName,
  })

  function toggleRule(id: string) {
    setChecklist((prev) => prev.map((r) => (r.id === id ? { ...r, checked: !r.checked } : r)))
  }

  async function handleCreatePermit(e: React.FormEvent) {
    e.preventDefault()
    setErrorMsg(null)
    const fail = (message: string) => {
      setErrorMsg(message)
      setSubmitting(false)
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }

    const readiness = isPermitReadyForApproval({
      checklist,
      post_watch_regulation: postWatchRegulation,
      post_watch_minutes: postWatchMins,
      operator_cert_id: operatorCert,
      operator_cert_source: operatorCertSource,
      operator_verification_mode: certCheck.verificationMode,
      operator_cert_verified: certCheck.verified,
      fire_watch_cert_id: fireWatchCert,
      fire_watch_cert_source: fireWatchCertSource,
      fire_watch_verification_mode: watchCertCheck.verificationMode,
      fire_watch_cert_verified: watchCertCheck.verified,
      serverBacked: Boolean(user?.company_id),
    })

    if (!readiness.ready) {
      fail(readiness.reason ?? 'Kontrollera de markerade uppgifterna.')
      return
    }
    if (!user?.company_id) {
      fail('Du är utloggad. Logga in igen för att spara tillståndet.')
      return
    }
    if (issuerSigRef.current?.isEmpty()) {
      fail('Signera i rutan längst ner innan du utfärdar tillståndet.')
      return
    }

    setSubmitting(true)
    try {
      const signature_path = await issuerSigRef.current?.upload(user.company_id)
      if (!signature_path) {
        fail('Signaturen kunde inte sparas. Kontrollera uppkopplingen och försök igen.')
        setSubmitting(false)
        return
      }

      const res = await createHotWorkPermit({
        project_id: projectId,
        permit_number: permitNumber,
        workplace_location: location,
        work_method: workMethod,
        valid_from: new Date(validFrom).toISOString(),
        valid_until: new Date(validUntil).toISOString(),
        operator_name: operatorName,
        operator_cert_id: operatorCert.trim().toUpperCase(),
        operator_cert_valid_until: operatorCertValidUntil,
        operator_cert_source: operatorCertSource,
        operator_cert_confirmed: operatorCertConfirmed,
        fire_watch_name: fireWatchName,
        fire_watch_cert_id: fireWatchCert.trim().toUpperCase(),
        fire_watch_user_id: fireWatchUserId || null,
        fire_watch_cert_valid_until: fireWatchCertValidUntil || null,
        fire_watch_cert_source: fireWatchCertSource,
        fire_watch_cert_confirmed: fireWatchCertConfirmed,
        extinguisher_spec: extinguisher,
        post_watch_regulation: postWatchRegulation,
        post_watch_minutes: postWatchMins,
        checklist,
        notes: null,
        signature_path,
      })

      if (!res.ok) {
        fail(res.message)
        setSubmitting(false)
        return
      }

      setShowForm(false)
      setSubmitting(false)
    } catch {
      fail('Tillståndet kunde inte sparas. Kontrollera uppkopplingen och försök igen.')
      setSubmitting(false)
    }
  }

  async function handleStartFireWatch(permitId: string) {
    setFireWatchError(null)
    setStartingFireWatchId(permitId)
    try {
      const res = await startHotWorkFireWatch({ permit_id: permitId })
      if (!res.ok) {
        setFireWatchError(res.message)
      }
    } catch {
      setFireWatchError('Efterbevakningen kunde inte startas. Kontrollera uppkopplingen och försök igen.')
    } finally {
      setStartingFireWatchId(null)
    }
  }

  async function handleCompleteFireWatch(permit: HotWorkPermitRecord) {
    const permitId = permit.id
    setFireWatchError(null)
    if (!user?.company_id) {
      setFireWatchError('Du är utloggad. Logga in igen för att signera.')
      return
    }
    const auth = canUserCompleteFireWatch({ userId: user.id, userRole: user.role, fireWatchUserId: permit.fire_watch_user_id })
    if (!auth.allowed) {
      setFireWatchError(auth.reason ?? 'Du kan inte signera den här efterbevakningen.')
      return
    }
    const readiness = evaluateFireWatchReadiness({ workEndedAt: permit.work_ended_at, postWatchMinutes: permit.post_watch_minutes })
    if (!readiness.canComplete) {
      setFireWatchError(readiness.reason ?? 'Efterbevakningen är inte klar ännu.')
      return
    }
    if (fireWatchSigRef.current?.isEmpty()) {
      setFireWatchError('Signera i rutan innan du avslutar efterbevakningen.')
      return
    }

    setFireWatchBusy(true)
    try {
      const signature_path = await fireWatchSigRef.current?.upload(user.company_id)
      if (!signature_path) {
        setFireWatchError('Signaturen kunde inte sparas. Kontrollera uppkopplingen och försök igen.')
        setFireWatchBusy(false)
        return
      }

      const res = await completeHotWorkFireWatch({
        permit_id: permitId,
        post_watch_notes: fireWatchNotes || null,
        signature_path,
      })

      if (!res.ok) {
        setFireWatchError(res.message)
        setFireWatchBusy(false)
        return
      }

      setSigningFireWatchId(null)
      setFireWatchNotes('')
      setFireWatchBusy(false)
    } catch {
      setFireWatchError('Efterbevakningen kunde inte sparas. Kontrollera uppkopplingen och försök igen.')
      setFireWatchBusy(false)
    }
  }

  async function handleRevokePermit(permitId: string) {
    setRevokeError(null)
    if (!revokeReason.trim()) {
      setRevokeError('Skriv varför tillståndet återkallas.')
      return
    }
    setRevokeBusy(true)
    try {
      const res = await revokeHotWorkPermit({ permit_id: permitId, reason: revokeReason })
      if (!res.ok) {
        setRevokeError(res.message)
        setRevokeBusy(false)
        return
      }
      setRevokingId(null)
      setRevokeReason('')
      setRevokeBusy(false)
    } catch {
      setRevokeError('Tillståndet kunde inte återkallas. Kontrollera uppkopplingen och försök igen.')
      setRevokeBusy(false)
    }
  }

  const name = (id: string | null) => (id ? (usersRecord[id]?.full_name ?? 'Okänd användare') : '–')
  const allowPdf = user ? canExportPdf(user.role) : false
  const sourceOptions: [string, string][] = HOT_WORK_MANUAL_CERT_SOURCES.map((src) => [src, HOT_WORK_SOURCE_LABELS[src]])
  const revoking = permits.find((p) => p.id === revokingId)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4">
        <div className="min-w-[14rem] flex-1">
          <h3 className="font-semibold">Tillstånd för heta arbeten</h3>
          <p className="text-sm text-muted">
            Utfärda tillståndet innan arbetet börjar. Det låses när du har signerat, och efterbevakningen kan signeras
            först när hela tiden har gått.
          </p>
        </div>
        {canApprove ? (
          <Button type="button" variant={showForm ? 'secondary' : 'primary'} onClick={() => setShowForm((v) => !v)}>
            {showForm ? 'Stäng formuläret' : 'Utfärda tillstånd'}
          </Button>
        ) : (
          <p className="text-sm text-muted">Arbetsledare och admin utfärdar tillstånd.</p>
        )}
      </div>

      {showForm && canApprove && (
        <Card>
          <form ref={formRef} onSubmit={handleCreatePermit} noValidate className="scroll-mt-20 space-y-6">
            <div>
              <h4 className="font-semibold">Nytt tillstånd</h4>
              <p className="text-sm text-muted">Tillståndsansvarig: {issuerName}</p>
            </div>

            <FormMessage message={errorMsg} />

            <div className="grid gap-5 sm:grid-cols-2">
              <TextField name="hw-number" label="Tillståndsnummer" required value={permitNumber} onChange={(e) => setPermitNumber(e.target.value)} />
              <TextField name="hw-method" label="Arbetsmetod" required value={workMethod} onChange={(e) => setWorkMethod(e.target.value)} />
            </div>

            <div>
              <TextField name="hw-location" label="Arbetsplats" required value={location} onChange={(e) => setLocation(e.target.value)} />
              <QuickChips values={WORKPLACE_PRESETS} currentValue={location} onSelect={setLocation} />
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <TextField name="hw-from" label="Giltigt från" type="datetime-local" required value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
              <TextField name="hw-until" label="Giltigt till" type="datetime-local" required value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
            </div>

            <fieldset className="space-y-4 rounded-xl border border-line p-4">
              <legend className="px-1 font-semibold">Hetarbetare</legend>
              <TextField name="hw-operator" label="Namn" required autoComplete="off" value={operatorName} onChange={(e) => setOperatorName(e.target.value)} />
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField name="hw-operator-cert" label="Certifikatnummer" required value={operatorCert} onChange={(e) => setOperatorCert(e.target.value)} />
                <TextField name="hw-operator-valid" label="Certifikatet gäller till" type="date" required value={operatorCertValidUntil} onChange={(e) => setOperatorCertValidUntil(e.target.value)} />
              </div>
              <SelectField name="hw-operator-source" label="Kontrollerat mot" required options={sourceOptions} value={operatorCertSource} onChange={(e) => setOperatorCertSource(e.target.value as HotWorkCertSource)} />
              <CheckRow checked={operatorCertConfirmed} onChange={setOperatorCertConfirmed}>
                Jag har kontrollerat hetarbetarens certifikat mot källan ovan.
              </CheckRow>
              <CertStatus ok={certCheck.verified} message={certCheck.message} />
            </fieldset>

            <fieldset className="space-y-4 rounded-xl border border-line p-4">
              <legend className="px-1 font-semibold">Brandvakt</legend>
              <SelectField
                name="hw-watch-user"
                label="Vem är brandvakt?"
                required
                options={[
                  ['', 'Extern brandvakt (en arbetsledare signerar efterbevakningen)'],
                  ...Object.values(usersRecord)
                    .filter((u) => !u.deactivated_at)
                    .map((u): [string, string] => [u.id, `${u.full_name} (${roleLabel[u.role]})`]),
                ]}
                value={fireWatchUserId}
                onChange={(e) => {
                  const id = e.target.value
                  setFireWatchUserId(id)
                  if (id && usersRecord[id]) setFireWatchName(usersRecord[id].full_name)
                }}
              />
              <TextField name="hw-watch-name" label="Namn" required autoComplete="off" value={fireWatchName} onChange={(e) => setFireWatchName(e.target.value)} />
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField name="hw-watch-cert" label="Certifikatnummer" required value={fireWatchCert} onChange={(e) => setFireWatchCert(e.target.value)} />
                <TextField name="hw-watch-valid" label="Certifikatet gäller till" type="date" value={fireWatchCertValidUntil} onChange={(e) => setFireWatchCertValidUntil(e.target.value)} />
              </div>
              <SelectField name="hw-watch-source" label="Kontrollerat mot" required options={sourceOptions} value={fireWatchCertSource} onChange={(e) => setFireWatchCertSource(e.target.value as HotWorkCertSource)} />
              <CheckRow checked={fireWatchCertConfirmed} onChange={setFireWatchCertConfirmed}>
                Jag har kontrollerat brandvaktens certifikat mot källan ovan.
              </CheckRow>
              <CertStatus ok={watchCertCheck.verified} message={watchCertCheck.message} />
            </fieldset>

            <div>
              <TextField name="hw-extinguisher" label="Släckutrustning på plats" required value={extinguisher} onChange={(e) => setExtinguisher(e.target.value)} />
              <QuickChips values={EXTINGUISHER_PRESETS} currentValue={extinguisher} onSelect={setExtinguisher} />
            </div>

            <fieldset className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <legend className="font-semibold">Säkerhetsregler på plats</legend>
                <Button type="button" variant="ghost" className="min-h-11 px-3 text-sm" onClick={() => setChecklist((prev) => prev.map((r) => ({ ...r, checked: true })))}>
                  Markera alla som kontrollerade
                </Button>
              </div>
              <p className="text-sm text-muted">Kryssa i varje regel när du har kontrollerat den.</p>
              {checklist.map((item) => (
                <CheckRow key={item.id} checked={item.checked} onChange={() => toggleRule(item.id)} boxed>
                  <span className="font-medium">{item.ruleNumber}:</span> {item.label}
                </CheckRow>
              ))}
            </fieldset>

            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <TextField name="hw-regulation" label="Regel för efterbevakning" required value={postWatchRegulation} onChange={(e) => setPostWatchRegulation(e.target.value)} />
                <QuickChips values={REGULATION_PRESETS} currentValue={postWatchRegulation} onSelect={setPostWatchRegulation} />
              </div>
              <TextField
                name="hw-minutes"
                label="Efterbevakning i minuter"
                type="number"
                inputMode="numeric"
                min={MIN_POST_WATCH_MINUTES}
                max={MAX_POST_WATCH_MINUTES}
                required
                hint={`Mellan ${MIN_POST_WATCH_MINUTES} och ${MAX_POST_WATCH_MINUTES} minuter. Tiden räknas från att arbetet avslutas.`}
                value={postWatchMins}
                onChange={(e) => setPostWatchMins(Number(e.target.value))}
              />
            </div>

            <Field name="hot-work-issuer-signature" label={`Signatur – ${issuerName}`} required>
              <SignaturePad ownSignature ref={issuerSigRef} name="hot-work-issuer-signature" />
            </Field>

            <Button type="submit" disabled={submitting} className="w-full">
              {submitting ? 'Sparar tillståndet…' : 'Signera och utfärda tillstånd'}
            </Button>
          </form>
        </Card>
      )}

      {permits.length === 0
        ? !showForm && (
            <p className="rounded-xl border border-dashed border-line bg-surface/60 p-6 text-center text-muted">
              Inga tillstånd för heta arbeten på projektet ännu.
            </p>
          )
        : permits.map((p) => {
            const permitSigs = signatures.filter((s) => s.record_id === p.id)
            const checkedCount = p.checklist.filter((c) => c.checked).length
            const watchReadiness = evaluateFireWatchReadiness({
              workEndedAt: p.work_ended_at,
              postWatchMinutes: p.post_watch_minutes,
            })
            const [statusText, statusTone] =
              p.status === 'completed'
                ? ['Efterbevakning klar', 'bg-ok/10 text-ok']
                : p.status === 'revoked'
                  ? ['Återkallat', 'bg-bad/10 text-bad']
                  : p.work_ended_at
                    ? [`Efterbevakning ${watchReadiness.elapsedMinutes} av ${p.post_watch_minutes} min`, 'bg-warn/10 text-warn']
                    : ['Arbete pågår', 'bg-warn/10 text-warn']
            return (
              <Card key={p.id} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                  <div className="min-w-[12rem] flex-1">
                    <p className="font-semibold">
                      {p.permit_number} · {p.workplace_location}
                    </p>
                    <p className="mt-0.5 text-sm text-muted tabular-nums">
                      {formatDateTime(p.valid_from)} – {formatDateTime(p.valid_until)} · {p.work_method}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusTone}`}>{statusText}</span>
                    {allowPdf && (
                      <a
                        href={`/projects/${projectId}/pdf/download?type=hot_work&recordId=${p.id}`}
                        className="inline-flex min-h-11 items-center rounded-lg border border-line px-3 text-sm font-medium text-ink hover:bg-canvas"
                      >
                        Ladda ner PDF
                      </a>
                    )}
                  </div>
                </div>

                <Dl
                  items={[
                    ['Tillståndsansvarig', name(p.issuer_id)],
                    [
                      'Hetarbetare',
                      `${p.operator_name} · certifikat ${p.operator_cert_id}, gäller till ${formatDate(p.operator_cert_valid_until)}`,
                    ],
                    [
                      'Kontroll hetarbetare',
                      `${HOT_WORK_SOURCE_LABELS[p.operator_cert_source] ?? p.operator_cert_source} · ${formatDateTime(
                        p.operator_cert_verified_at,
                      )} av ${name(p.operator_cert_verified_by)}`,
                    ],
                    [
                      'Brandvakt',
                      `${p.fire_watch_name} · certifikat ${p.fire_watch_cert_id}${p.fire_watch_user_id ? '' : ' · extern'}`,
                    ],
                    [
                      'Kontroll brandvakt',
                      `${HOT_WORK_SOURCE_LABELS[p.fire_watch_cert_source] ?? p.fire_watch_cert_source} · ${formatDateTime(
                        p.fire_watch_cert_verified_at,
                      )} av ${name(p.fire_watch_cert_verified_by)}`,
                    ],
                    ['Släckutrustning', p.extinguisher_spec],
                    ['Säkerhetsregler', `${checkedCount} av ${p.checklist.length} kontrollerade på plats`],
                    ['Regel', p.post_watch_regulation || DEFAULT_POST_WATCH_REGULATION],
                    [
                      'Efterbevakning',
                      p.post_watch_completed_at
                        ? `Klar ${formatDateTime(p.post_watch_completed_at)}, signerad av ${name(p.post_watch_completed_by)} (${p.post_watch_minutes} min från ${formatDateTime(p.work_ended_at)})`
                        : p.work_ended_at
                          ? `Startad ${formatDateTime(p.work_ended_at)} · ${watchReadiness.elapsedMinutes} av ${p.post_watch_minutes} min`
                          : `Inte startad · ${p.post_watch_minutes} min efter avslutat arbete`,
                    ],
                    ...(p.status === 'revoked'
                      ? ([
                          ['Återkallat', `${formatDateTime(p.revoked_at)} av ${name(p.revoked_by)}: ${p.revoked_reason ?? '–'}`],
                        ] as [string, string][])
                      : []),
                  ]}
                />

                <SignatureList signatures={permitSigs} users={usersRecord} urls={urlsRecord} />

                {p.status === 'active' && (
                  <div className="space-y-3 border-t border-line pt-3">
                    {fireWatchError && !revokingId && <FormMessage message={fireWatchError} />}

                    {signingFireWatchId === p.id ? (
                      <div className="space-y-4">
                        <h4 className="font-semibold">Signera efterbevakningen ({p.post_watch_minutes} min)</h4>
                        {!watchReadiness.canComplete && (
                          <p className="rounded-lg border border-warn/30 bg-warn/10 p-3 text-sm font-medium text-warn">
                            {watchReadiness.reason}
                          </p>
                        )}
                        <TextField
                          name={`fire-watch-notes-${p.id}`}
                          label="Notering"
                          placeholder="t.ex. Inga glödbränder, kontrollerat med IR-termometer"
                          value={fireWatchNotes}
                          onChange={(e) => setFireWatchNotes(e.target.value)}
                        />
                        <Field name={`fire-watch-sig-${p.id}`} label="Signatur" required>
                          <SignaturePad ref={fireWatchSigRef} name={`fire-watch-sig-${p.id}`} />
                        </Field>
                        <div className="flex flex-wrap gap-2">
                          <Button type="button" disabled={fireWatchBusy} onClick={() => handleCompleteFireWatch(p)}>
                            {fireWatchBusy ? 'Sparar…' : 'Signera och avsluta efterbevakningen'}
                          </Button>
                          <Button type="button" variant="ghost" onClick={() => setSigningFireWatchId(null)}>
                            Avbryt
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        {!p.work_ended_at ? (
                          <Button type="button" disabled={startingFireWatchId === p.id} onClick={() => handleStartFireWatch(p.id)}>
                            {startingFireWatchId === p.id ? 'Startar…' : 'Starta efterbevakningen'}
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            onClick={() => {
                              setSigningFireWatchId(p.id)
                              setFireWatchError(null)
                            }}
                          >
                            Signera efterbevakningen
                          </Button>
                        )}
                        {canApprove && (
                          <Button
                            type="button"
                            variant="danger"
                            onClick={() => {
                              setRevokingId(p.id)
                              setRevokeError(null)
                            }}
                          >
                            Återkalla tillstånd
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </Card>
            )
          })}

      <ConfirmDialog
        open={!!revoking && canApprove}
        title={`Återkalla tillstånd ${revoking?.permit_number ?? ''}?`}
        body="Tillståndet låses som återkallat och kan inte användas igen. Orsaken syns i rapporten."
        confirmLabel={revokeBusy ? 'Återkallar…' : 'Återkalla tillstånd'}
        busy={revokeBusy}
        onConfirm={() => revoking && handleRevokePermit(revoking.id)}
        onCancel={() => setRevokingId(null)}
      >
        <TextField
          name="revoke-reason"
          label="Orsak"
          required
          error={revokeError ?? undefined}
          value={revokeReason}
          onChange={(e) => setRevokeReason(e.target.value)}
        />
      </ConfirmDialog>
    </div>
  )
}

function CheckRow({
  checked,
  onChange,
  boxed,
  children,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  boxed?: boolean
  children: React.ReactNode
}) {
  return (
    <label
      className={`flex min-h-11 cursor-pointer items-start gap-3 text-sm ${
        boxed ? `rounded-lg border p-3 ${checked ? 'border-ok/40 bg-ok/5' : 'border-line bg-surface'}` : 'py-1'
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-5 shrink-0 accent-accent"
      />
      <span>{children}</span>
    </label>
  )
}

function CertStatus({ ok, message }: { ok: boolean; message: string }) {
  return (
    <p className={`text-sm font-medium ${ok ? 'text-ok' : 'text-muted'}`}>
      {ok ? 'Certifikatkontrollen är dokumenterad.' : message}
    </p>
  )
}

// Värde för datetime-local i användarens egen tidszon, inte UTC.
function localDateTime(d: Date) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
