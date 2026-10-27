import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { requireUser } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import type { Wps } from '@/lib/types'
import { WpsForm } from '@/components/forms/WpsForm'
import { Card, PageHeader } from '@/components/ui'

export const metadata: Metadata = { title: 'Ändra WPS' }

export default async function EditWpsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  await requireUser(['admin', 'supervisor'])
  const db = await createClient()
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const [{ data }, { count }] = await Promise.all([
    db.from('wps').select('*').eq('id', id).maybeSingle(),
    db.from('weld_reports').select('id', { count: 'exact', head: true }).eq('wps_id', id),
  ])
  if (!data) notFound()
  const wps = data as Wps

  return (
    <>
      <PageHeader title={wps.reference} back="/settings/wps" />
      <p className="-mt-3 mb-5 text-muted">
        {count ? `Används i ${count} svetsprotokoll` : 'Inte använd i något svetsprotokoll ännu'}
      </p>
      <Card>
        <WpsForm wps={wps} locked={!!count} />
      </Card>
    </>
  )
}
