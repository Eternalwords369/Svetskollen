import { randomBytes } from 'node:crypto'

const FORBIDDEN_DEFAULT_PASSWORDS = new Set([
  'svetskollen-demo-2026',
  'password',
  'password123',
  'admin123',
  'changeme',
])

export interface SeedEnvironmentConfig {
  supabaseUrl: string
  serviceRoleKey: string
  seedPassword: string
}

/**
 * Säkerhetsspärr som förhindrar att seed-skriptet körs mot produktion
 * eller med svaga/hårdkodade standardlösenord.
 */
export function assertSafeSeedEnvironment(
  env: Record<string, string | undefined> = process.env,
): SeedEnvironmentConfig {
  const nodeEnv = (env.NODE_ENV ?? '').toLowerCase()
  const vercelEnv = (env.VERCEL_ENV ?? '').toLowerCase()
  const appEnv = (env.APP_ENV ?? '').toLowerCase()

  if (nodeEnv === 'production' || vercelEnv === 'production' || appEnv === 'production') {
    throw new Error('SÄKERHETSSPÄRR: Seed-skriptet får aldrig köras i produktionsmiljö.')
  }

  if (env.ALLOW_LOCAL_SEED !== 'true') {
    throw new Error(
      'SÄKERHETSSPÄRR: Sätt ALLOW_LOCAL_SEED=true i .env.local för att bekräfta att detta är en isolerad dev/test-databas.',
    )
  }

  const supabaseUrl = (env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim()
  const serviceRoleKey = (env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim()

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Sätt NEXT_PUBLIC_SUPABASE_URL och SUPABASE_SERVICE_ROLE_KEY i .env.local')
  }

  if (/prod|production/i.test(supabaseUrl) && env.ALLOW_SEED_NON_LOCAL_URL !== 'true') {
    throw new Error('SÄKERHETSSPÄRR: SUPABASE_URL ser ut att peka på en produktionsinstans.')
  }

  const rawPassword = (env.SEED_DEMO_PASSWORD ?? '').trim()
  if (!rawPassword) {
    if (env.SEED_GENERATE_RANDOM_PASSWORD === 'true') {
      return {
        supabaseUrl,
        serviceRoleKey,
        seedPassword: `Svets-${randomBytes(18).toString('base64url')}!9`,
      }
    }
    throw new Error(
      'SÄKERHETSSPÄRR: Sätt SEED_DEMO_PASSWORD (minst 16 tecken) eller SEED_GENERATE_RANDOM_PASSWORD=true i .env.local. Hårdkodade lösenord är inte tillåtna.',
    )
  }

  if (rawPassword.length < 16) {
    throw new Error('SÄKERHETSSPÄRR: SEED_DEMO_PASSWORD måste vara minst 16 tecken långt.')
  }

  if (FORBIDDEN_DEFAULT_PASSWORDS.has(rawPassword.toLowerCase())) {
    throw new Error('SÄKERHETSSPÄRR: SEED_DEMO_PASSWORD får inte använda ett känt standardlösenord.')
  }

  return {
    supabaseUrl,
    serviceRoleKey,
    seedPassword: rawPassword,
  }
}
