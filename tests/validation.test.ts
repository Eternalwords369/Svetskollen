import { describe, expect, it } from 'vitest'
import {
  changePasswordSchema,
  deviationSchema,
  deviationStatusSchema,
  materialSchema,
  parse,
  photosBelongTo,
  projectSchema,
  resetPasswordSchema,
  signatureBelongsTo,
  weldReportSchema,
} from '@/lib/validation'
import { likePattern } from '@/lib/search'
import { companyId, projectId, welder } from './fixtures'

const material = {
  project_id: projectId,
  supplier: 'Stål AB',
  delivery_date: '2026-10-20',
  material_type: 'Plåt',
  grade: 'S355J2',
  charge_number: 'C1',
  certificate_type: '3.1',
  photo_urls: ['a.jpg'],
}

describe('materialkontroll', () => {
  it('godtar en komplett post och gör tomma valfria fält till null', () => {
    const r = parse(materialSchema, { ...material, dimension: '', notes: '  ' })
    expect(r.error).toBeUndefined()
    expect(r.data).toMatchObject({ dimension: null, notes: null, status: 'pending' })
  })

  it('kräver alla obligatoriska fält med svenska fel', () => {
    const r = parse(materialSchema, { project_id: projectId, photo_urls: ['a.jpg'] })
    expect(r.error?.ok).toBe(false)
    const errors = r.error && !r.error.ok ? r.error.errors! : {}
    expect(Object.keys(errors).sort()).toEqual(
      ['certificate_type', 'charge_number', 'delivery_date', 'grade', 'material_type', 'supplier'].sort(),
    )
    expect(errors.supplier).toBe('Fyll i leverantör.')
  })

  it('kräver minst ett foto', () => {
    const r = parse(materialSchema, { ...material, photo_urls: [] })
    expect(r.error && !r.error.ok && r.error.errors?.photo_urls).toMatch(/minst ett foto/)
  })

  it('godtar bara certifikattyper enligt EN 10204', () => {
    expect(parse(materialSchema, { ...material, certificate_type: '4.0' }).error).toBeDefined()
  })

  it('kräver signatur för godkännande', () => {
    expect(parse(materialSchema, { ...material, status: 'approved' }).error).toBeDefined()
    expect(parse(materialSchema, { ...material, status: 'approved', signature_path: 'x.png' }).error).toBeUndefined()
  })

  it('avvisar ogiltigt datum', () => {
    expect(parse(materialSchema, { ...material, delivery_date: '20/10/2026' }).error).toBeDefined()
  })
})

describe('svetsprotokoll', () => {
  const weld = {
    project_id: projectId,
    drawing_position: 'P1',
    wps_reference: 'WPS-1',
    welder_id: welder.id,
    weld_date: '2026-10-20',
    welding_method: '135 MAG',
    visual_inspection_result: 'OK',
  }
  it('bilder är valfria', () => {
    expect(parse(weldReportSchema, weld).data?.photo_urls).toEqual([])
  })
  it('kräver svetsare', () => {
    expect(parse(weldReportSchema, { ...weld, welder_id: '' }).error).toBeDefined()
  })
})

describe('avvikelse', () => {
  it('kan skapas fristående', () => {
    const r = parse(deviationSchema, {
      project_id: projectId,
      type: 'weld',
      description: 'Porer',
      disposition: 'repair',
      material_id: '',
    })
    expect(r.data).toMatchObject({ material_id: null, weld_report_id: null })
  })

  it('kräver åtgärd, ansvarig och signatur vid resolved', () => {
    const r = parse(deviationStatusSchema, { id: projectId, status: 'resolved' })
    const errors = r.error && !r.error.ok ? r.error.errors! : {}
    expect(Object.keys(errors).sort()).toEqual(['action', 'responsible_user_id', 'signature_path'])
  })

  it('in_progress kräver inget extra', () => {
    expect(parse(deviationStatusSchema, { id: projectId, status: 'in_progress' }).error).toBeUndefined()
  })
})

describe('projekt och filvägar', () => {
  it('trimmar och kräver projektnummer', () => {
    expect(parse(projectSchema, { project_number: '  ', customer_name: 'K', title: 'T' }).error).toBeDefined()
  })

  it('bilder måste ligga i företagets projektmapp', () => {
    expect(photosBelongTo([`${companyId}/${projectId}/a.jpg`], companyId, projectId)).toBe(true)
    expect(photosBelongTo([`annat/${projectId}/a.jpg`], companyId, projectId)).toBe(false)
    expect(photosBelongTo([`${companyId}/${projectId}/../x/a.jpg`], companyId, projectId)).toBe(false)
    expect(signatureBelongsTo(`${companyId}/signatures/s.png`, companyId)).toBe(true)
    expect(signatureBelongsTo(`${companyId}/${projectId}/s.png`, companyId)).toBe(false)
    expect(signatureBelongsTo(null, companyId)).toBe(true)
  })

  it('lösenordsbyte kräver minst 10 tecken och samma lösenord två gånger', () => {
    expect(parse(changePasswordSchema, { password: 'Svets-2026-ok', confirm: 'Svets-2026-ok' }).error).toBeUndefined()
    expect(parse(changePasswordSchema, { password: 'kort', confirm: 'kort' }).error).toMatchObject({
      errors: { password: 'Använd minst 10 tecken i lösenordet.' },
    })
    expect(parse(changePasswordSchema, { password: 'Svets-2026-ok', confirm: 'Svets-2026-xx' }).error).toMatchObject({
      errors: { confirm: 'Skriv samma lösenord i båda fälten.' },
    })
    expect(parse(resetPasswordSchema, { user_id: 'inte-ett-id', password: 'Svets-2026-ok' }).error).toBeDefined()
  })

  it('söktext kan inte bryta filtersyntaxen', () => {
    expect(likePattern('a,b(c)"d')).toBe('%a b c  d%')
    expect(likePattern('50%_x')).toBe('%50\\%\\_x%')
  })
})
