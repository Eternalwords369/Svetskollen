import { renderToBuffer } from '@react-pdf/renderer'
import { AuthError, assertUser } from '@/lib/auth'
import { DataLoadError, getProjectBundle } from '@/lib/data'
import { buildPdfData, pdfImagePathsFromBundle, type PdfFilter } from '@/lib/pdf-data'
import { downloadPdfImages, PdfExportError } from '@/lib/pdf-images'
import { ProjectReport } from '@/lib/pdf/ProjectReport'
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
  let bundle
  try {
    bundle = await getProjectBundle(db, id)
  } catch (e) {
    if (e instanceof DataLoadError)
      return new Response('Projektets uppgifter kunde inte hämtas. Försök exportera PDF:en igen.', { status: 503 })
    throw e
  }
  if (!bundle) return new Response('Projektet hittades inte', { status: 404 })

  let images
  try {
    images = await downloadPdfImages(db, pdfImagePathsFromBundle(bundle, filter))
  } catch (e) {
    if (e instanceof PdfExportError) return new Response(e.message, { status: 503 })
    throw e
  }

  // Databasen kontrollerar behörigheten igen, loggar exporten och ger dokument-ID.
  // Registreringen sker först när data och bilder finns, så en misslyckad export inte loggas som klar.
  const { data: documentId, error } = await db.rpc('register_pdf_export', { p_project_id: id })
  if (error || !documentId) return new Response('Du saknar behörighet att exportera PDF', { status: 403 })

  const data = buildPdfData(bundle, {
    documentId,
    generatedAt: new Date(),
    generatedBy: user.full_name,
    filter,
  })

  let pdf
  try {
    pdf = await renderToBuffer(<ProjectReport data={data} images={images} />)
  } catch {
    return new Response('PDF:en kunde inte skapas. Försök igen.', { status: 500 })
  }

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
