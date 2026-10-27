import type { Metadata } from 'next'
import { requireUser } from '@/lib/auth'
import { roleLabel } from '@/lib/labels'
import { ChangePasswordForm } from '@/components/forms/SettingsForms'
import { SettingsTabs } from '@/components/SettingsTabs'
import { Card, Dl, PageHeader } from '@/components/ui'

export const metadata: Metadata = { title: 'Mitt konto' }

export default async function AccountPage() {
  const user = await requireUser()
  return (
    <div className="space-y-8">
      <div>
        <PageHeader title={user.role === 'welder' ? 'Mitt konto' : 'Inställningar'} />
        {user.role !== 'welder' && <SettingsTabs active="/settings/account" role={user.role} />}
      </div>

      <Card>
        <Dl
          items={[
            ['Namn', user.full_name],
            ['E-post', user.email],
            ['Roll', roleLabel[user.role]],
          ]}
        />
      </Card>

      <Card className="space-y-4">
        <h2 className="text-lg font-semibold">Byt lösenord</h2>
        <ChangePasswordForm />
      </Card>
    </div>
  )
}
