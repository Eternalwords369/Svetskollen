import Link from 'next/link'
import type { Metadata } from 'next'
import { requireUser } from '@/lib/auth'
import { wpsSummary } from '@/lib/heat-input'
import { createClient } from '@/lib/supabase/server'
import type { Wps } from '@/lib/types'
import { WpsForm } from '@/components/forms/WpsForm'
import { SettingsTabs } from '@/components/SettingsTabs'
import { Card, Empty, PageHeader } from '@/components/ui'

export const metadata: Metadata = { title: 'WPS-register' }

export default async function WpsPage() {
  const user = await requireUser(['admin', 'supervisor'])
  const db = await createClient()
  const { data } = await db.from('wps').select('*').order('active', { ascending: false }).order('reference')
  const list = (data ?? []) as Wps[]

  return (
    <div className="space-y-8">
      <div>
        <PageHeader title="Inställningar" />
        <SettingsTabs active="/settings/wps" role={user.role} />
      </div>

      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold">WPS-register ({list.length})</h2>
          <p className="text-sm text-muted">
            Svetsprotokoll som kopplas till en WPS kontrolleras mot intervallen. Avvikelser visas som varning, sparningen stoppas inte.
          </p>
        </div>
        {list.length ? (
          <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
            {list.map((w) => (
              <li key={w.id}>
                <Link href={`/settings/wps/${w.id}`} className="flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-canvas">
                  <div className="min-w-0">
                    <p className="font-medium">{w.reference}</p>
                    <p className="text-sm text-muted">{wpsSummary(w)}</p>
                  </div>
                  {!w.active && <span className="rounded-full bg-canvas px-2.5 py-1 text-xs font-semibold text-muted">Inaktiv</span>}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Inga WPS:er ännu. Lägg till den första nedan.</Empty>
        )}
      </section>

      <Card className="space-y-4">
        <h2 className="text-lg font-semibold">Ny WPS</h2>
        <WpsForm />
      </Card>
    </div>
  )
}
