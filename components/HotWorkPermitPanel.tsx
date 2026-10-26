'use client'

import { useRef, useState } from 'react'
import {
  completeHotWorkFireWatch,
  createHotWorkPermit,
  revokeHotWorkPermit,
  startHotWorkFireWatch,
} from '@/app/actions/records'
import { QuickChips } from '@/components/forms/fields'
import { SignatureList } from '@/components/RecordParts'
import { SignaturePad, type SignatureHandle } from '@/components/SignaturePad'
import { Card, Dl, Empty } from '@/components/ui'
import {
  DEFAULT_POST_WATCH_MINUTES,
  DEFAULT_POST_WATCH_REGULATION,
  DEFAULT_SBF_CHECKLIST,
  evaluateFireWatchReadiness,
  HOT_WORK_SOURCE_LABELS,
  HOT_WORK_VERIFICATION_MODE_LABELS,
  canUserCompleteFireWatch,
  isPermitReadyForApproval,
  MAX_POST_WATCH_MINUTES,
  MIN_POST_WATCH_MINUTES,
  verifyHotWorkCertificate,
  type SbfSafetyCheckItem,
} from '@/lib/hot-work'
import { formatDate, formatDateTime } from '@/lib/labels'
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
  const [validFrom, setValidFrom] = useState(() => new Date().toISOString().slice(0, 16))
  const [validUntil, setValidUntil] = useState(() => {
    const end = new Date(Date.now() + 8 * 3600 * 1000)
    return end.toISOString().slice(0, 16)
  })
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
  const [notes, setNotes] = useState('')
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
      setErrorMsg(readiness.reason ?? 'Tillståndet uppfyller inte säkerhetskraven.')
      return
    }
    if (!user?.company_id) {
      setErrorMsg('Inloggad företagskontext krävs för att spara tillståndet.')
      return
    }
    if (issuerSigRef.current?.isEmpty()) {
      setErrorMsg('Dokumenterad signatur av tillståndsansvarig krävs i signaturrutan.')
      return
    }

    setSubmitting(true)
    try {
      const signature_path = await issuerSigRef.current?.upload(user.company_id)
      if (!signature_path) {
        setErrorMsg('Kunde inte ladda upp signaturen. Försök igen.')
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
        notes: notes || null,
        signature_path,
      })

      if (!res.ok) {
        setErrorMsg(res.message)
        setSubmitting(false)
        return
      }

      setShowForm(false)
      setSubmitting(false)
    } catch {
      setErrorMsg('Kunde inte spara tillståndet till databasen.')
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
      setFireWatchError('Kunde inte starta efterbevakning.')
    } finally {
      setStartingFireWatchId(null)
    }
  }

  async function handleCompleteFireWatch(permitId: string) {
    setFireWatchError(null)
    if (!user?.company_id) {
      setFireWatchError('Inloggad företagskontext krävs.')
      return
    }
    if (fireWatchSigRef.current?.isEmpty()) {
      setFireWatchError('Dokumenterad signatur av brandvakt/kontrollant krävs för att avsluta efterbevakning.')
      return
    }

    setFireWatchBusy(true)
    try {
      const signature_path = await fireWatchSigRef.current?.upload(user.company_id)
      if (!signature_path) {
        setFireWatchError('Kunde inte ladda upp signaturen.')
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
      setFireWatchError('Kunde inte spara efterbevakningen.')
      setFireWatchBusy(false)
    }
  }

  async function handleRevokePermit(permitId: string) {
    setRevokeError(null)
    if (!revokeReason.trim()) {
      setRevokeError('Ange orsak till återkallelse av tillståndet.')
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
      setRevokeError('Kunde inte återkalla tillståndet.')
      setRevokeBusy(false)
    }
  }

  const name = (id: string | null) => (id ? (usersRecord[id]?.full_name ?? 'Okänd användare') : '–')
  const allowPdf = user ? canExportPdf(user.role) : false

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4">
        <div>
          <span className="font-mono text-xs font-bold uppercase tracking-wider text-accent">
            Brandskyddsregler · Heta Arbeten & Efterbevakning
          </span>
          <h3 className="text-base font-bold text-ink">
            Tillståndslista, Dokumenterad Certifikatkontroll & Atomisk Signering
          </h3>
          <p className="text-xs text-muted">
            Tillstånd och signatur sparas atomiskt i databasen. Kritiska uppgifter låses efter utfärdande och efterbevakningen valideras mot serverns tid.
          </p>
        </div>
        {canApprove ? (
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="min-h-11 rounded-lg bg-accent px-4 py-2.5 text-xs font-bold text-white hover:bg-accent-hover"
          >
            {showForm ? 'Stäng formulär' : '+ Utfärda Heta Arbeten-tillstånd'}
          </button>
        ) : (
          <span className="rounded-md bg-line/60 px-3 py-1.5 font-mono text-xs text-muted">
            Endast tillståndsansvarig (arbetsledare/admin) kan utfärda tillstånd
          </span>
        )}
      </div>

      {showForm && canApprove && (
        <Card className="border-2 border-accent/40">
          <form onSubmit={handleCreatePermit} className="space-y-4">
            <div className="border-b border-line pb-3">
              <h4 className="text-sm font-bold text-ink">
                Nytt digitalt tillstånd för Heta Arbeten (Tillståndsansvarig: {issuerName})
              </h4>
              <p className="text-xs text-muted">
                Manuell certifikatkontroll registreras som manuell kontroll (aldrig som extern API-verifiering).
              </p>
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-bad/40 bg-bad/10 p-3 text-xs font-semibold text-bad">
                {errorMsg}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="block text-xs font-bold text-ink">Tillståndsnummer *</label>
                <input
                  type="text"
                  value={permitNumber}
                  onChange={(e) => setPermitNumber(e.target.value)}
                  className="min-h-11 w-full rounded-lg border border-line bg-surface px-3 font-mono text-sm"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-bold text-ink">Arbetsmetod *</label>
                <input
                  type="text"
                  value={workMethod}
                  onChange={(e) => setWorkMethod(e.target.value)}
                  className="min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm"
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-ink">Arbetsplats / Brandskyddszon *</label>
              <QuickChips values={WORKPLACE_PRESETS} currentValue={location} onSelect={setLocation} />
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm"
                required
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="block text-xs font-bold text-ink">Giltig från *</label>
                <input
                  type="datetime-local"
                  value={validFrom}
                  onChange={(e) => setValidFrom(e.target.value)}
                  className="min-h-11 w-full rounded-lg border border-line bg-surface px-3 font-mono text-sm"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-bold text-ink">Giltig till *</label>
                <input
                  type="datetime-local"
                  value={validUntil}
                  onChange={(e) => setValidUntil(e.target.value)}
                  className="min-h-11 w-full rounded-lg border border-line bg-surface px-3 font-mono text-sm"
                  required
                />
              </div>
            </div>

            <div className="grid gap-4 rounded-xl border border-line bg-canvas/50 p-3 sm:grid-cols-2">
              <div className="space-y-2">
                <label className="block text-xs font-bold text-ink">
                  1A. Hetarbetare & Manuell Certifikatkontroll *
                </label>
                <input
                  type="text"
                  value={operatorName}
                  onChange={(e) => setOperatorName(e.target.value)}
                  placeholder="Namn på hetarbetare"
                  className="min-h-10 w-full rounded-lg border border-line bg-surface px-3 text-xs"
                  required
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={operatorCert}
                    onChange={(e) => setOperatorCert(e.target.value)}
                    placeholder="Certifikat-ID"
                    className="min-h-10 w-full rounded-lg border border-line bg-surface px-3 font-mono text-xs"
                    required
                  />
                  <input
                    type="date"
                    value={operatorCertValidUntil}
                    onChange={(e) => setOperatorCertValidUntil(e.target.value)}
                    title="Certifikatets giltighetsdatum"
                    className="min-h-10 w-full rounded-lg border border-line bg-surface px-2 font-mono text-xs"
                    required
                  />
                </div>
                <select
                  value={operatorCertSource}
                  onChange={(e) => setOperatorCertSource(e.target.value as HotWorkCertSource)}
                  className="min-h-10 w-full rounded-lg border border-line bg-surface px-2 text-xs"
                >
                  {HOT_WORK_MANUAL_CERT_SOURCES.map((src) => (
                    <option key={src} value={src}>
                      {HOT_WORK_SOURCE_LABELS[src]}
                    </option>
                  ))}
                </select>
                <label className="flex items-start gap-2 text-xs text-ink">
                  <input
                    type="checkbox"
                    checked={operatorCertConfirmed}
                    onChange={(e) => setOperatorCertConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-accent"
                  />
                  <span>
                    Jag ({issuerName}) intygar att jag manuellt har kontrollerat hetarbetarens certifikat mot vald källa.
                  </span>
                </label>
                <p className={`text-xs font-semibold ${certCheck.verified ? 'text-ok' : 'text-warn'}`}>
                  {HOT_WORK_VERIFICATION_MODE_LABELS[certCheck.verificationMode]} — {certCheck.message}
                </p>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-bold text-ink">
                  1B. Brandvakt & Manuell Certifikatkontroll *
                </label>
                <div className="space-y-1">
                  <label className="text-[11px] text-ink-muted">Koppling till systemanvändare (kollega) eller extern part</label>
                  <select
                    value={fireWatchUserId}
                    onChange={(e) => {
                      const id = e.target.value
                      setFireWatchUserId(id)
                      if (id && usersRecord[id]) {
                        setFireWatchName(usersRecord[id].full_name)
                      }
                    }}
                    className="min-h-10 w-full rounded-lg border border-line bg-surface px-3 text-xs"
                  >
                    <option value="">-- Extern brandvakt / underentreprenör (kräver arbetsledarattest vid avslut) --</option>
                    {Object.values(usersRecord).map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.full_name} ({u.role === 'admin' ? 'Admin' : u.role === 'supervisor' ? 'Arbetsledare' : 'Svetsare'})
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  type="text"
                  value={fireWatchName}
                  onChange={(e) => setFireWatchName(e.target.value)}
                  placeholder="Namn på utsedd brandvakt"
                  className="min-h-10 w-full rounded-lg border border-line bg-surface px-3 text-xs"
                  required
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={fireWatchCert}
                    onChange={(e) => setFireWatchCert(e.target.value)}
                    placeholder="Certifikat-ID för brandvakt"
                    className="min-h-10 w-full rounded-lg border border-line bg-surface px-3 font-mono text-xs"
                    required
                  />
                  <input
                    type="date"
                    value={fireWatchCertValidUntil}
                    onChange={(e) => setFireWatchCertValidUntil(e.target.value)}
                    title="Brandvaktens giltighetsdatum (valfritt)"
                    className="min-h-10 w-full rounded-lg border border-line bg-surface px-2 font-mono text-xs"
                  />
                </div>
                <select
                  value={fireWatchCertSource}
                  onChange={(e) => setFireWatchCertSource(e.target.value as HotWorkCertSource)}
                  className="min-h-10 w-full rounded-lg border border-line bg-surface px-2 text-xs"
                >
                  {HOT_WORK_MANUAL_CERT_SOURCES.map((src) => (
                    <option key={src} value={src}>
                      {HOT_WORK_SOURCE_LABELS[src]}
                    </option>
                  ))}
                </select>
                <label className="flex items-start gap-2 text-xs text-ink">
                  <input
                    type="checkbox"
                    checked={fireWatchCertConfirmed}
                    onChange={(e) => setFireWatchCertConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-accent"
                  />
                  <span>
                    Jag ({issuerName}) intygar att jag manuellt har kontrollerat brandvaktens certifikat mot vald källa.
                  </span>
                </label>
                <p className={`text-xs font-semibold ${watchCertCheck.verified ? 'text-ok' : 'text-warn'}`}>
                  {HOT_WORK_VERIFICATION_MODE_LABELS[watchCertCheck.verificationMode]} — {watchCertCheck.message}
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-ink">2. Brandsläckningsutrustning på arbetsplatsen *</label>
              <QuickChips values={EXTINGUISHER_PRESETS} currentValue={extinguisher} onSelect={setExtinguisher} />
              <input
                type="text"
                value={extinguisher}
                onChange={(e) => setExtinguisher(e.target.value)}
                className="min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm"
                required
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-ink">
                  3. Obligatoriska säkerhetsregler på plats (samtliga måste kontrolleras) *
                </label>
                <button
                  type="button"
                  onClick={() => setChecklist((prev) => prev.map((r) => ({ ...r, checked: true })))}
                  className="font-mono text-xs font-semibold text-accent underline"
                >
                  Markera alla kontrollerade
                </button>
              </div>
              <div className="space-y-1.5">
                {checklist.map((item) => (
                  <label
                    key={item.id}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 text-xs transition ${
                      item.checked ? 'border-ok/40 bg-ok/10 text-ink' : 'border-line bg-surface text-muted'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={item.checked}
                      onChange={() => toggleRule(item.id)}
                      className="mt-0.5 h-4 w-4 accent-ok"
                    />
                    <span>
                      <strong className="font-mono text-ink">{item.ruleNumber}:</strong> {item.label}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div className="grid gap-3 rounded-xl border border-line bg-canvas/50 p-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-ink">
                  4A. Tillämplig regel/försäkringsvillkor för efterbevakning *
                </label>
                <QuickChips values={REGULATION_PRESETS} currentValue={postWatchRegulation} onSelect={setPostWatchRegulation} />
                <input
                  type="text"
                  value={postWatchRegulation}
                  onChange={(e) => setPostWatchRegulation(e.target.value)}
                  className="min-h-10 w-full rounded-lg border border-line bg-surface px-3 text-xs"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-ink">
                  4B. Föreskriven efterbevakningstid ({MIN_POST_WATCH_MINUTES}–{MAX_POST_WATCH_MINUTES} min) *
                </label>
                <input
                  type="number"
                  min={MIN_POST_WATCH_MINUTES}
                  max={MAX_POST_WATCH_MINUTES}
                  value={postWatchMins}
                  onChange={(e) => setPostWatchMins(Number(e.target.value))}
                  className="min-h-10 w-32 rounded-lg border border-line bg-surface px-3 font-mono text-sm"
                  required
                />
                <p className="text-xs text-muted">
                  Efterbevakningen kan inte slutföras i databasen förrän hela denna tid har passerat från registrerad sluttid (work_ended_at).
                </p>
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-line bg-canvas/50 p-3">
              <label className="block text-xs font-bold text-ink">
                5. Dokumenterad signatur av tillståndsansvarig ({issuerName}) *
              </label>
              <p className="text-xs text-muted">
                Tillståndet och signaturen sparas atomiskt i samma databastransaktion.
              </p>
              <SignaturePad ref={issuerSigRef} name="hot-work-issuer-signature" />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                type="submit"
                disabled={submitting}
                className="min-h-11 rounded-lg bg-ok px-5 py-2.5 text-xs font-bold text-white hover:opacity-95 disabled:opacity-50"
              >
                {submitting ? 'Sparar tillstånd atomiskt...' : 'Signera & Utfärda Heta Arbeten-tillstånd'}
              </button>
            </div>
          </form>
        </Card>
      )}

      {permits.length === 0 ? (
        <Empty>Inga Heta Arbeten-tillstånd registrerade på projektet ännu.</Empty>
      ) : (
        permits.map((p) => {
          const permitSigs = signatures.filter((s) => s.record_id === p.id)
          const checkedCount = p.checklist.filter((c) => c.checked).length
          const watchReadiness = evaluateFireWatchReadiness({
            workEndedAt: p.work_ended_at,
            postWatchMinutes: p.post_watch_minutes,
          })
          return (
            <Card key={p.id} className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-bold text-ink">
                    {p.permit_number} · {p.workplace_location}
                  </p>
                  <p className="font-mono text-xs text-muted">
                    Giltighet: {formatDateTime(p.valid_from)} – {formatDateTime(p.valid_until)} · Metod: {p.work_method}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {allowPdf && (
                    <a
                      href={`/projects/${projectId}/pdf/download?type=hot_work&recordId=${p.id}`}
                      className="rounded-md border border-line bg-canvas px-2.5 py-1 text-xs font-bold text-ink hover:border-ink"
                    >
                      PDF
                    </a>
                  )}
                  <span
                    className={`rounded-md px-2.5 py-1 font-mono text-xs font-bold ${
                      p.status === 'completed'
                        ? 'bg-ok/15 text-ok'
                        : p.status === 'revoked'
                          ? 'bg-bad/15 text-bad'
                          : 'bg-warn/15 text-warn'
                    }`}
                  >
                    {p.status === 'completed'
                      ? '✓ Efterbevakning klar & dokumenterat signerad'
                      : p.status === 'revoked'
                        ? 'Återkallat (Låst)'
                        : p.work_ended_at
                          ? `Efterbevakning pågår (${watchReadiness.elapsedMinutes}/${p.post_watch_minutes} min)`
                          : `Aktivt tillstånd · Efterbevakning ${p.post_watch_minutes} min krävs`}
                  </span>
                </div>
              </div>

              <Dl
                items={[
                  ['Tillståndsansvarig', name(p.issuer_id)],
                  [
                    'Hetarbetare',
                    `${p.operator_name} (${p.operator_cert_id} · giltig t.o.m. ${formatDate(
                      p.operator_cert_valid_until,
                    )})`,
                  ],
                  [
                    'Certifikatkontroll hetarbetare',
                    `${HOT_WORK_VERIFICATION_MODE_LABELS[p.operator_verification_mode ?? 'manual_check']} · ${
                      HOT_WORK_SOURCE_LABELS[p.operator_cert_source] ?? p.operator_cert_source
                    } (${formatDateTime(p.operator_cert_verified_at)} av ${name(p.operator_cert_verified_by)})`,
                  ],
                  ['Brandvakt', `${p.fire_watch_name} (${p.fire_watch_cert_id})${p.fire_watch_user_id ? ' · Intern personal' : ' · Extern brandvakt (kräver arbetsledarattest)'}`],
                  [
                    'Certifikatkontroll brandvakt',
                    `${HOT_WORK_VERIFICATION_MODE_LABELS[p.fire_watch_verification_mode ?? 'manual_check']} · ${
                      HOT_WORK_SOURCE_LABELS[p.fire_watch_cert_source] ?? p.fire_watch_cert_source
                    } (${formatDateTime(p.fire_watch_cert_verified_at)} av ${name(p.fire_watch_cert_verified_by)})`,
                  ],
                  ['Släckutrustning', p.extinguisher_spec],
                  ['Säkerhetsregler', `${checkedCount} av ${p.checklist.length} kontrollerade på plats`],
                  ['Tillämplig regel', p.post_watch_regulation || DEFAULT_POST_WATCH_REGULATION],
                  [
                    'Efterbevakning',
                    p.post_watch_completed_at
                      ? `Slutförd ${formatDateTime(p.post_watch_completed_at)} av ${name(
                          p.post_watch_completed_by,
                        )} (${p.post_watch_minutes} min, startad ${formatDateTime(p.work_ended_at)})`
                      : p.work_ended_at
                        ? `Startad ${formatDateTime(p.work_ended_at)} (${watchReadiness.elapsedMinutes} av ${p.post_watch_minutes} min förflutna)`
                        : `Ej startad ännu (kräver minst ${p.post_watch_minutes} min efter avslutat arbete)`,
                  ],
                  ...(p.status === 'revoked'
                    ? ([
                        [
                          'Återkallat',
                          `${formatDateTime(p.revoked_at)} av ${name(p.revoked_by)}: ${p.revoked_reason ?? '–'}`,
                        ],
                      ] as [string, string][])
                    : []),
                ]}
              />

              <SignatureList signatures={permitSigs} users={usersRecord} urls={urlsRecord} />

              {p.status === 'active' && (
                <div className="space-y-3 border-t border-line pt-3">
                  {fireWatchError && (
                    <p className="rounded border border-bad/40 bg-bad/10 p-2 text-xs font-bold text-bad">
                      {fireWatchError}
                    </p>
                  )}

                  {!p.work_ended_at ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={startingFireWatchId === p.id}
                        onClick={() => handleStartFireWatch(p.id)}
                        className="min-h-10 rounded-lg bg-accent px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                      >
                        {startingFireWatchId === p.id
                          ? 'Registrerar servertid...'
                          : `Starta efterbevakning (${p.post_watch_minutes} min från servertid)`}
                      </button>
                      {canApprove && (
                        <button
                          type="button"
                          onClick={() => {
                            setRevokingId(p.id)
                            setRevokeError(null)
                          }}
                          className="min-h-10 rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-xs font-bold text-bad"
                        >
                          Återkalla tillstånd
                        </button>
                      )}
                    </div>
                  ) : signingFireWatchId === p.id ? (
                    <div className="space-y-3 rounded-lg border border-line bg-canvas/50 p-3">
                      <p className="text-xs font-bold uppercase tracking-wider text-ink">
                        Dokumentera slutförd efterbevakning ({p.post_watch_minutes} min)
                      </p>
                      {(() => {
                        const watchAuth = canUserCompleteFireWatch({
                          userId: user?.id,
                          userRole: user?.role,
                          fireWatchUserId: p.fire_watch_user_id,
                        })
                        return !watchAuth.allowed ? (
                          <p className="rounded border border-bad/40 bg-bad/10 p-2 text-xs font-semibold text-bad">
                            🔒 {watchAuth.reason}
                          </p>
                        ) : null
                      })()}
                      {!watchReadiness.canComplete && (
                        <p className="rounded border border-warn/40 bg-warn/10 p-2 text-xs font-semibold text-warn">
                          {watchReadiness.reason}
                        </p>
                      )}
                      <div className="space-y-1">
                        <label className="block text-xs font-bold text-ink">Notering från efterbevakning (valfritt)</label>
                        <input
                          type="text"
                          value={fireWatchNotes}
                          onChange={(e) => setFireWatchNotes(e.target.value)}
                          placeholder="T.ex. Inga glödbränder eller förhöjda temperaturer uppmätta med IR-termometer"
                          className="min-h-10 w-full rounded-lg border border-line bg-surface px-3 text-xs"
                        />
                      </div>
                      <SignaturePad ref={fireWatchSigRef} name={`fire-watch-sig-${p.id}`} />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={
                            fireWatchBusy ||
                            !watchReadiness.canComplete ||
                            !canUserCompleteFireWatch({
                              userId: user?.id,
                              userRole: user?.role,
                              fireWatchUserId: p.fire_watch_user_id,
                            }).allowed
                          }
                          onClick={() => handleCompleteFireWatch(p.id)}
                          className="min-h-10 rounded-lg bg-ok px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                        >
                          {fireWatchBusy ? 'Sparar atomiskt...' : '✓ Signera & avsluta efterbevakning'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSigningFireWatchId(null)}
                          className="min-h-10 rounded-lg border border-line bg-surface px-4 py-2 text-xs font-bold text-muted"
                        >
                          Avbryt
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSigningFireWatchId(p.id)
                          setFireWatchError(null)
                        }}
                        className="min-h-10 rounded-lg bg-ok px-4 py-2 text-xs font-bold text-white"
                      >
                        ✓ Signera {p.post_watch_minutes} min efterbevakning slutförd
                      </button>
                      {canApprove && (
                        <button
                          type="button"
                          onClick={() => {
                            setRevokingId(p.id)
                            setRevokeError(null)
                          }}
                          className="min-h-10 rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-xs font-bold text-bad"
                        >
                          Återkalla tillstånd
                        </button>
                      )}
                    </div>
                  )}

                  {revokingId === p.id && canApprove && (
                    <div className="space-y-2 rounded-lg border border-bad/40 bg-bad/5 p-3">
                      <p className="text-xs font-bold text-bad">Återkalla aktivt Heta Arbeten-tillstånd</p>
                      {revokeError && <p className="text-xs font-semibold text-bad">{revokeError}</p>}
                      <input
                        type="text"
                        value={revokeReason}
                        onChange={(e) => setRevokeReason(e.target.value)}
                        placeholder="Ange orsak till återkallelse (obligatoriskt)"
                        className="min-h-10 w-full rounded-lg border border-line bg-surface px-3 text-xs"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={revokeBusy}
                          onClick={() => handleRevokePermit(p.id)}
                          className="min-h-9 rounded-lg bg-bad px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                        >
                          {revokeBusy ? 'Återkallar...' : 'Bekräfta återkallelse'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setRevokingId(null)}
                          className="min-h-9 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-bold text-muted"
                        >
                          Avbryt
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </Card>
          )
        })
      )}
    </div>
  )
}
