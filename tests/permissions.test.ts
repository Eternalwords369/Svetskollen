import { describe, expect, it } from 'vitest'
import {
  canExportPdf,
  canManageProjects,
  canManageUsers,
  canUpdateRecord,
  materialStatusesFor,
  nextDeviationStatuses,
  weldStatusesFor,
} from '@/lib/permissions'
import { admin, supervisor, welder } from './fixtures'

describe('roller', () => {
  it('admin och arbetsledare hanterar projekt och PDF, svetsare inte', () => {
    expect([admin, supervisor, welder].map((u) => canManageProjects(u.role))).toEqual([true, true, false])
    expect([admin, supervisor, welder].map((u) => canExportPdf(u.role))).toEqual([true, true, false])
  })

  it('bara admin hanterar användare', () => {
    expect([admin, supervisor, welder].map((u) => canManageUsers(u.role))).toEqual([true, false, false])
  })

  it('svetsare kan inte godkänna', () => {
    expect(materialStatusesFor('welder')).not.toContain('approved')
    expect(weldStatusesFor('welder')).not.toContain('approved')
    expect(weldStatusesFor('supervisor')).toContain('approved')
  })
})

describe('avvikelsestatus', () => {
  it('går bara framåt', () => {
    expect(nextDeviationStatuses('in_progress', 'supervisor')).toEqual(['resolved', 'closed'])
    expect(nextDeviationStatuses('closed', 'admin')).toEqual([])
  })

  it('svetsare kan inte stänga', () => {
    expect(nextDeviationStatuses('resolved', 'welder')).toEqual([])
    expect(nextDeviationStatuses('open', 'welder')).toEqual(['in_progress', 'resolved'])
  })
})

describe('uppdatering av poster', () => {
  const own = { created_by: welder.id, status: 'pending' }
  it('svetsare ändrar bara egna obehandlade poster', () => {
    expect(canUpdateRecord(welder, own, 'inspection')).toBe(true)
    expect(canUpdateRecord(welder, { ...own, status: 'approved' }, 'inspection')).toBe(false)
    expect(canUpdateRecord(welder, { ...own, created_by: admin.id }, 'inspection')).toBe(false)
    expect(canUpdateRecord(supervisor, { ...own, status: 'approved' }, 'inspection')).toBe(true)
  })

  it('ansvarig får driva avvikelse', () => {
    const d = { created_by: admin.id, status: 'in_progress', responsible_user_id: welder.id }
    expect(canUpdateRecord(welder, d, 'deviation')).toBe(true)
    expect(canUpdateRecord(welder, { ...d, responsible_user_id: null }, 'deviation')).toBe(false)
  })
})
