// Speglar reglerna i databasen (RLS + triggers) så att UI och server actions
// kan ge tydliga fel innan databasen säger nej. Databasen är sista instans.
import { DEVIATION_STATUSES, type DeviationStatus, type MaterialStatus, type Role, type WeldStatus } from './types'

export const isManager = (role: Role) => role === 'admin' || role === 'supervisor'

export const canManageProjects = isManager
export const canExportPdf = isManager
export const canReview = isManager
export const canCreateHotWorkPermit = isManager
export const canRevokeHotWorkPermit = isManager
export const canManageWps = isManager
export const canManageUsers = (role: Role) => role === 'admin'

export function materialStatusesFor(role: Role): MaterialStatus[] {
  return isManager(role) ? ['pending', 'approved', 'deviation'] : ['pending', 'deviation']
}

export function weldStatusesFor(role: Role): WeldStatus[] {
  return isManager(role) ? ['pending', 'approved', 'rework', 'deviation'] : ['pending', 'deviation']
}

// Status som kräver signatur när den sätts.
export const requiresSignature = (status: string) => ['approved', 'resolved', 'closed'].includes(status)

// Avvikelser går bara framåt; endast arbetsledare/admin stänger.
export function nextDeviationStatuses(current: DeviationStatus, role: Role): DeviationStatus[] {
  const after = DEVIATION_STATUSES.slice(DEVIATION_STATUSES.indexOf(current) + 1)
  return after.filter((s) => s !== 'closed' || isManager(role))
}

type EditableRecord = { created_by: string | null; status: string; responsible_user_id?: string | null }

// Får användaren ändra status på posten? Samma villkor som RLS-policyerna för update.
export function canUpdateRecord(user: { id: string; role: Role }, record: EditableRecord, kind: 'inspection' | 'deviation') {
  if (isManager(user.role)) return true
  if (kind === 'deviation') {
    return record.responsible_user_id === user.id || (record.created_by === user.id && record.status === 'open')
  }
  return record.created_by === user.id && record.status === 'pending'
}
