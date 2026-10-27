import { describe, expect, it } from 'vitest'
import { renderToBuffer } from '@react-pdf/renderer'
import { buildPdfData, pdfImagePaths } from '@/lib/pdf-data'
import { ProjectReport } from '@/lib/pdf/ProjectReport'
import { company, deviation, material, project, signatures, users, weldReport, weldReportOutside, wps } from './fixtures'

const input = {
  company,
  project,
  materials: [material],
  weldReports: [weldReport, weldReportOutside],
  deviations: [deviation],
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

  it('kopplar avvikelse till material och signatur', () => {
    const d = data.deviations[0]
    expect(Object.fromEntries(d.rows)['Gäller']).toContain('charge C123')
    expect(d.signatures).toEqual([{ name: 'Sven Arbetsledare', signedAt: expect.any(String), imagePath: signatures[0].signature_image_url }])
  })

  it('sammanfattar status', () => {
    expect(Object.fromEntries(data.summary)['Avvikelser']).toBe('1 st, varav 0 öppna')
  })

  it('listar alla bilder som ska bäddas in', () => {
    expect(pdfImagePaths(data)).toEqual([material.photo_urls[0], signatures[0].signature_image_url])
  })

  it('renderar en PDF', async () => {
    const pdf = await renderToBuffer(<ProjectReport data={data} images={new Map()} />)
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
    expect(pdf.length).toBeGreaterThan(2000)
  }, 20000)
})
