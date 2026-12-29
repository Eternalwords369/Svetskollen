import { describe, expect, it } from 'vitest'
import { checkAgainstWps, heatInput, kFactor, methodCode, processRows, wpsSummary, wpsVerdict, type WpsLimits } from '@/lib/heat-input'

const base = { welding_method: '135 MAG', voltage_v: 25, current_a: 200, arc_time_s: 60, weld_length_mm: 300 }

describe('sträckenergi', () => {
  it('räknar Q = k · U · I · t / (L · 1000) med kända värden', () => {
    expect(heatInput(base)).toBe(0.8) // 0,8 · 25 · 200 · 60 / 300 000
    expect(heatInput({ ...base, welding_method: '121', voltage_v: 30, current_a: 500, weld_length_mm: 600 })).toBe(1.5)
    expect(heatInput({ welding_method: '141 TIG', voltage_v: 12, current_a: 120, arc_time_s: 90, weld_length_mm: 150 })).toBe(0.518)
  })

  it('har k-faktorer enligt EN 1011-1', () => {
    expect(kFactor('121')).toBe(1.0)
    for (const m of ['111', '114', '131', '135', '136', '138']) expect(kFactor(m)).toBe(0.8)
    for (const m of ['141', '15', '151', '152']) expect(kFactor(m)).toBe(0.6)
  })

  it('tolkar metodkoden ur fritext', () => {
    expect(methodCode('135 MAG')).toBe('135')
    expect(methodCode(' 141 TIG')).toBe('141')
    expect(methodCode('MAG')).toBeNull()
    expect(methodCode(null)).toBeNull()
    expect(kFactor('136 MAG rörtråd')).toBe(0.8)
  })

  it('okänd metod ger ingen beräkning', () => {
    for (const m of ['999', '13', '311 gas', 'MAG', '', null]) expect(kFactor(m)).toBeNull()
    expect(heatInput({ ...base, welding_method: '311' })).toBeNull()
  })

  it('använder WPS:ens metod när protokollet saknar kod', () => {
    expect(heatInput({ ...base, welding_method: 'MAG' }, '135')).toBe(0.8)
    expect(heatInput({ ...base, welding_method: '141' }, '135')).toBe(0.6) // protokollets metod gäller
  })

  it('saknat fält ger null', () => {
    for (const k of ['voltage_v', 'current_a', 'arc_time_s', 'weld_length_mm'] as const)
      expect(heatInput({ ...base, [k]: null })).toBeNull()
    expect(heatInput({ ...base, weld_length_mm: 0 })).toBeNull()
  })
})

const wps: WpsLimits = {
  welding_method: '135',
  thickness_min_mm: 4,
  thickness_max_mm: 20,
  current_min_a: 180,
  current_max_a: 280,
  voltage_min_v: 22,
  voltage_max_v: 30,
  heat_input_min_kj_mm: 0.8,
  heat_input_max_kj_mm: 1.5,
  preheat_min_c: 20,
  interpass_max_c: 250,
}
const report = { ...base, heat_input_kj_mm: 0.8, thickness_mm: 10, preheat_c: 20, interpass_c: 250 }

describe('kontroll mot WPS', () => {
  it('värden exakt på gränsen ligger inom', () => {
    expect(checkAgainstWps(report, wps)).toEqual([])
    expect(checkAgainstWps({ ...report, current_a: 280, voltage_v: 30, heat_input_kj_mm: 1.5, thickness_mm: 4 }, wps)).toEqual([])
  })

  it('listar avvikande parametrar med decimalkomma', () => {
    expect(checkAgainstWps({ ...report, heat_input_kj_mm: 1.81 }, wps)).toEqual(['Sträckenergi 1,81 kJ/mm, WPS tillåter 0,8–1,5 kJ/mm'])
    expect(checkAgainstWps({ ...report, current_a: 280.5, voltage_v: 21.9 }, wps)).toEqual([
      'Ström 280,5 A, WPS tillåter 180–280 A',
      'Spänning 21,9 V, WPS tillåter 22–30 V',
    ])
    expect(checkAgainstWps({ ...report, thickness_mm: 25, preheat_c: 10, interpass_c: 260 }, wps)).toEqual([
      'Godstjocklek 25 mm, WPS tillåter 4–20 mm',
      'Förvärmning 10 °C, WPS tillåter minst 20 °C',
      'Interpasstemperatur 260 °C, WPS tillåter högst 250 °C',
    ])
  })

  it('flaggar annan svetsmetod än WPS:en', () => {
    expect(checkAgainstWps({ ...report, welding_method: '141 TIG' }, wps)).toEqual(['Svetsmetod 141, WPS gäller 135'])
    expect(checkAgainstWps({ ...report, welding_method: 'MAG' }, wps)).toEqual([])
  })

  it('null i protokollet eller i WPS:en ger ingen kontroll', () => {
    const empty = { welding_method: '135', voltage_v: null, current_a: null, arc_time_s: null, weld_length_mm: null,
      heat_input_kj_mm: null, thickness_mm: null, preheat_c: null, interpass_c: null }
    expect(checkAgainstWps(empty, wps)).toEqual([])
    const open: WpsLimits = { ...wps, current_min_a: null, current_max_a: null, heat_input_max_kj_mm: null }
    expect(checkAgainstWps({ ...report, current_a: 999, heat_input_kj_mm: 9 }, open)).toEqual([])
    expect(checkAgainstWps({ ...report, heat_input_kj_mm: 0.5 }, open)).toEqual(['Sträckenergi 0,5 kJ/mm, WPS tillåter minst 0,8 kJ/mm'])
  })

  it('bedömning och visningsrader utelämnar tomma värden', () => {
    const empty = { ...report, current_a: null, voltage_v: null, heat_input_kj_mm: null, thickness_mm: null, preheat_c: null, interpass_c: null }
    expect(wpsVerdict(empty, wps)).toBeNull()
    expect(wpsVerdict(report, null)).toBeNull()
    expect(processRows(empty, wps)).toEqual([])
    expect(processRows({ ...report, heat_input_kj_mm: 1.81, thickness_mm: null, preheat_c: null, interpass_c: null }, wps)).toEqual([
      ['Ström', '200 A'],
      ['Spänning', '25 V'],
      ['Sträckenergi', '1,81 kJ/mm'],
      ['Inom WPS', 'Nej – Sträckenergi 1,81 kJ/mm, WPS tillåter 0,8–1,5 kJ/mm'],
    ])
  })

  it('visar metodavvikelse även utan numeriska processvärden', () => {
    const emptyMismatch = {
      ...report,
      welding_method: '141 TIG',
      current_a: null,
      voltage_v: null,
      heat_input_kj_mm: null,
      thickness_mm: null,
      preheat_c: null,
      interpass_c: null,
    }
    expect(wpsVerdict(emptyMismatch, wps)).toEqual({
      within: false,
      deviations: ['Svetsmetod 141, WPS gäller 135'],
    })
    expect(processRows(emptyMismatch, wps)).toEqual([['Inom WPS', 'Nej – Svetsmetod 141, WPS gäller 135']])
  })

  it('påstår inte att ett protokoll utan värden ligger inom WPS', () => {
    const empty = {
      ...report,
      current_a: null,
      voltage_v: null,
      heat_input_kj_mm: null,
      thickness_mm: null,
      preheat_c: null,
      interpass_c: null,
    }
    expect(wpsVerdict(empty, wps)).toBeNull()
    expect(processRows(empty, wps)).toEqual([])
    expect(processRows(empty, wps).some(([k, v]) => k === 'Inom WPS' && v === 'Ja')).toBe(false)
  })

  it('visar sträckenergi med tre decimaler så att gränsjämförelsen syns', () => {
    expect(checkAgainstWps({ ...report, heat_input_kj_mm: 0.796 }, wps)).toEqual([
      'Sträckenergi 0,796 kJ/mm, WPS tillåter 0,8–1,5 kJ/mm',
    ])
    expect(wpsVerdict({ ...report, heat_input_kj_mm: 0.796 }, wps)?.within).toBe(false)
    expect(processRows({ ...report, heat_input_kj_mm: 0.796 }, wps)).toContainEqual(['Sträckenergi', '0,796 kJ/mm'])
    expect(checkAgainstWps({ ...report, heat_input_kj_mm: 0.8 }, wps)).toEqual([])
  })

  it('sammanfattar en WPS', () => {
    expect(wpsSummary({ ...wps, base_material_group: '1.2' })).toBe(
      '135 · 1.2 · 4–20 mm · 180–280 A · 22–30 V · 0,8–1,5 kJ/mm · förvärmning minst 20 °C · interpass högst 250 °C',
    )
  })
})
