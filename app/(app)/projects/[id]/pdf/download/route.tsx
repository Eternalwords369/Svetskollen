import { renderToBuffer } from '@react-pdf/renderer'
import { AuthError, assertUser } from '@/lib/auth'
import { getProjectBundle } from '@/lib/data'
import { buildPdfData, pdfImagePaths } from '@/lib/pdf-data'
import { ProjectReport, type PdfImages } from '@/lib/pdf/ProjectReport'
import { createClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  let user
  try {
    user = await assertUser(['admin', 'supervisor'])
  } catch (e) {
    return new Response(e instanceof AuthError ? e.message : 'Ej behörig', { status: 403 })
  }

  const db = await createClient()
  const bundle = await getProjectBundle(db, id)
  if (!bundle) return new Response('Projektet hittades inte', { status: 404 })

  // Databasen kontrollerar behörigheten igen, loggar exporten och ger dokument-ID.
  const { data: documentId, error } = await db.rpc('register_pdf_export', { p_project_id: id })
  if (error || !documentId) return new Response('Du saknar behörighet att exportera PDF', { status: 403 })

  const data = buildPdfData(bundle, { documentId, generatedAt: new Date(), generatedBy: user.full_name })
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
  const filename = `egenkontroll-${bundle.project.project_number.replace(/[^\w.-]+/g, '_')}.pdf`
  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
