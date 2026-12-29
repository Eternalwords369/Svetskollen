import { beforeEach, describe, expect, it, vi } from 'vitest'
import { company, companyId, material, project, projectId, signatures, supervisor, weldReport, wps } from './fixtures'

vi.mock('server-only', () => ({}))

const { DataLoadError, IN_FILTER_CHUNK, getProjectBundle } = await import('@/lib/data')

type Row = Record<string, unknown>

type FakeOptions = {
  failTable?: string
  failProject?: boolean
  maxRows?: number
  missingCompany?: boolean
  inCalls?: { table: string; column: string; ids: string[] }[]
}

function createFakeDb(tables: Record<string, Row[]>, opts: FakeOptions = {}) {
  return {
    from(table: string) {
      const state = {
        filters: [] as Array<['eq', string, unknown] | ['in', string, unknown[]]>,
        count: false,
        from: 0,
        to: Number.POSITIVE_INFINITY,
        mode: 'many' as 'many' | 'single' | 'maybe',
      }

      const execute = () => {
        if (opts.failTable === table || (opts.failProject && table === 'projects')) {
          return { data: null, error: { message: 'query failed' }, count: null }
        }
        let rows = [...(tables[table] ?? [])]
        for (const filter of state.filters) {
          if (filter[0] === 'eq') rows = rows.filter((r) => r[filter[1]] === filter[2])
          else rows = rows.filter((r) => filter[2].includes(r[filter[1]]))
        }
        const total = rows.length
        const maxRows = opts.maxRows ?? Number.POSITIVE_INFINITY
        const sliced = rows.slice(state.from, Math.min(state.to + 1, state.from + maxRows))
        if (state.mode === 'maybe') return { data: sliced[0] ?? null, error: null, count: total }
        if (state.mode === 'single') {
          if (opts.missingCompany && table === 'companies') return { data: null, error: { message: 'missing' }, count: 0 }
          return sliced[0]
            ? { data: sliced[0], error: null, count: 1 }
            : { data: null, error: { message: 'missing' }, count: 0 }
        }
        return { data: sliced, error: null, count: state.count ? total : null }
      }

      const builder = {
        select(_columns: string, options?: { count?: string }) {
          if (options?.count) state.count = true
          return builder
        },
        eq(column: string, value: unknown) {
          state.filters.push(['eq', column, value])
          return builder
        },
        in(column: string, values: unknown[]) {
          opts.inCalls?.push({ table, column, ids: values as string[] })
          state.filters.push(['in', column, values])
          return builder
        },
        order() {
          return builder
        },
        range(from: number, to: number) {
          state.from = from
          state.to = to
          return builder
        },
        maybeSingle: async () => {
          state.mode = 'maybe'
          return execute()
        },
        single: async () => {
          state.mode = 'single'
          return execute()
        },
        then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
          return Promise.resolve(execute()).then(resolve, reject)
        },
      }
      return builder
    },
  }
}

const tables = {
  projects: [project as unknown as Row],
  companies: [company as unknown as Row],
  materials: [material as unknown as Row],
  weld_reports: [{ ...weldReport, wps_id: wps.id } as unknown as Row],
  deviations: [] as Row[],
  hot_work_permits: [] as Row[],
  users: [supervisor as unknown as Row],
  signatures: signatures as unknown as Row[],
  wps: [wps as unknown as Row],
}

describe('getProjectBundle', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('returnerar null när projektet saknas', async () => {
    const db = createFakeDb({ ...tables, projects: [] })
    await expect(getProjectBundle(db as never, projectId)).resolves.toBeNull()
  })

  it('kastar när en fråga misslyckas i stället för att lämna tomma listor', async () => {
    const db = createFakeDb(tables, { failTable: 'materials' })
    await expect(getProjectBundle(db as never, projectId)).rejects.toBeInstanceOf(DataLoadError)
  })

  it('kastar när projektfrågan misslyckas i stället för att ge 404', async () => {
    const db = createFakeDb(tables, { failProject: true })
    await expect(getProjectBundle(db as never, projectId)).rejects.toBeInstanceOf(DataLoadError)
  })

  it('kastar när företaget inte kan läsas', async () => {
    const db = createFakeDb(tables, { missingCompany: true })
    await expect(getProjectBundle(db as never, projectId)).rejects.toBeInstanceOf(DataLoadError)
  })

  it('hämtar alla rader även när API:t returnerar färre än sidstorleken', async () => {
    const materials = Array.from({ length: 5 }, (_, i) => ({
      ...material,
      id: `0000000a-0000-4000-8000-0000000000e${i}`,
    }))
    const db = createFakeDb({ ...tables, materials: materials as unknown as Row[], signatures: [] }, { maxRows: 2 })
    const bundle = await getProjectBundle(db as never, projectId)
    expect(bundle?.materials).toHaveLength(5)
  })

  it('delar upp stora id-listor så att .in()-filtret inte blir för långt', async () => {
    const inCalls: { table: string; column: string; ids: string[] }[] = []
    const materials = Array.from({ length: IN_FILTER_CHUNK + 15 }, (_, i) => ({
      ...material,
      id: `0000000a-0000-4000-8000-${String(i).padStart(12, '0')}`,
    }))
    const signatureRows = materials.map((m, i) => ({
      ...signatures[0],
      id: `0000000a-0000-4000-8000-${String(i + 200).padStart(12, '0')}`,
      record_id: m.id,
      record_type: 'material',
    }))
    const db = createFakeDb(
      {
        ...tables,
        materials: materials as unknown as Row[],
        weld_reports: [],
        signatures: signatureRows as unknown as Row[],
        wps: [],
      },
      { inCalls },
    )
    const bundle = await getProjectBundle(db as never, projectId)
    expect(bundle?.signatures).toHaveLength(materials.length)
    const signatureIns = inCalls.filter((c) => c.table === 'signatures')
    expect(signatureIns.length).toBeGreaterThan(1)
    expect(signatureIns.every((c) => c.ids.length <= IN_FILTER_CHUNK)).toBe(true)
    expect(signatureIns.flatMap((c) => c.ids).sort()).toEqual(materials.map((m) => m.id).sort())
  })

  it('behåller tomma valfria listor när frågorna lyckas', async () => {
    const db = createFakeDb({
      ...tables,
      materials: [],
      weld_reports: [],
      deviations: [],
      hot_work_permits: [],
      signatures: [],
      wps: [],
    })
    const bundle = await getProjectBundle(db as never, projectId)
    expect(bundle).toMatchObject({
      company: { id: companyId, name: company.name },
      materials: [],
      weldReports: [],
      signatures: [],
      wps: [],
    })
  })
})
