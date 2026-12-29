import { describe, expect, it } from 'vitest'
import { renderToBuffer } from '@react-pdf/renderer'
import { DEFAULT_POST_WATCH_REGULATION, DEFAULT_SBF_CHECKLIST } from '@/lib/hot-work'
import { buildPdfData, pdfImagePaths } from '@/lib/pdf-data'
import { ProjectReport } from '@/lib/pdf/ProjectReport'
import type { HotWorkPermitRecord } from '@/lib/types'
import {
  company,
  companyId,
  deviation,
  material,
  project,
  projectId,
  signatures,
  supervisor,
  users,
  welder,
  weldReport,
  weldReportOutside,
  wps,
} from './fixtures'

const hotWorkPermit: HotWorkPermitRecord = {
  id: '0000000a-0000-4000-8000-0000000000b1',
  company_id: companyId,
  project_id: projectId,
  permit_number: 'HA-2026-001',
  workplace_location: 'Verkstad Hall A',
  work_method: '135 MAG-svetsning',
  valid_from: '2026-10-24T07:00:00Z',
  valid_until: '2026-10-24T16:00:00Z',
  issuer_id: supervisor.id,
  operator_name: welder.full_name,
  operator_cert_id: 'HA-SE-884120-9',
  operator_cert_valid_until: '2028-11-30',
  operator_cert_source: 'manual_id06_portal',
  operator_verification_mode: 'manual_check',
  operator_cert_verified_by: supervisor.id,
  operator_cert_verified_at: '2026-10-24T06:50:00Z',
  fire_watch_name: supervisor.full_name,
  fire_watch_cert_id: 'HA-SE-661204-2',
  fire_watch_cert_valid_until: '2028-11-30',
  fire_watch_cert_source: 'manual_sbf_portal',
  fire_watch_verification_mode: 'manual_check',
  fire_watch_cert_verified_by: supervisor.id,
  fire_watch_cert_verified_at: '2026-10-24T06:50:00Z',
  fire_watch_user_id: supervisor.id,
  extinguisher_spec: '2 x 6 kg ABC-pulversläckare',
  post_watch_regulation: DEFAULT_POST_WATCH_REGULATION,
  post_watch_minutes: 60,
  work_ended_at: '2026-10-24T16:00:00Z',
  post_watch_completed_at: '2026-10-24T17:05:00Z',
  post_watch_completed_by: supervisor.id,
  post_watch_notes: 'Kontrollerad utan anmärkning',
  revoked_at: null,
  revoked_by: null,
  revoked_reason: null,
  checklist: DEFAULT_SBF_CHECKLIST.map((item) => ({ ...item, checked: true })),
  status: 'completed',
  notes: null,
  created_by: supervisor.id,
  created_at: '2026-10-24T06:55:00Z',
}

const input = {
  company,
  project,
  materials: [material],
  weldReports: [weldReport, weldReportOutside],
  deviations: [deviation],
  hotWorkPermits: [hotWorkPermit],
  signatures,
  users,
  wps: [wps],
}
const meta = { documentId: 'doc-123', generatedAt: new Date('2026-10-24T10:00:00Z'), generatedBy: 'Anna Admin' }

describe('PDF-data', () => {
  const data = buildPdfData(input, meta)

  it('innehåller dokument-ID, företag och projekt', () => {
    expect(data.documentId).toBe('doc-123')
    expect(data.company.name).toBe('Demo Svets AB')
    expect(data.project).toMatchObject({ number: '24-118', customer: 'Bygg AB', status: 'Aktivt' })
    expect(data.generatedAt).toContain('2026-10-24')
  })

  it('löser upp namn och etiketter', () => {
    const m = Object.fromEntries(data.materials[0].rows)
    expect(m['Kontrollerad av']).toContain('Sven Arbetsledare')
    expect(m['Certifikat']).toContain('3.1')
    expect(data.materials[0].status).toBe('Godkänd')
    expect(Object.fromEntries(data.weldReports[0].rows)['Svetsare']).toBe('Wilma Svetsare (EN ISO 9606-1)')
  })

  it('utelämnar tom processdata', () => {
    const rows = Object.fromEntries(data.weldReports[0].rows)
    expect(rows['WPS']).toBe('WPS-135-01')
    for (const k of ['Ström', 'Spänning', 'Sträckenergi', 'Inom WPS']) expect(rows).not.toHaveProperty(k)
  })

  it('visar processdata och bedömning mot WPS', () => {
    const rows = Object.fromEntries(data.weldReports[1].rows)
    expect(rows).toMatchObject({
      WPS: 'WPS-135-03',
      Ström: '260 A',
      Spänning: '29 V',
      Sträckenergi: '1,81 kJ/mm',
      'Inom WPS': 'Nej – Sträckenergi 1,81 kJ/mm, WPS tillåter 0,8–1,5 kJ/mm',
    })
    const within = buildPdfData({ ...input, weldReports: [{ ...weldReportOutside, heat_input_kj_mm: 1.2 }] }, meta)
    expect(Object.fromEntries(within.weldReports[0].rows)['Inom WPS']).toBe('Ja')
    const unknownWps = buildPdfData({ ...input, wps: [] }, meta)
    expect(Object.fromEntries(unknownWps.weldReports[1].rows)).not.toHaveProperty('Inom WPS')
  })

  it('visar metodavvikelse i PDF även utan processvärden', () => {
    const mismatch = buildPdfData(
      {
        ...input,
        weldReports: [{ ...weldReport, wps_id: wps.id, wps_reference: wps.reference, welding_method: '141 TIG' }],
      },
      meta,
    )
    expect(Object.fromEntries(mismatch.weldReports[0].rows)['Inom WPS']).toBe('Nej – Svetsmetod 141, WPS gäller 135')
    const emptyOk = buildPdfData(
      { ...input, weldReports: [{ ...weldReport, wps_id: wps.id, wps_reference: wps.reference }] },
      meta,
    )
    expect(Object.fromEntries(emptyOk.weldReports[0].rows)).not.toHaveProperty('Inom WPS')
  })

  it('kopplar avvikelse till material och signatur', () => {
    const d = data.deviations[0]
    expect(Object.fromEntries(d.rows)['Gäller']).toContain('charge C123')
    expect(d.signatures).toEqual([
      { name: 'Sven Arbetsledare', signedAt: expect.any(String), imagePath: signatures[0].signature_image_url },
    ])
  })

  it('inkluderar Heta Arbeten-tillstånd med dokumenterad certifikatkontroll och efterbevakning', () => {
    expect(data.hotWorkPermits).toHaveLength(1)
    const hw = Object.fromEntries(data.hotWorkPermits[0].rows)
    expect(hw['Kontroll hetarbetare']).toContain('Manuell kontroll')
    expect(hw['Kontroll hetarbetare']).toContain('ID06 Kompetensdatabas')
    expect(hw['Kontroll brandvakt']).toContain('Manuell kontroll')
    expect(hw['Säkerhetsregler']).toBe('6 av 6 kontrollerade på plats')
    expect(hw['Efterbevakning']).toContain('Slutförd')
  })

  it('sammanfattar status', () => {
    const summaryMap = Object.fromEntries(data.summary)
    expect(summaryMap['Avvikelser']).toBe('1 st, varav 0 öppna')
    expect(summaryMap['Heta Arbeten-tillstånd']).toBe('1 st, varav 1 med avslutad efterbevakning')
  })

  it('listar alla bilder som ska bäddas in', () => {
    expect(pdfImagePaths(data)).toEqual([material.photo_urls[0], signatures[0].signature_image_url])
  })

  it('räknar det som återstår före överlämning', () => {
    expect(data.single).toBe(false)
    expect(data.open.openDeviations).toBe(0)
    expect(data.open.activeHotWork).toBe(0)
    expect(data.open.pendingControls).toBe(
      [material, weldReport].filter((r) => r.status !== 'approved').length,
    )
  })

  it('renderar en PDF för en enda post', async () => {
    const one = buildPdfData(input, { ...meta, filter: { type: 'material', recordId: material.id } })
    expect(one.single).toBe(true)
    expect(one.weldReports).toHaveLength(0)
    const pdf = await renderToBuffer(<ProjectReport data={one} images={new Map()} />)
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
  }, 20000)

  it('renderar en PDF', async () => {
    const pdf = await renderToBuffer(<ProjectReport data={data} images={new Map()} />)
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
    expect(pdf.length).toBeGreaterThan(2000)
  }, 20000)
})
