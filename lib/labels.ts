import type { DeviationStatus, Disposition, MaterialStatus, ProjectStatus, Role, WeldStatus } from './types'

export const roleLabel: Record<Role, string> = {
  admin: 'Admin',
  supervisor: 'Arbetsledare',
  welder: 'Svetsare',
}

export const projectStatusLabel: Record<ProjectStatus, string> = {
  active: 'Aktivt',
  completed: 'Avslutat',
  archived: 'Arkiverat',
}

export const statusLabel: Record<MaterialStatus | WeldStatus | DeviationStatus, string> = {
  pending: 'Väntar på granskning',
  approved: 'Godkänd',
  rework: 'Omarbetning',
  deviation: 'Avvikelse',
  open: 'Öppen',
  in_progress: 'Pågår',
  resolved: 'Åtgärdad',
  closed: 'Stängd',
}

export const dispositionLabel: Record<Disposition, string> = {
  accept: 'Godta som den är',
  repair: 'Reparera',
  scrap: 'Kassera',
  contact_customer: 'Kontakta kund',
}

export const deviationTypeLabel: Record<string, string> = {
  material: 'Material',
  weld: 'Svets',
  dimension: 'Mått',
  documentation: 'Dokumentation',
  other: 'Övrigt',
}

export const certificateTypeLabel: Record<string, string> = {
  '2.1': '2.1 – Överensstämmelseintyg',
  '2.2': '2.2 – Provningsrapport',
  '3.1': '3.1 – Kontrollintyg',
  '3.2': '3.2 – Kontrollintyg (tredje part)',
}

// Förslag i fältet svetsmetod (ISO 4063).
export const WELD_METHODS = ['111 MMA', '135 MAG', '136 MAG rörtråd', '138 MAG metallpulvertråd', '141 TIG', '131 MIG', '121 Pulverbåge']

export function formatDate(value: string | null | undefined) {
  if (!value) return '–'
  return new Date(value).toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) return '–'
  return new Date(value).toLocaleString('sv-SE', {
    timeZone: 'Europe/Stockholm',
    dateStyle: 'short',
    timeStyle: 'short',
  })
}
