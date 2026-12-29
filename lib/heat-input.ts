// Sträckenergi enligt EN 1011-1 och kontroll mot WPS. Rena funktioner – delas av
// formulär (live), server actions, PDF och tester. Databasen räknar samma formel
// (weld_k_factor/weld_heat_input i migrationen) och har sista ordet.
import type { Wps } from './types'

// ISO 4063-kod ur fritext: "135 MAG" → "135".
export function methodCode(method: string | null | undefined) {
  return method?.match(/^\s*(\d+)/)?.[1] ?? null
}

// Termisk verkningsgrad k enligt EN 1011-1. Okänd metod ger null (ingen beräkning).
export function kFactor(method: string | null | undefined): number | null {
  const code = methodCode(method)
  if (!code) return null
  if (code === '121') return 1.0
  if (['111', '114', '131', '135', '136', '138'].includes(code)) return 0.8
  if (code === '141' || /^15\d?$/.test(code)) return 0.6
  return null
}

export type ProcessInput = {
  welding_method: string | null
  voltage_v: number | null
  current_a: number | null
  arc_time_s: number | null
  weld_length_mm: number | null
}

// Q [kJ/mm] = k · U · I · t / (L · 1000), t = båglängdstid i s, L = svetslängd i mm.
// Saknas protokollets metodkod används WPS:ens.
export function heatInput(p: ProcessInput, wpsMethod?: string | null): number | null {
  const k = kFactor(p.welding_method) ?? kFactor(wpsMethod)
  const { voltage_v: u, current_a: i, arc_time_s: t, weld_length_mm: l } = p
  if (k == null || u == null || i == null || t == null || l == null || l <= 0) return null
  return Math.round(((k * u * i * t) / (l * 1000)) * 1000) / 1000
}

export const formatNumber = (v: number, decimals = 2) =>
  v.toLocaleString('sv-SE', { maximumFractionDigits: decimals, useGrouping: false })

export type WpsCheckInput = ProcessInput & {
  heat_input_kj_mm: number | null
  thickness_mm: number | null
  preheat_c: number | null
  interpass_c: number | null
}

export type WpsLimits = Pick<
  Wps,
  | 'welding_method'
  | 'thickness_min_mm'
  | 'thickness_max_mm'
  | 'current_min_a'
  | 'current_max_a'
  | 'voltage_min_v'
  | 'voltage_max_v'
  | 'heat_input_min_kj_mm'
  | 'heat_input_max_kj_mm'
  | 'preheat_min_c'
  | 'interpass_max_c'
>

const range = (min: number | null, max: number | null, unit: string) =>
  min != null && max != null
    ? `${formatNumber(min)}–${formatNumber(max)}${unit}`
    : min != null
      ? `minst ${formatNumber(min)}${unit}`
      : `högst ${formatNumber(max!)}${unit}`

// Avvikande parametrar som läsbara rader. Gränserna är inkluderande;
// null i protokollet eller i WPS:en betyder ingen kontroll.
export function checkAgainstWps(report: WpsCheckInput, wps: WpsLimits): string[] {
  const out: string[] = []
  const check = (label: string, value: number | null, min: number | null, max: number | null, unit: string, decimals = 2) => {
    if (value == null || (min == null && max == null)) return
    if ((min != null && value < min) || (max != null && value > max))
      out.push(`${label} ${formatNumber(value, decimals)}${unit}, WPS tillåter ${range(min, max, unit)}`)
  }

  const code = methodCode(report.welding_method)
  if (code && code !== wps.welding_method) out.push(`Svetsmetod ${code}, WPS gäller ${wps.welding_method}`)
  // Tre decimaler: 0,796 ska inte visas som 0,8 när gränsen är 0,8.
  check('Sträckenergi', report.heat_input_kj_mm, wps.heat_input_min_kj_mm, wps.heat_input_max_kj_mm, ' kJ/mm', 3)
  check('Ström', report.current_a, wps.current_min_a, wps.current_max_a, ' A', 1)
  check('Spänning', report.voltage_v, wps.voltage_min_v, wps.voltage_max_v, ' V', 1)
  check('Godstjocklek', report.thickness_mm, wps.thickness_min_mm, wps.thickness_max_mm, ' mm', 1)
  check('Förvärmning', report.preheat_c, wps.preheat_min_c, null, ' °C', 0)
  check('Interpasstemperatur', report.interpass_c, null, wps.interpass_max_c, ' °C', 0)
  return out
}

const PROCESS_VALUES = ['current_a', 'voltage_v', 'heat_input_kj_mm', 'thickness_mm', 'preheat_c', 'interpass_c'] as const

// Bedömning mot WPS. null = ingen WPS kopplad, eller varken processdata eller metod att bedöma.
// Metodavvikelse visas även när alla numeriska värden saknas. Utan värden och utan avvikelse
// påstås protokollet inte ligga inom WPS:en.
export function wpsVerdict(report: WpsCheckInput, wps: WpsLimits | null | undefined) {
  if (!wps) return null
  const deviations = checkAgainstWps(report, wps)
  const hasProcess = PROCESS_VALUES.some((k) => report[k] != null)
  if (!hasProcess && deviations.length === 0) return null
  return { within: deviations.length === 0, deviations }
}

// Kort sammanfattning av en WPS, t.ex. "135 · 180–280 A · 0,8–1,5 kJ/mm".
export function wpsSummary(wps: WpsLimits & { base_material_group?: string | null }) {
  const parts = [wps.welding_method, wps.base_material_group ?? null]
  const pair = (min: number | null, max: number | null, unit: string) =>
    min == null && max == null ? null : range(min, max, unit)
  parts.push(
    pair(wps.thickness_min_mm, wps.thickness_max_mm, ' mm'),
    pair(wps.current_min_a, wps.current_max_a, ' A'),
    pair(wps.voltage_min_v, wps.voltage_max_v, ' V'),
    pair(wps.heat_input_min_kj_mm, wps.heat_input_max_kj_mm, ' kJ/mm'),
    wps.preheat_min_c != null ? `förvärmning ${range(wps.preheat_min_c, null, ' °C')}` : null,
    wps.interpass_max_c != null ? `interpass ${range(null, wps.interpass_max_c, ' °C')}` : null,
  )
  return parts.filter(Boolean).join(' · ')
}

// Processrader för visning (projektsida och PDF). Tomma värden utelämnas.
export function processRows(report: WpsCheckInput, wps: WpsLimits | null | undefined): [string, string][] {
  const rows: [string, string][] = []
  const add = (label: string, v: number | null, unit: string, decimals = 1) => {
    if (v != null) rows.push([label, `${formatNumber(v, decimals)}${unit}`])
  }
  add('Ström', report.current_a, ' A')
  add('Spänning', report.voltage_v, ' V')
  add('Sträckenergi', report.heat_input_kj_mm, ' kJ/mm', 3)
  add('Godstjocklek', report.thickness_mm, ' mm')
  add('Förvärmning', report.preheat_c, ' °C', 0)
  add('Interpass', report.interpass_c, ' °C', 0)
  const verdict = wpsVerdict(report, wps)
  if (verdict) rows.push(['Inom WPS', verdict.within ? 'Ja' : `Nej – ${verdict.deviations.join('; ')}`])
  return rows
}
