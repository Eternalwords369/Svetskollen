// Gör användarinmatning säker att använda i ilike/or-filter mot PostgREST.
export function likePattern(input: string) {
  const cleaned = input.trim().replace(/[,()"]/g, ' ').replace(/[\\%_]/g, (c) => `\\${c}`)
  return `%${cleaned}%`
}

export const param = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || ''

export const isIsoDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v)
