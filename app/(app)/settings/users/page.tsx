import type { Metadata } from 'next'
import { requireUser } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { roleLabel } from '@/lib/labels'
import type { AppUser, Company } from '@/lib/types'
import { CompanyForm, CreateUserForm, RoleSelect, UserAccessActions } from '@/components/forms/SettingsForms'
import { SettingsTabs } from '@/components/SettingsTabs'
import { Card, PageHeader } from '@/components/ui'

export const metadata: Metadata = { title: 'Användare' }

export default async function UsersPage() {
  const admin = await requireUser(['admin'])
  const db = await createClient()
  const [{ data: users }, { data: company }] = await Promise.all([
    db.from('users').select('id, email, full_name, role, company_id, deactivated_at').order('full_name'),
    db.from('companies').select('id, name, org_number, logo_url').eq('id', admin.company_id).single(),
  ])

  return (
    <div className="space-y-8">
      <div>
        <PageHeader title="Inställningar" />
        <SettingsTabs active="/settings/users" role={admin.role} />
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Användare ({users?.length ?? 0})</h2>
        <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
          {((users ?? []) as AppUser[]).map((u) => (
            <li key={u.id} className={`flex flex-wrap items-center justify-between gap-3 p-4 ${u.deactivated_at ? 'bg-canvas' : ''}`}>
              <div className="min-w-0">
                <p className="font-medium">
                  {u.full_name}
                  {u.deactivated_at && <span className="ml-2 text-sm font-normal text-bad">Avaktiverad</span>}
                </p>
                <p className="truncate text-sm text-muted">{u.email}</p>
              </div>
              <div className="w-44">
                {u.id === admin.id ? (
                  <p className="text-sm font-medium text-muted">{roleLabel[u.role]} (du)</p>
                ) : (
                  <RoleSelect userId={u.id} role={u.role} disabled={!!u.deactivated_at} />
                )}
              </div>
              {u.id !== admin.id && (
                <UserAccessActions userId={u.id} name={u.full_name} active={!u.deactivated_at} />
              )}
            </li>
          ))}
        </ul>
      </section>

      <Card className="space-y-4">
        <h2 className="text-lg font-semibold">Lägg till användare</h2>
        <CreateUserForm />
      </Card>

      {company && (
        <Card className="space-y-4">
          <h2 className="text-lg font-semibold">Företagsuppgifter</h2>
          <CompanyForm company={company as Company} />
        </Card>
      )}
    </div>
  )
}
