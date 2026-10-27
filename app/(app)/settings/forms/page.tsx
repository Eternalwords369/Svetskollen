import type { Metadata } from 'next'
import { requireUser } from '@/lib/auth'
import { getFormSettings } from '@/lib/data'
import { createClient } from '@/lib/supabase/server'
import { FormSettingsForm } from '@/components/forms/FormSettingsForm'
import { SettingsTabs } from '@/components/SettingsTabs'
import { PageHeader } from '@/components/ui'

export const metadata: Metadata = { title: 'Formulärinställningar' }

export default async function FormSettingsPage() {
  const admin = await requireUser(['admin'])
  const settings = await getFormSettings(await createClient(), admin.company_id)
  return (
    <>
      <PageHeader title="Inställningar" />
      <SettingsTabs active="/settings/forms" role={admin.role} />
      <FormSettingsForm settings={settings} />
    </>
  )
}
