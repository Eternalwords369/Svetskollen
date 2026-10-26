import { renderToBuffer } from '@react-pdf/renderer'
import { AuthError, assertUser } from '@/lib/auth'
import { getProjectBundle } from '@/lib/data'
import { buildPdfData, pdfImagePaths, type PdfFilter } from '@/lib/pdf-data'
import { ProjectReport, type PdfImages } from '@/lib/pdf/ProjectReport'
import { createClient } from '@/lib/supabase/server'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  let user
  try {
    user = await assertUser(['admin', 'supervisor'])
  } catch (e) {
    return new Response(e instanceof AuthError ? e.message : 'Ej behörig', { status: 403 })
  }

  const url = new URL(request.url)
  const filterType = url.searchParams.get('type') as PdfFilter['type'] | null
  const recordId = url.searchParams.get('recordId')
  const filter: PdfFilter | undefined =
    filterType && recordId && UUID.test(recordId) && ['material', 'weld', 'deviation', 'hot_work'].includes(filterType)
      ? { type: filterType, recordId }
      : undefined

  const db = await createClient()
  const bundle = await getProjectBundle(db, id)
  if (!bundle) return new Response('Projektet hittades inte', { status: 404 })

  // Databasen kontrollerar behörigheten igen, loggar exporten och ger dokument-ID.
  const { data: documentId, error } = await db.rpc('register_pdf_export', { p_project_id: id })
  if (error || !documentId) return new Response('Du saknar behörighet att exportera PDF', { status: 403 })

  const data = buildPdfData(bundle, {
    documentId,
    generatedAt: new Date(),
    generatedBy: user.full_name,
    filter,
  })

  const images: PdfImages = new Map()
  await Promise.all(
    [...new Set(pdfImagePaths(data))].map(async (path) => {
      const format = /\.png$/i.test(path) ? 'png' : /\.jpe?g$/i.test(path) ? 'jpg' : null
      if (!format) return
      const { data: blob } = await db.storage.from('attachments').download(path)
      if (blob) images.set(path, { data: Buffer.from(await blob.arrayBuffer()), format })
    }),
  )

  const pdf = await renderToBuffer(<ProjectReport data={data} images={images} />)
  const safeProj = bundle.project.project_number.replace(/[^\w.-]+/g, '_')
  const filename = filter
    ? `${filter.type}-${filter.recordId.slice(0, 8)}-${safeProj}.pdf`
    : `egenkontroll-${safeProj}.pdf`

  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
