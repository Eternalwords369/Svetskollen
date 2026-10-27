// Frödata: ett demoföretag, två användare per roll, två projekt med exempelposter.
// Kör: npm run seed   (läser .env.local; kräver SUPABASE_SERVICE_ROLE_KEY)
import { createClient } from '@supabase/supabase-js'
import { deflateSync } from 'node:zlib'
import { existsSync, readFileSync } from 'node:fs'
import { assertSafeSeedEnvironment } from '../lib/seed-guard'

for (const file of ['.env.local', '.env']) {
  if (!existsSync(file)) continue
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}

const { supabaseUrl: url, serviceRoleKey: key, seedPassword: PASSWORD } = assertSafeSeedEnvironment(process.env)

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
const COMPANY = 'Demo Svets & Smide AB'

async function must<T>(p: PromiseLike<{ data: T; error: unknown }>, what: string): Promise<NonNullable<T>> {
  const { data, error } = await p
  if (error || data == null) throw new Error(`${what}: ${JSON.stringify(error)}`)
  return data as NonNullable<T>
}

// --- Minimal PNG-kodare så att seed inte behöver bildfiler eller beroenden ---
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buf: Buffer) => {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function png(w: number, h: number, pixel: (x: number, y: number) => [number, number, number, number]) {
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0
    for (let x = 0; x < w; x++) raw.set(pixel(x, y), y * (w * 4 + 1) + 1 + x * 4)
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(td))
    return Buffer.concat([len, td, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

// "Foto": stålgrå yta med diagonala slipspår.
const photo = (seed: number) =>
  png(480, 360, (x, y) => {
    const v = 110 + ((x + y * 2 + seed * 37) % 40) + Math.round(30 * Math.sin((x - y) / (18 + seed)))
    return [v, v + 4, v + 10, 255]
  })

// Signatur: en slingrande linje på transparent bakgrund.
const signature = (seed: number) =>
  png(300, 90, (x, y) => {
    const curve = 45 + 22 * Math.sin(x / (14 + seed * 3)) * Math.cos(x / 40)
    return Math.abs(y - curve) < 1.6 ? [23, 25, 28, 255] : [0, 0, 0, 0]
  })

const logo = png(360, 90, (x, y) => {
  const inBar = y > 30 && y < 60 && x > 20 && x < 340
  const notch = (x - 20) % 50 < 8
  return inBar && !notch ? [194, 65, 12, 255] : [0, 0, 0, 0]
})

async function upload(path: string, data: Buffer) {
  const { error } = await db.storage.from('attachments').upload(path, data, { contentType: 'image/png', upsert: true })
  if (error) throw new Error(`Uppladdning ${path}: ${error.message}`)
  return path
}

async function main() {
  const { data: existing } = await db.from('companies').select('id').eq('name', COMPANY).maybeSingle()
  if (existing) {
    console.log(`"${COMPANY}" finns redan – inget att göra. Återställ databasen för att seeda om.`)
    return
  }

  const company = await must(
    db.from('companies').insert({ name: COMPANY, org_number: '556677-8899' }).select('id').single(),
    'Företag',
  )
  const cid = company.id
  await db.from('companies').update({ logo_url: await upload(`${cid}/logo/logo.png`, logo) }).eq('id', cid)

  const people = [
    ['anna.admin@demo.example.com', 'Anna Lindqvist', 'admin'],
    ['erik.admin@demo.example.com', 'Erik Holm', 'admin'],
    ['sara.arbetsledare@demo.example.com', 'Sara Berg', 'supervisor'],
    ['johan.arbetsledare@demo.example.com', 'Johan Ek', 'supervisor'],
    ['mikael.svetsare@demo.example.com', 'Mikael Nyström', 'welder'],
    ['lina.svetsare@demo.example.com', 'Lina Sandberg', 'welder'],
  ] as const
  const ids: Record<string, string> = {}
  for (const [email, full_name, role] of people) {
    const { data, error } = await db.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true })
    if (error || !data.user) throw new Error(`Konto ${email}: ${error?.message}`)
    await must(db.from('users').insert({ id: data.user.id, email, full_name, role, company_id: cid }).select('id').single(), email)
    ids[email.split('@')[0]] = data.user.id
  }
  const anna = ids['anna.admin'], sara = ids['sara.arbetsledare'], johan = ids['johan.arbetsledare']
  const mikael = ids['mikael.svetsare'], lina = ids['lina.svetsare']

  const [p1, p2] = await must(
    db
      .from('projects')
      .insert([
        { company_id: cid, project_number: '26-104', customer_name: 'Nordbygg Entreprenad AB', title: 'Trapphus och räcken, kv. Glödlampan', created_by: anna },
        { company_id: cid, project_number: '26-117', customer_name: 'Mälardalens Lyft AB', title: 'Lyftok 5 t enligt ritning L-220', created_by: sara },
      ])
      .select('id'),
    'Projekt',
  )

  const folder = (p: string) => `${cid}/${p}`
  const sign = async (record_type: string, record_id: string, user_id: string, n: number, signed_at: string) =>
    must(
      db
        .from('signatures')
        .insert({
          company_id: cid,
          record_type,
          record_id,
          user_id,
          signed_at,
          signature_image_url: await upload(`${cid}/signatures/seed-${record_id}-${n}.png`, signature(n)),
        })
        .select('id')
        .single(),
      'Signatur',
    )

  // Material
  const mat = async (project: string, n: number, row: Record<string, unknown>) =>
    must(
      db
        .from('materials')
        .insert({ project_id: project, photo_urls: [await upload(`${folder(project)}/seed-m${n}.png`, photo(n))], ...row })
        .select('id')
        .single(),
      'Material',
    )
  const m1 = await mat(p1.id, 1, {
    supplier: 'Stålcentrum Västerås', delivery_date: '2026-10-05', material_type: 'Plåt', dimension: '8 × 1500 × 3000',
    grade: 'S355J2+N', charge_number: '7731840', certificate_type: '3.1', certificate_number: 'SC-26-55120',
    status: 'approved', created_by: mikael, checked_by: sara, checked_at: '2026-10-05T10:12:00Z',
  })
  await sign('material', m1.id, sara, 1, '2026-10-05T10:12:00Z')
  const m2 = await mat(p1.id, 2, {
    supplier: 'Stålcentrum Västerås', delivery_date: '2026-10-05', material_type: 'VKR-rör', dimension: '60 × 60 × 4',
    grade: 'S355J2H', charge_number: '7729913', certificate_type: '2.2', status: 'deviation', created_by: mikael,
    checked_by: mikael, checked_at: '2026-10-05T10:30:00Z', notes: 'Följesedel anger 3.1, levererat intyg är 2.2.',
  })
  await mat(p2.id, 3, {
    supplier: 'Tibnor Eskilstuna', delivery_date: '2026-10-20', material_type: 'Plattstång', dimension: '20 × 120',
    grade: 'S355J2', charge_number: 'H44120', certificate_type: '3.1', certificate_number: 'TB-889201', created_by: lina,
  })

  // WPS-register. Intervall enligt respektive WPQR; null = ingen kontroll.
  const wpsRows = await must(
    db
      .from('wps')
      .insert([
        {
          reference: 'WPS-135-03', welding_method: '135', base_material_group: '1.2 (S355)', thickness_min_mm: 4, thickness_max_mm: 20,
          current_min_a: 180, current_max_a: 280, voltage_min_v: 22, voltage_max_v: 30, heat_input_min_kj_mm: 0.8, heat_input_max_kj_mm: 1.5,
          interpass_max_c: 250, notes: 'WPQR 26-014. Kälsvets och stumsvets PB/PF, M21 (Ar + 18 % CO₂).',
        },
        {
          reference: 'WPS-136-01', welding_method: '136', base_material_group: '1.2 (S355)', thickness_min_mm: 8, thickness_max_mm: 40,
          current_min_a: 200, current_max_a: 300, voltage_min_v: 24, voltage_max_v: 32, heat_input_min_kj_mm: 1.0, heat_input_max_kj_mm: 2.0,
          interpass_max_c: 250, notes: 'WPQR 26-021. Rörtråd T46 2 P M 1 H5, läge PA/PB.',
        },
        {
          reference: 'WPS-141-01', welding_method: '141', base_material_group: '8.1 (1.4301)', thickness_min_mm: 1, thickness_max_mm: 6,
          current_min_a: 60, current_max_a: 150, voltage_min_v: 9, voltage_max_v: 14, heat_input_min_kj_mm: 0.3, heat_input_max_kj_mm: 1.0,
          interpass_max_c: 150, notes: 'WPQR 25-033. Rostfritt, rotgas Ar.',
        },
        {
          reference: 'WPS-111-02', welding_method: '111', base_material_group: '1.2 (S355)', thickness_min_mm: 6, thickness_max_mm: 30,
          current_min_a: 90, current_max_a: 180, voltage_min_v: 20, voltage_max_v: 28, heat_input_min_kj_mm: 0.8, heat_input_max_kj_mm: 2.0,
          preheat_min_c: 20, interpass_max_c: 250, notes: 'WPQR 24-008. Basisk elektrod E 42 4 B 42 H5, montage på plats.',
        },
      ].map((w) => ({ ...w, company_id: cid, created_by: sara })))
      .select('id, reference'),
    'WPS',
  )
  const wpsByRef = (ref: string) => wpsRows.find((w) => w.reference === ref)!
  const [wps135, wps141, wps111] = ['WPS-135-03', 'WPS-141-01', 'WPS-111-02'].map(wpsByRef)

  // Svetsprotokoll. Sträckenergin räknas av databasen från U, I, båglängdstid och svetslängd.
  const weld = async (project: string, n: number, row: Record<string, unknown>) =>
    must(
      db
        .from('weld_reports')
        .insert({ project_id: project, photo_urls: [await upload(`${folder(project)}/seed-w${n}.png`, photo(n + 3))], ...row })
        .select('id')
        .single(),
      'Svetsprotokoll',
    )
  const w1 = await weld(p1.id, 1, {
    drawing_position: 'R-102 pos 4', wps_reference: wps135.reference, wps_id: wps135.id, welder_id: mikael, welder_certificate: 'EN ISO 9606-1 135 P FW',
    base_material: 'S355J2+N', filler_material: 'G3Si1 Ø1,2', welding_method: '135 MAG', weld_date: '2026-10-08',
    current_a: 230, voltage_v: 26.5, weld_length_mm: 400, arc_time_s: 95, thickness_mm: 8, interpass_c: 180, // ≈ 1,16 kJ/mm
    distortion_mm: 1.5, straightening_min: 10, weld_sequence: 'Från mitten och ut, växelvis sida', clamped: true,
    visual_inspection_result: 'Utan anmärkning, EN ISO 5817 nivå C', status: 'approved', created_by: mikael,
    checked_by: johan, checked_at: '2026-10-09T07:40:00Z',
  })
  await sign('weld_report', w1.id, johan, 2, '2026-10-09T07:40:00Z')
  const w2 = await weld(p1.id, 2, {
    drawing_position: 'R-104 pos 11', wps_reference: wps135.reference, wps_id: wps135.id, welder_id: lina, base_material: 'S355J2H',
    filler_material: 'G3Si1 Ø1,0', welding_method: '135 MAG', weld_date: '2026-10-09',
    // Utanför WPS: 0,8 · 29 · 260 · 90 / 300 000 ≈ 1,81 kJ/mm (WPS tillåter 0,8–1,5).
    current_a: 260, voltage_v: 29, weld_length_mm: 300, arc_time_s: 90, thickness_mm: 4, clamped: false,
    visual_inspection_result: 'Porer i kälsvets, ca 30 mm', status: 'rework', created_by: lina,
    checked_by: sara, checked_at: '2026-10-09T14:05:00Z',
  })
  await weld(p2.id, 3, {
    drawing_position: 'L-220 pos 2', wps_reference: wps111.reference, wps_id: wps111.id, welder_id: lina, welder_certificate: 'EN ISO 9606-1 111 P FW',
    base_material: 'S355J2', filler_material: 'E 42 4 B 42 H5 Ø3,2', welding_method: '111 MMA', weld_date: '2026-10-21',
    visual_inspection_result: 'Utan anmärkning', created_by: lina,
    current_a: 125, voltage_v: 23, weld_length_mm: 250, arc_time_s: 140, thickness_mm: 20, preheat_c: 50, interpass_c: 200, // ≈ 1,29 kJ/mm
  })
  await weld(p2.id, 4, {
    drawing_position: 'L-220 pos 7 (skylt)', wps_reference: wps141.reference, wps_id: wps141.id, welder_id: mikael,
    welder_certificate: 'EN ISO 9606-1 141 T BW 8', base_material: '1.4301', filler_material: 'W 19 9 L Ø1,6', welding_method: '141 TIG',
    weld_date: '2026-10-22', visual_inspection_result: 'Utan anmärkning, anlöpningsfärg betad', created_by: mikael,
    current_a: 95, voltage_v: 11, weld_length_mm: 180, arc_time_s: 120, thickness_mm: 3, interpass_c: 120, // ≈ 0,42 kJ/mm
    distortion_mm: 0.5, clamped: true,
  })

  // Avvikelser: en stängd med full historik, en pågående, en öppen.
  const dev = async (row: Record<string, unknown>) =>
    must(db.from('deviations').insert({ status: 'open', ...row }).select('id').single(), 'Avvikelse')
  const d1 = await dev({
    project_id: p1.id, material_id: m2.id, type: 'documentation', disposition: 'contact_customer', created_by: mikael,
    description: 'Intyg 2.2 levererat för VKR 60×60×4, beställt 3.1 enligt kundens krav.', created_at: '2026-10-05T10:35:00Z',
  })
  await sign('deviation', d1.id, sara, 3, '2026-10-07T09:00:00Z')
  await must(
    db.from('deviations').update({ status: 'resolved', action: 'Kund godkände 2.2 skriftligt 2026-10-06. Nytt 3.1-intyg begärt för kommande leveranser.', responsible_user_id: sara }).eq('id', d1.id).select('id'),
    'Avvikelse åtgärdad',
  )
  await must(db.from('deviations').update({ status: 'closed' }).eq('id', d1.id).select('id'), 'Avvikelse stängd')
  const d2 = await dev({
    project_id: p1.id, weld_report_id: w2.id, type: 'weld', disposition: 'repair', created_by: sara,
    description: 'Porer i kälsvets R-104 pos 11, ca 30 mm.', action: 'Slipa ur och svetsa om, ny visuell kontroll.',
    responsible_user_id: lina, photo_urls: [await upload(`${folder(p1.id)}/seed-d1.png`, photo(9))],
  })
  await must(db.from('deviations').update({ status: 'in_progress' }).eq('id', d2.id).select('id'), 'Avvikelse pågår')
  await dev({
    project_id: p2.id, type: 'dimension', disposition: 'repair', created_by: lina,
    description: 'Hålbild i ok förskjuten 2 mm mot ritning L-220.',
  })

  // Ett slumpat lösenord finns ingen annanstans, så det måste skrivas ut för att gå att logga in.
  const generated = !process.env.SEED_DEMO_PASSWORD?.trim()
  console.log(
    `\nKlart! ${COMPANY} är skapat. ` +
      (generated ? `Slumpat lösenord för alla demokonton: ${PASSWORD}\n` : 'Lösenord enligt SEED_DEMO_PASSWORD.\n'),
  )
  for (const [email, name, role] of people) console.log(`  ${role.padEnd(10)} ${email.padEnd(38)} ${name}`)
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
