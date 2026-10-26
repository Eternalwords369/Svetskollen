import { describe, expect, it } from 'vitest'
import {
  DEFAULT_POST_WATCH_REGULATION,
  DEFAULT_SBF_CHECKLIST,
  evaluateFireWatchReadiness,
  canUserCompleteFireWatch,
  isPermitReadyForApproval,
  verifyCertificateViaAdapter,
  verifyHotWorkCertificate,
} from '../lib/hot-work'
import { canCreateHotWorkPermit, canRevokeHotWorkPermit } from '../lib/permissions'
import { assertSafeSeedEnvironment } from '../lib/seed-guard'
import {
  hotWorkFireWatchSchema,
  hotWorkPermitSchema,
  hotWorkRevokeSchema,
  hotWorkStartFireWatchSchema,
  signatureBelongsTo,
} from '../lib/validation'

describe('Heta Arbeten — Produktionshärdning & 15 obligatoriska säkerhetsscenarier', () => {
  const futureDate = new Date(Date.now() + 90 * 86400 * 1000).toISOString().slice(0, 10)
  const companyA = '0000000a-0000-4000-8000-000000000000'
  const companyB = '0000000b-0000-4000-8000-000000000000'
  const projectA = '0000000a-0000-4000-8000-00000000000a'
  const permitId = '0000000a-0000-4000-8000-0000000000b1'

  const validPermitPayload = {
    project_id: projectA,
    permit_number: 'HA-2026-001',
    workplace_location: 'Verkstad Hall A',
    work_method: '135 MAG-svetsning',
    valid_from: '2026-10-26T07:00:00Z',
    valid_until: '2026-10-26T16:00:00Z',
    operator_name: 'Wilma Svetsare',
    operator_cert_id: 'HA-SE-884120-9',
    operator_cert_valid_until: futureDate,
    operator_cert_source: 'manual_id06_portal' as const,
    operator_cert_confirmed: true as const,
    fire_watch_name: 'Sven Arbetsledare',
    fire_watch_cert_id: 'HA-SE-661204-2',
    fire_watch_cert_valid_until: futureDate,
    fire_watch_cert_source: 'manual_sbf_portal' as const,
    fire_watch_cert_confirmed: true as const,
    extinguisher_spec: '2 x 6 kg ABC-pulversläckare',
    post_watch_regulation: DEFAULT_POST_WATCH_REGULATION,
    post_watch_minutes: 60,
    checklist: DEFAULT_SBF_CHECKLIST.map((item) => ({ ...item, checked: true })),
    signature_path: `${companyA}/signatures/sig1.png`,
  }

  it('1. Svetsare får inte skapa eller återkalla tillstånd', () => {
    expect(canCreateHotWorkPermit('welder')).toBe(false)
    expect(canRevokeHotWorkPermit('welder')).toBe(false)
  })

  it('2. Arbetsledare och admin kan skapa och återkalla tillstånd med giltig data', () => {
    expect(canCreateHotWorkPermit('supervisor')).toBe(true)
    expect(canCreateHotWorkPermit('admin')).toBe(true)
    expect(canRevokeHotWorkPermit('supervisor')).toBe(true)
    const parsed = hotWorkPermitSchema.safeParse(validPermitPayload)
    expect(parsed.success).toBe(true)
  })

  it('3. Tillstånd kan inte skapas med ofullständig checklista eller Giltig till före Giltig från', () => {
    const unchecked = hotWorkPermitSchema.safeParse({
      ...validPermitPayload,
      checklist: DEFAULT_SBF_CHECKLIST.map((item, idx) => ({ ...item, checked: idx !== 2 })),
    })
    expect(unchecked.success).toBe(false)

    const badTime = hotWorkPermitSchema.safeParse({
      ...validPermitPayload,
      valid_from: '2026-10-26T16:00:00Z',
      valid_until: '2026-10-26T07:00:00Z',
    })
    expect(badTime.success).toBe(false)
  })

  it('4. Tillstånd och signatur krävs tillsammans (atomiskt krav)', () => {
    const withoutSig = hotWorkPermitSchema.safeParse({
      ...validPermitPayload,
      signature_path: null,
    })
    expect(withoutSig.success).toBe(false)
  })

  it('5. Efterbevakning kan inte slutföras innan work_ended_at har registrerats', () => {
    const res = evaluateFireWatchReadiness({
      workEndedAt: null,
      postWatchMinutes: 60,
    })
    expect(res.canComplete).toBe(false)
    expect(res.reason).toContain('måste startas')
  })

  it('6. Efterbevakning kan inte slutföras innan hela den konfigurerade tiden passerat enligt servertid', () => {
    const serverNow = new Date('2026-10-26T15:00:00Z')
    const started30MinAgo = new Date('2026-10-26T14:30:00Z')
    const res60 = evaluateFireWatchReadiness({
      workEndedAt: started30MinAgo,
      postWatchMinutes: 60,
      serverNow,
    })
    expect(res60.canComplete).toBe(false)
    expect(res60.elapsedMinutes).toBe(30)
    expect(res60.remainingMinutes).toBe(30)

    // Konfigurerbar regel: t.ex. 120 min vid förhöjd risk
    const started90MinAgo = new Date('2026-10-26T13:30:00Z')
    const res120 = evaluateFireWatchReadiness({
      workEndedAt: started90MinAgo,
      postWatchMinutes: 120,
      serverNow,
    })
    expect(res120.canComplete).toBe(false)
    expect(res120.remainingMinutes).toBe(30)
  })

  it('7. Efterbevakning kan inte slutföras utan giltig signatur', () => {
    const missingSig = hotWorkFireWatchSchema.safeParse({
      permit_id: permitId,
      post_watch_notes: 'Allt klart',
      signature_path: '',
    })
    expect(missingSig.success).toBe(false)
  })

  it('8. Efterbevakning kan slutföras när hela tiden passerat enligt servertid och signatur finns', () => {
    const serverNow = new Date('2026-10-26T15:05:00Z')
    const started65MinAgo = new Date('2026-10-26T14:00:00Z')
    const watch = evaluateFireWatchReadiness({
      workEndedAt: started65MinAgo,
      postWatchMinutes: 60,
      serverNow,
    })
    expect(watch.canComplete).toBe(true)
    expect(watch.elapsedMinutes).toBe(65)
    expect(watch.remainingMinutes).toBe(0)

    const validComplete = hotWorkFireWatchSchema.safeParse({
      permit_id: permitId,
      post_watch_notes: 'Inga glödbränder',
      signature_path: `${companyA}/signatures/fw-sig.png`,
    })
    expect(validComplete.success).toBe(true)
  })

  it('9. Start av efterbevakning och återkallelse av aktivt tillstånd valideras korrekt', () => {
    expect(hotWorkStartFireWatchSchema.safeParse({ permit_id: permitId }).success).toBe(true)
    expect(hotWorkRevokeSchema.safeParse({ permit_id: permitId, reason: '   ' }).success).toBe(false)
    expect(
      hotWorkRevokeSchema.safeParse({
        permit_id: permitId,
        reason: 'Brandfarlig gas i intilliggande utrymme',
      }).success,
    ).toBe(true)
  })

  it('10. Användare i annat företag kan inte använda signatursökvägar över företagsgränsen', () => {
    expect(signatureBelongsTo(`${companyA}/signatures/sig1.png`, companyA)).toBe(true)
    expect(signatureBelongsTo(`${companyB}/signatures/sig1.png`, companyA)).toBe(false)
    expect(signatureBelongsTo(`${companyA}/signatures/../hack.png`, companyA)).toBe(false)
  })

  it('11. Skiljer strikt mellan unverified, manual_check och external_verified', () => {
    // 1. Ej verifierat (unverified)
    const unverified = verifyHotWorkCertificate('HA-SE-884120-9')
    expect(unverified.valid).toBe(false)
    expect(unverified.verified).toBe(false)
    expect(unverified.verificationMode).toBe('unverified')

    // 2. Manuell kontroll (manual_check) — får aldrig beskrivas som extern API-verifiering
    const manual = verifyHotWorkCertificate('HA-SE-884120-9', {
      holderName: 'Wilma Svetsare',
      validUntil: futureDate,
      verificationSource: 'manual_id06_portal',
      confirmedByController: true,
      verifiedByName: 'Sven Arbetsledare',
    })
    expect(manual.valid).toBe(true)
    expect(manual.verified).toBe(true)
    expect(manual.verificationMode).toBe('manual_check')
    expect(manual.message).toContain('Manuell kontroll dokumenterad (ej extern API-verifiering)')
  })

  it('12. Klientinput kan inte sätta external_api eller external_verified', () => {
    const spoofAttempt = verifyHotWorkCertificate('HA-SE-884120-9', {
      holderName: 'Wilma Svetsare',
      validUntil: futureDate,
      verificationSource: 'external_api',
      confirmedByController: true,
    })
    expect(spoofAttempt.valid).toBe(false)
    expect(spoofAttempt.verified).toBe(false)
    expect(spoofAttempt.verificationMode).toBe('unverified')

    const schemaSpoof = hotWorkPermitSchema.safeParse({
      ...validPermitPayload,
      operator_cert_source: 'external_api',
    })
    expect(schemaSpoof.success).toBe(false)
  })

  it('13. Utgånget certifikat avvisas även vid manuell bekräftelse', () => {
    const expired = verifyHotWorkCertificate('HA-SE-884120-9', {
      holderName: 'Wilma Svetsare',
      validUntil: '2024-01-01',
      referenceDate: '2026-10-26T07:00:00Z',
      verificationSource: 'manual_sbf_portal',
      confirmedByController: true,
    })
    expect(expired.valid).toBe(false)
    expect(expired.verified).toBe(false)
    expect(expired.verificationMode).toBe('unverified')
  })

  it('14. Extern adapter avvisar tydligt när HOT_WORK_EXTERNAL_VERIFY_ENABLED inte är satt', async () => {
    const res = await verifyCertificateViaAdapter('HA-SE-884120-9', 'Wilma Svetsare')
    expect(res.verified).toBe(false)
    expect(res.verificationMode).toBe('unverified')
    expect(res.message).toContain('HOT_WORK_EXTERNAL_VERIFY_ENABLED=false')
  })

  it('15. Seed-säkerhetsspärr blockerar produktion och svaga/hårdkodade lösenord', () => {
    expect(() =>
      assertSafeSeedEnvironment({
        NODE_ENV: 'production',
        ALLOW_LOCAL_SEED: 'true',
        NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_SERVICE_ROLE_KEY: 'test-key',
        SEED_DEMO_PASSWORD: 'StrongRandomPass12345!',
      }),
    ).toThrow(/produktionsmiljö/)

    expect(() =>
      assertSafeSeedEnvironment({
        NODE_ENV: 'development',
        ALLOW_LOCAL_SEED: 'false',
        NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_SERVICE_ROLE_KEY: 'test-key',
        SEED_DEMO_PASSWORD: 'StrongRandomPass12345!',
      }),
    ).toThrow(/ALLOW_LOCAL_SEED=true/)

    expect(() =>
      assertSafeSeedEnvironment({
        NODE_ENV: 'development',
        ALLOW_LOCAL_SEED: 'true',
        NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_SERVICE_ROLE_KEY: 'test-key',
        SEED_DEMO_PASSWORD: 'Svetskollen-demo-2026',
      }),
    ).toThrow(/standardlösenord/)

    const valid = assertSafeSeedEnvironment({
      NODE_ENV: 'development',
      ALLOW_LOCAL_SEED: 'true',
      NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
      SUPABASE_SERVICE_ROLE_KEY: 'test-key',
      SEED_DEMO_PASSWORD: 'StrongLocalSeedPassword-2026!#99',
    })
    expect(valid.seedPassword).toBe('StrongLocalSeedPassword-2026!#99')
  })

  it('16. canUserCompleteFireWatch hanterar intern brandvakt och nekar obehöriga svetsare', () => {
    const fireWatchId = '11111111-1111-1111-1111-111111111111'
    const otherWelderId = '22222222-2222-2222-2222-222222222222'
    const supervisorId = '33333333-3333-3333-3333-333333333333'

    // Utsedd brandvakt får signera
    const allowedWatch = canUserCompleteFireWatch({
      userId: fireWatchId,
      userRole: 'welder',
      fireWatchUserId: fireWatchId,
    })
    expect(allowedWatch.allowed).toBe(true)

    // Annan svetsare i företaget nekas
    const deniedWelder = canUserCompleteFireWatch({
      userId: otherWelderId,
      userRole: 'welder',
      fireWatchUserId: fireWatchId,
    })
    expect(deniedWelder.allowed).toBe(false)
    expect(deniedWelder.reason).toContain('Endast den utsedda brandvakten')

    // Arbetsledare har övergripande attestansvar och tillåts
    const allowedSupervisor = canUserCompleteFireWatch({
      userId: supervisorId,
      userRole: 'supervisor',
      fireWatchUserId: fireWatchId,
    })
    expect(allowedSupervisor.allowed).toBe(true)
  })

  it('17. canUserCompleteFireWatch hanterar extern brandvakt och kräver arbetsledarattest', () => {
    const regularWelderId = '22222222-2222-2222-2222-222222222222'
    const adminId = '44444444-4444-4444-4444-444444444444'

    // Svetsare nekas för extern brandvakt (får inte stänga utan attest)
    const deniedWelder = canUserCompleteFireWatch({
      userId: regularWelderId,
      userRole: 'welder',
      fireWatchUserId: null,
    })
    expect(deniedWelder.allowed).toBe(false)
    expect(deniedWelder.reason).toContain('extern brandvakt måste attesteras')

    // Admin eller arbetsledare tillåts attestera
    const allowedAdmin = canUserCompleteFireWatch({
      userId: adminId,
      userRole: 'admin',
      fireWatchUserId: null,
    })
    expect(allowedAdmin.allowed).toBe(true)
  })
})
