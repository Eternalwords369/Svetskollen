import { describe, expect, it } from 'vitest'
import { formSettingsSchema, isRequired, missingRequired, readFormSettings } from '@/lib/form-settings'

describe('formulärinställningar', () => {
  it('tomt eller trasigt värde ger standardinställningar', () => {
    for (const raw of [null, {}, 'skräp', { required: 'x' }]) {
      expect(readFormSettings(raw)).toEqual({
        required: { material: [], weld_report: [], deviation: [] },
        presets: { wps: [], methods: [], suppliers: [] },
      })
    }
  })

  it('okända fält filtreras bort så att de inte kan göra formulär omöjliga', () => {
    const s = readFormSettings({ required: { material: ['dimension', 'supplier', 'hack'] } })
    expect(s.required.material).toEqual(['dimension'])
  })

  it('kräver de fält företaget har valt', () => {
    const s = readFormSettings({ required: { weld_report: ['photo_urls', 'filler_material'] } })
    expect(missingRequired('weld_report', { photo_urls: [], filler_material: null }, s)).toEqual({
      photo_urls: 'Bilder är obligatoriskt',
      filler_material: 'Tillsatsmaterial är obligatoriskt',
    })
    expect(missingRequired('weld_report', { photo_urls: ['a.jpg'], filler_material: 'G3Si1' }, s)).toEqual({})
    expect(isRequired(s, 'weld_report', 'photo_urls')).toBe(true)
    expect(isRequired(s, 'material', 'photo_urls')).toBe(false)
  })

  it('trimmar förval och tar bort tomma rader', () => {
    const r = formSettingsSchema.safeParse({ presets: { wps: [' WPS-1 '], methods: [], suppliers: [] } })
    expect(r.success && r.data.presets.wps).toEqual(['WPS-1'])
    expect(formSettingsSchema.safeParse({ presets: { wps: [''] } }).success).toBe(false)
  })
})
