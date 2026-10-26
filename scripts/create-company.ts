// Lägger in en ny kund: företaget och dess första admin. Admin lägger sedan själv till personalen i appen.
// Kör: npm run create-company -- --company "Smide AB" --org 556677-8899 --name "Anna Admin" --email anna@smide.se
// Läser .env.local; kräver NEXT_PUBLIC_SUPABASE_URL och SUPABASE_SERVICE_ROLE_KEY för rätt miljö.
import { createClient } from '@supabase/supabase-js'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { z } from 'zod'

for (const file of ['.env.local', '.env']) {
  if (!existsSync(file)) continue
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}

const { values } = parseArgs({
  options: {
    company: { type: 'string' },
    org: { type: 'string' },
    name: { type: 'string' },
    email: { type: 'string' },
  },
})

const input = z
  .object({
    company: z.string({ error: 'Ange --company "Företagsnamn"' }).trim().min(1, 'Ange --company "Företagsnamn"'),
    org: z
      .string()
      .trim()
      .regex(/^\d{6}-?\d{4}$/, 'Organisationsnummer ska vara på formen 556677-8899')
      .optional(),
    name: z
      .string({ error: 'Ange --name "Förnamn Efternamn" för första admin' })
      .trim()
      .min(1, 'Ange --name "Förnamn Efternamn" för första admin'),
    email: z.email({ error: 'Ange --email med en giltig e-postadress' }),
  })
  .safeParse(values)

if (!input.success) {
  for (const issue of input.error.issues) console.error(`✗ ${issue.message}`)
  process.exit(1)
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) {
  console.error('✗ Sätt NEXT_PUBLIC_SUPABASE_URL och SUPABASE_SERVICE_ROLE_KEY för miljön kunden ska ligga i')
  process.exit(1)
}

const { company, org, name, email } = input.data
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
// Tillfälligt lösenord som lämnas över personligen; admin byter det under Mitt konto.
const password = `Svets-${randomBytes(9).toString('base64url')}`

async function main() {
  const orgNumber = org ? (org.includes('-') ? org : `${org.slice(0, 6)}-${org.slice(6)}`) : null
  if (orgNumber) {
    const { data: dup } = await db.from('companies').select('id, name').eq('org_number', orgNumber).maybeSingle()
    if (dup) throw new Error(`Organisationsnumret finns redan: ${dup.name} (${dup.id})`)
  }

  const { data: row, error } = await db.from('companies').insert({ name: company, org_number: orgNumber }).select('id').single()
  if (error || !row) throw new Error(`Företaget kunde inte skapas: ${error?.message}`)

  // Ångra allt om kontot inte går att skapa, så att inga halva kunder blir kvar.
  const { data: auth, error: authError } = await db.auth.admin.createUser({ email, password, email_confirm: true })
  if (authError || !auth.user) {
    await db.from('companies').delete().eq('id', row.id)
    throw new Error(`Kontot kunde inte skapas: ${authError?.message}`)
  }
  const { error: profileError } = await db
    .from('users')
    .insert({ id: auth.user.id, email, full_name: name, role: 'admin', company_id: row.id })
  if (profileError) {
    await db.auth.admin.deleteUser(auth.user.id)
    await db.from('companies').delete().eq('id', row.id)
    throw new Error(`Profilen kunde inte skapas: ${profileError.message}`)
  }

  console.log(`
✓ ${company} är upplagt (${row.id})

  Admin:     ${name} <${email}>
  Lösenord:  ${password}

Lämna över lösenordet personligen. Det visas inte igen.
Admin loggar in, byter lösenord under Mitt konto och lägger till sin personal under Inställningar.
`)
}

main().catch((e) => {
  console.error(`✗ ${e instanceof Error ? e.message : e}`)
  process.exit(1)
})
