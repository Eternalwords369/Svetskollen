export const ROLES = ['admin', 'supervisor', 'welder'] as const
export const PROJECT_STATUSES = ['active', 'completed', 'archived'] as const
export const MATERIAL_STATUSES = ['pending', 'approved', 'deviation'] as const
export const WELD_STATUSES = ['pending', 'approved', 'rework', 'deviation'] as const
export const DEVIATION_STATUSES = ['open', 'in_progress', 'resolved', 'closed'] as const
export const DISPOSITIONS = ['accept', 'repair', 'scrap', 'contact_customer'] as const
export const CERTIFICATE_TYPES = ['2.1', '2.2', '3.1', '3.2'] as const
export const DEVIATION_TYPES = ['material', 'weld', 'dimension', 'documentation', 'other'] as const

export type Role = (typeof ROLES)[number]
export type ProjectStatus = (typeof PROJECT_STATUSES)[number]
export type MaterialStatus = (typeof MATERIAL_STATUSES)[number]
export type WeldStatus = (typeof WELD_STATUSES)[number]
export type DeviationStatus = (typeof DEVIATION_STATUSES)[number]
export type Disposition = (typeof DISPOSITIONS)[number]
export type RecordType = 'material' | 'weld_report' | 'deviation'

export type Company = { id: string; name: string; org_number: string | null; logo_url: string | null }

export type AppUser = {
  id: string
  email: string
  full_name: string
  role: Role
  company_id: string
}

export type Project = {
  id: string
  company_id: string
  project_number: string
  customer_name: string
  title: string
  status: ProjectStatus
  created_by: string | null
  created_at: string
}

export type Material = {
  id: string
  project_id: string
  supplier: string
  delivery_date: string
  material_type: string
  dimension: string | null
  grade: string
  charge_number: string
  certificate_type: string
  certificate_number: string | null
  photo_urls: string[]
  status: MaterialStatus
  checked_by: string | null
  checked_at: string | null
  notes: string | null
  created_by: string | null
  created_at: string
}

export type WeldReport = {
  id: string
  project_id: string
  drawing_position: string
  wps_reference: string
  welder_id: string
  welder_certificate: string | null
  base_material: string | null
  filler_material: string | null
  welding_method: string
  weld_date: string
  visual_inspection_result: string
  wps_id: string | null
  current_a: number | null
  voltage_v: number | null
  weld_length_mm: number | null
  arc_time_s: number | null
  thickness_mm: number | null
  preheat_c: number | null
  interpass_c: number | null
  heat_input_kj_mm: number | null
  distortion_mm: number | null
  straightening_min: number | null
  weld_sequence: string | null
  clamped: boolean | null
  photo_urls: string[]
  status: WeldStatus
  checked_by: string | null
  checked_at: string | null
  notes: string | null
  created_by: string | null
  created_at: string
}

export type Wps = {
  id: string
  company_id: string
  reference: string
  welding_method: string // ISO 4063-kod, t.ex. "135"
  base_material_group: string | null
  thickness_min_mm: number | null
  thickness_max_mm: number | null
  current_min_a: number | null
  current_max_a: number | null
  voltage_min_v: number | null
  voltage_max_v: number | null
  heat_input_min_kj_mm: number | null
  heat_input_max_kj_mm: number | null
  preheat_min_c: number | null
  interpass_max_c: number | null
  notes: string | null
  active: boolean
  created_by: string | null
  created_at: string
}

export type Deviation = {
  id: string
  project_id: string
  material_id: string | null
  weld_report_id: string | null
  type: string
  description: string
  photo_urls: string[]
  disposition: Disposition
  action: string | null
  responsible_user_id: string | null
  status: DeviationStatus
  resolved_at: string | null
  created_by: string | null
  created_at: string
}

export type Signature = {
  id: string
  record_type: RecordType
  record_id: string
  user_id: string
  signed_at: string
  signature_image_url: string
}

export type ActionResult =
  | { ok: true; id?: string; warnings?: string[] }
  | { ok: false; message: string; errors?: Record<string, string> }
