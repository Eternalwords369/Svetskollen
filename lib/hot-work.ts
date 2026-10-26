// Säkerhetsregler och verifieringsmodell för Heta Arbeten.
// VIKTIGT:
// 1. Formatkontroll av ett certifikat-ID är ALDRIG en verifiering.
// 2. Vi skiljer strikt mellan tre verifieringslägen:
//    - unverified: Ej verifierat certifikat (blockerar utfärdande)
//    - manual_check: Manuell kontroll dokumenterad av tillståndsansvarig (får aldrig beskrivas som extern verifiering)
//    - external_verified: Extern verifiering via en verklig, auktoriserad serverintegration (ingen klientinput får sätta detta)
// 3. Efterbevakningstiden är konfigurerbar enligt tillämplig regel/försäkringsvillkor (standard 60 min enl. SBF 2023:1,
//    minst 15 min och högst 1440 min) och kontrolleras mot serverns/databasens auktoritativa tid (work_ended_at).

import type {
  HotWorkCertSource,
  HotWorkPermitRecord,
  HotWorkSafetyItem,
  HotWorkStatus,
  HotWorkVerificationMode,
} from './types'

export type HotWorkPermitStatus = HotWorkStatus
export type SbfSafetyCheckItem = HotWorkSafetyItem
export type HotWorkPermit = HotWorkPermitRecord

export const DEFAULT_POST_WATCH_REGULATION = 'SBF 2023:1 (minst 60 min)'
export const MIN_POST_WATCH_MINUTES = 15
export const DEFAULT_POST_WATCH_MINUTES = 60
export const MAX_POST_WATCH_MINUTES = 1440

export const HOT_WORK_SOURCE_LABELS: Record<HotWorkCertSource, string> = {
  manual_id06_portal: 'Manuell kontroll mot ID06 Kompetensdatabas',
  manual_sbf_portal: 'Manuell kontroll mot Brandskyddsföreningen (hetaarbeten.se)',
  manual_physical_card: 'Manuell kontroll av fysiskt certifikat / ID06-kort på plats',
  external_api: 'Extern verifiering via auktoriserad API-integration',
}

export const HOT_WORK_VERIFICATION_MODE_LABELS: Record<HotWorkVerificationMode, string> = {
  unverified: 'Ej verifierat certifikat',
  manual_check: 'Manuell kontroll (dokumenterad av tillståndsansvarig)',
  external_verified: 'Externt verifierat via auktoriserad API-integration',
}

export const DEFAULT_SBF_CHECKLIST: SbfSafetyCheckItem[] = [
  {
    id: 'sbf-1',
    ruleNumber: 'Regel 1',
    label: 'Behörighet: Hetarbetare och brandvakt har giltiga Heta Arbeten-certifikat kontrollerade',
    checked: false,
  },
  {
    id: 'sbf-3',
    ruleNumber: 'Regel 3',
    label: 'Arbetsplatsen är städad, brännbart material inom 10 m är bortflyttat eller skyddstäckts',
    checked: false,
  },
  {
    id: 'sbf-4',
    ruleNumber: 'Regel 4–5',
    label: 'Dolda utrymmen, springor, genomföringar och värmeledande konstruktioner är tätade och kontrollerade',
    checked: false,
  },
  {
    id: 'sbf-6',
    ruleNumber: 'Regel 6',
    label: 'Godkänd och fungerande släckutrustning (minst 2 × 6 kg ABC-pulver/skum eller trycksatt slang) finns på plats',
    checked: false,
  },
  {
    id: 'sbf-7',
    ruleNumber: 'Regel 7–8',
    label: 'Svetsutrustning, återströmsledare och gasutrustning är täthets- och funktionskontrollerade',
    checked: false,
  },
  {
    id: 'sbf-9',
    ruleNumber: 'Regel 10–11',
    label: 'Brandlarm/detektorer hanteras enligt anläggningsrutin och larmväg (112) är säkerställd',
    checked: false,
  },
]

export type CertificateVerificationOptions = {
  holderName?: string
  validUntil?: string
  referenceDate?: string | Date
  verificationSource?: HotWorkCertSource
  confirmedByController?: boolean
  verifiedByName?: string
  verifiedAt?: string
  /**
   * Får ENDAST sättas av en auktoriserad serveradapter efter verifierat API-svar.
   * Klientinput får aldrig sätta denna flagga.
   */
  serverAuthorizedExternal?: boolean
}

export type CertificateCheck = {
  valid: boolean
  verified: boolean
  verificationMode: HotWorkVerificationMode
  certificateId: string
  holder: string
  validUntil: string
  issuer: string
  source?: HotWorkCertSource
  verifiedBy?: string
  verifiedAt?: string
  message: string
}

/**
 * Skiljer strikt mellan:
 * 1. manual_check (manuell kontroll dokumenterad av tillståndsansvarig)
 * 2. external_verified (verklig och auktoriserad serverintegration)
 * 3. unverified (ej verifierat certifikat)
 */
export function verifyHotWorkCertificate(
  certId: string,
  options?: CertificateVerificationOptions,
): CertificateCheck {
  const clean = certId.trim().toUpperCase()
  if (!clean) {
    return {
      valid: false,
      verified: false,
      verificationMode: 'unverified',
      certificateId: '',
      holder: 'Ej verifierad',
      validUntil: 'Okänt',
      issuer: 'Ingen verifieringskälla angiven',
      message: 'Ange certifikat-ID och dokumentera kontroll mot behörig källa.',
    }
  }

  // Ingen klientinput får markera ett certifikat som externt verifierat.
  if (options?.verificationSource === 'external_api' && options.serverAuthorizedExternal !== true) {
    return {
      valid: false,
      verified: false,
      verificationMode: 'unverified',
      certificateId: clean,
      holder: options?.holderName?.trim() || 'Ej verifierad',
      validUntil: options?.validUntil?.trim() || 'Okänt',
      issuer: 'Ej auktoriserad extern källa',
      source: 'external_api',
      message:
        'Extern certifikatverifiering kräver en konfigurerad och auktoriserad serverintegration. Använd dokumenterad manuell kontroll.',
    }
  }

  if (!options?.verificationSource || options.confirmedByController !== true) {
    return {
      valid: false,
      verified: false,
      verificationMode: 'unverified',
      certificateId: clean,
      holder: options?.holderName?.trim() || 'Ej verifierad',
      validUntil: options?.validUntil?.trim() || 'Okänt',
      issuer: 'Ej verifierat certifikat',
      message:
        'Certifikatet är ej verifierat. Dokumentera manuell kontroll mot behörig källa innan tillstånd utfärdas.',
    }
  }

  if (options.validUntil) {
    const expiry = new Date(`${options.validUntil.slice(0, 10)}T00:00:00Z`)
    const refRaw = options.referenceDate ? new Date(options.referenceDate) : new Date()
    const refDay = new Date(Date.UTC(refRaw.getUTCFullYear(), refRaw.getUTCMonth(), refRaw.getUTCDate()))
    if (Number.isNaN(expiry.getTime()) || expiry < refDay) {
      return {
        valid: false,
        verified: false,
        verificationMode: 'unverified',
        certificateId: clean,
        holder: options.holderName?.trim() || 'Okänd innehavare',
        validUntil: options.validUntil,
        issuer: HOT_WORK_SOURCE_LABELS[options.verificationSource],
        source: options.verificationSource,
        message: 'Certifikatets giltighetstid har löpt ut eller har ogiltigt datum.',
      }
    }
  }

  const verificationMode: HotWorkVerificationMode =
    options.verificationSource === 'external_api' && options.serverAuthorizedExternal === true
      ? 'external_verified'
      : 'manual_check'

  const sourceLabel = HOT_WORK_SOURCE_LABELS[options.verificationSource]
  const modePrefix =
    verificationMode === 'external_verified'
      ? 'Externt verifierat via auktoriserad integration'
      : 'Manuell kontroll dokumenterad (ej extern API-verifiering)'

  return {
    valid: true,
    verified: true,
    verificationMode,
    certificateId: clean,
    holder: options.holderName?.trim() || 'Kontrollerad innehavare',
    validUntil: options.validUntil || 'Kontrollerad',
    issuer: sourceLabel,
    source: options.verificationSource,
    verifiedBy: options.verifiedByName,
    verifiedAt: options.verifiedAt ?? new Date().toISOString(),
    message: `${modePrefix}: ${sourceLabel}${
      options.verifiedByName ? ` av ${options.verifiedByName}` : ''
    }.`,
  }
}

export function isPermitReadyForApproval(
  permit: Pick<
    HotWorkPermit,
    'checklist' | 'post_watch_minutes' | 'operator_cert_id' | 'fire_watch_cert_id'
  > & {
    post_watch_regulation?: string
    operator_cert_source?: HotWorkCertSource
    operator_verification_mode?: HotWorkVerificationMode
    operator_cert_verified?: boolean
    fire_watch_cert_source?: HotWorkCertSource
    fire_watch_verification_mode?: HotWorkVerificationMode
    fire_watch_cert_verified?: boolean
    serverBacked?: boolean
  },
): { ready: boolean; reason?: string } {
  if (!permit.operator_cert_id.trim()) {
    return { ready: false, reason: 'Behörighetsnummer för hetarbetare saknas.' }
  }
  if (!permit.fire_watch_cert_id.trim()) {
    return { ready: false, reason: 'Behörighetsnummer för brandvakt saknas.' }
  }
  if (permit.checklist.length < 6 || !permit.checklist.every((item) => item.checked === true)) {
    return {
      ready: false,
      reason: 'Samtliga obligatoriska säkerhetsregler på plats måste vara kontrollerade och ikryssade.',
    }
  }
  if (
    !Number.isInteger(permit.post_watch_minutes) ||
    permit.post_watch_minutes < MIN_POST_WATCH_MINUTES ||
    permit.post_watch_minutes > MAX_POST_WATCH_MINUTES
  ) {
    return {
      ready: false,
      reason: `Efterbevakningstiden måste anges som ett heltal mellan ${MIN_POST_WATCH_MINUTES} och ${MAX_POST_WATCH_MINUTES} minuter enligt tillämplig regel.`,
    }
  }
  if (permit.post_watch_regulation !== undefined && !permit.post_watch_regulation.trim()) {
    return {
      ready: false,
      reason: 'Tillämplig regel/riktlinje för efterbevakning måste anges.',
    }
  }
  if (
    permit.operator_verification_mode === 'unverified' ||
    permit.fire_watch_verification_mode === 'unverified'
  ) {
    return {
      ready: false,
      reason: 'Tillstånd kan inte utfärdas med ej verifierat certifikat.',
    }
  }
  if (
    !permit.serverBacked ||
    !permit.operator_cert_source ||
    permit.operator_cert_verified !== true ||
    !permit.fire_watch_cert_source ||
    permit.fire_watch_cert_verified !== true
  ) {
    return {
      ready: false,
      reason:
        'Tillstånd kan inte utfärdas utan dokumenterad certifikatkontroll, serverlagring och spårbar signering.',
    }
  }
  return { ready: true }
}

export type FireWatchReadiness = {
  canComplete: boolean
  elapsedMinutes: number
  remainingMinutes: number
  requiredMinutes: number
  reason?: string
}

/**
 * Kontrollerar om efterbevakningen har pågått hela den föreskrivna tiden enligt
 * serverns/databasens auktoritativa tid.
 */
export function evaluateFireWatchReadiness(params: {
  workEndedAt: string | Date | null | undefined
  postWatchMinutes: number
  serverNow?: Date
}): FireWatchReadiness {
  const requiredMinutes = Math.max(MIN_POST_WATCH_MINUTES, Math.trunc(params.postWatchMinutes || DEFAULT_POST_WATCH_MINUTES))
  if (!params.workEndedAt) {
    return {
      canComplete: false,
      elapsedMinutes: 0,
      remainingMinutes: requiredMinutes,
      requiredMinutes,
      reason: 'Efterbevakningen måste startas (registrerad sluttid för heta arbetet) innan den kan slutföras.',
    }
  }
  const startMs = new Date(params.workEndedAt).getTime()
  const nowMs = (params.serverNow ?? new Date()).getTime()
  if (Number.isNaN(startMs)) {
    return {
      canComplete: false,
      elapsedMinutes: 0,
      remainingMinutes: requiredMinutes,
      requiredMinutes,
      reason: 'Ogiltig starttid för efterbevakning.',
    }
  }
  const elapsedMs = nowMs - startMs
  const requiredMs = requiredMinutes * 60_000
  const elapsedMinutes = Math.max(0, Math.floor(elapsedMs / 60_000))
  if (elapsedMs < requiredMs) {
    const remainingMinutes = Math.max(1, Math.ceil((requiredMs - elapsedMs) / 60_000))
    return {
      canComplete: false,
      elapsedMinutes,
      remainingMinutes,
      requiredMinutes,
      reason: `Efterbevakningstiden (${requiredMinutes} min) har inte löpt ut ännu enligt serverns tid (${remainingMinutes} min återstår).`,
    }
  }
  return {
    canComplete: true,
    elapsedMinutes,
    remainingMinutes: 0,
    requiredMinutes,
  }
}

/**
 * Valfri serveradapter för organisationer med licensierad extern verifieringstjänst.
 * Förfalskar aldrig ett positivt svar om integrationen inte är aktiverad och konfigurerad i miljön.
 */
export async function verifyCertificateViaAdapter(
  certId: string,
  holderName: string,
): Promise<{
  verified: boolean
  verificationMode: HotWorkVerificationMode
  validUntil?: string
  message: string
}> {
  const enabled = process.env.HOT_WORK_EXTERNAL_VERIFY_ENABLED === 'true'
  const endpoint = process.env.HOT_WORK_EXTERNAL_VERIFY_URL || process.env.HOT_WORK_VERIFY_WEBHOOK_URL
  if (!enabled || !endpoint) {
    return {
      verified: false,
      verificationMode: 'unverified',
      message:
        'Ingen extern API-verifiering är aktiverad i miljön (HOT_WORK_EXTERNAL_VERIFY_ENABLED=false). Använd dokumenterad manuell kontroll.',
    }
  }
  try {
    const token = process.env.HOT_WORK_EXTERNAL_VERIFY_TOKEN || process.env.HOT_WORK_VERIFY_API_KEY
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ certificateId: certId.trim().toUpperCase(), holderName: holderName.trim() }),
    })
    if (!res.ok) {
      return {
        verified: false,
        verificationMode: 'unverified',
        message: `Extern verifieringstjänst svarade med status ${res.status}.`,
      }
    }
    const payload = (await res.json()) as { verified?: boolean; validUntil?: string; message?: string }
    const ok = payload.verified === true
    return {
      verified: ok,
      verificationMode: ok ? 'external_verified' : 'unverified',
      validUntil: payload.validUntil,
      message:
        payload.message ??
        (ok
          ? 'Externt verifierat via auktoriserad adapter.'
          : 'Certifikatet kunde inte verifieras av extern adapter.'),
    }
  } catch {
    return {
      verified: false,
      verificationMode: 'unverified',
      message: 'Kunde inte nå extern verifieringsadapter.',
    }
  }
}

/**
 * Kontrollerar om en inloggad användare är behörig att slutföra efterbevakning och signera.
 * - Om tillståndet har en utsedd intern brandvakt (fireWatchUserId):
 *     Endast den utsedda användaren eller en arbetsledare/admin har behörighet.
 * - Om brandvakten är extern utan systemkonto (fireWatchUserId saknas):
 *     Endast en arbetsledare eller admin kan formellt attestera och signera slutförandet.
 */
export function canUserCompleteFireWatch(params: {
  userId?: string | null
  userRole?: string | null
  fireWatchUserId?: string | null
}): { allowed: boolean; reason?: string } {
  const isManager = params.userRole === 'admin' || params.userRole === 'supervisor'
  if (params.fireWatchUserId) {
    if (params.userId && params.userId === params.fireWatchUserId) {
      return { allowed: true }
    }
    if (isManager) {
      return { allowed: true }
    }
    return {
      allowed: false,
      reason: 'Endast den utsedda brandvakten eller en arbetsledare kan slutföra och signera efterbevakningen.',
    }
  }
  // Extern brandvakt utan systemkonto:
  if (isManager) {
    return { allowed: true }
  }
  return {
    allowed: false,
    reason: 'Efterbevakning utförd av extern brandvakt måste attesteras och signeras av en arbetsledare eller admin.',
  }
}
