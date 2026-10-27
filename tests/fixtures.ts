import type { AppUser, Company, Deviation, Material, Project, Signature, WeldReport, Wps } from '@/lib/types'

export const companyId = '0000000a-0000-4000-8000-000000000000'
export const projectId = '0000000a-0000-4000-8000-00000000000a'

export const company: Company = { id: companyId, name: 'Demo Svets AB', org_number: '556000-0000', logo_url: null }

export const users: AppUser[] = [
  { id: '00000000-0000-4000-8000-0000000000a1', email: 'a@x.se', full_name: 'Anna Admin', role: 'admin', company_id: companyId },
  { id: '00000000-0000-4000-8000-0000000000a2', email: 's@x.se', full_name: 'Sven Arbetsledare', role: 'supervisor', company_id: companyId },
  { id: '00000000-0000-4000-8000-0000000000a3', email: 'w@x.se', full_name: 'Wilma Svetsare', role: 'welder', company_id: companyId },
]
export const [admin, supervisor, welder] = users

export const project: Project = {
  id: projectId,
  company_id: companyId,
  project_number: '24-118',
  customer_name: 'Bygg AB',
  title: 'Trapphus',
  status: 'active',
  created_by: admin.id,
  created_at: '2026-10-01T08:00:00Z',
}

export const material: Material = {
  id: '0000000a-0000-4000-8000-0000000000e1',
  project_id: projectId,
  supplier: 'Stål AB',
  delivery_date: '2026-10-02',
  material_type: 'Plåt',
  dimension: '10x2000x6000',
  grade: 'S355J2',
  charge_number: 'C123',
  certificate_type: '3.1',
  certificate_number: 'CERT-9',
  photo_urls: [`${companyId}/${projectId}/m1.jpg`],
  status: 'approved',
  checked_by: supervisor.id,
  checked_at: '2026-10-02T10:00:00Z',
  notes: null,
  created_by: welder.id,
  created_at: '2026-10-02T09:00:00Z',
}

export const weldReport: WeldReport = {
  id: '0000000a-0000-4000-8000-0000000000f1',
  project_id: projectId,
  drawing_position: 'R-102 pos 4',
  wps_reference: 'WPS-135-01',
  welder_id: welder.id,
  welder_certificate: 'EN ISO 9606-1',
  base_material: 'S355J2',
  filler_material: 'G3Si1',
  welding_method: '135 MAG',
  weld_date: '2026-10-03',
  visual_inspection_result: 'Utan anmärkning',
  wps_id: null,
  current_a: null,
  voltage_v: null,
  weld_length_mm: null,
  arc_time_s: null,
  thickness_mm: null,
  preheat_c: null,
  interpass_c: null,
  heat_input_kj_mm: null,
  distortion_mm: null,
  straightening_min: null,
  weld_sequence: null,
  clamped: null,
  photo_urls: [],
  status: 'pending',
  checked_by: null,
  checked_at: null,
  notes: null,
  created_by: welder.id,
  created_at: '2026-10-03T09:00:00Z',
}

export const wps: Wps = {
  id: '0000000a-0000-4000-8000-0000000000b9',
  company_id: companyId,
  reference: 'WPS-135-03',
  welding_method: '135',
  base_material_group: '1.2',
  thickness_min_mm: 4,
  thickness_max_mm: 20,
  current_min_a: 180,
  current_max_a: 280,
  voltage_min_v: 22,
  voltage_max_v: 30,
  heat_input_min_kj_mm: 0.8,
  heat_input_max_kj_mm: 1.5,
  preheat_min_c: null,
  interpass_max_c: 250,
  notes: null,
  active: true,
  created_by: supervisor.id,
  created_at: '2026-10-01T08:00:00Z',
}

// Svets med processdata utanför WPS:en (sträckenergi 1,81 kJ/mm).
export const weldReportOutside: WeldReport = {
  ...weldReport,
  id: '0000000a-0000-4000-8000-0000000000f2',
  drawing_position: 'R-104 pos 11',
  wps_reference: wps.reference,
  wps_id: wps.id,
  status: 'approved',
  checked_by: supervisor.id,
  checked_at: '2026-10-10T07:00:00Z',
  current_a: 260,
  voltage_v: 29,
  weld_length_mm: 300,
  arc_time_s: 90,
  thickness_mm: 8,
  heat_input_kj_mm: 1.81,
}

export const deviation: Deviation = {
  id: '0000000a-0000-4000-8000-0000000000d1',
  project_id: projectId,
  material_id: material.id,
  weld_report_id: null,
  type: 'material',
  description: 'Fel charge på certifikat',
  photo_urls: [],
  disposition: 'contact_customer',
  action: 'Nytt certifikat',
  responsible_user_id: supervisor.id,
  status: 'resolved',
  resolved_at: '2026-10-04T12:00:00Z',
  created_by: welder.id,
  created_at: '2026-10-04T08:00:00Z',
}

export const signatures: Signature[] = [
  {
    id: '0000000a-0000-4000-8000-0000000000c1',
    record_type: 'deviation',
    record_id: deviation.id,
    user_id: supervisor.id,
    signed_at: '2026-10-04T12:00:00Z',
    signature_image_url: `${companyId}/signatures/s1.png`,
  },
]
