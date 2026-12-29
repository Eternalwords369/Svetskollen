import type { PdfImages } from './pdf/ProjectReport'

export const PDF_DOWNLOAD_CONCURRENCY = 4

export class PdfExportError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PdfExportError'
  }
}

export function pdfImageFormat(path: string): 'png' | 'jpg' | null {
  if (/\.png$/i.test(path)) return 'png'
  if (/\.jpe?g$/i.test(path)) return 'jpg'
  return null
}

export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (!items.length) return []
  const results: R[] = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      results[i] = await fn(items[i], i)
    }
  })
  await Promise.all(workers)
  return results
}

type StorageClient = {
  storage: {
    from: (bucket: string) => {
      download: (path: string) => PromiseLike<{ data: Blob | null; error: unknown }>
    }
  }
}

// Hämtar varje sökväg PDF:en behöver. Misslyckad nedladdning avbryter exporten.
export async function downloadPdfImages(
  db: StorageClient,
  paths: string[],
  concurrency = PDF_DOWNLOAD_CONCURRENCY,
): Promise<PdfImages> {
  const unique = [...new Set(paths.filter(Boolean))]
  const images: PdfImages = new Map()
  await mapWithConcurrency(unique, concurrency, async (path) => {
    const format = pdfImageFormat(path)
    if (!format)
      throw new PdfExportError(
        'En bild i rapporten har ett format som inte kan bäddas in. Byt ut bilden mot PNG eller JPEG och försök igen.',
      )
    const { data: blob, error } = await db.storage.from('attachments').download(path)
    if (error || !blob)
      throw new PdfExportError(
        'En bild, signatur eller logotyp kunde inte hämtas. PDF:en skapades inte. Försök igen.',
      )
    images.set(path, { data: Buffer.from(await blob.arrayBuffer()), format })
  })
  return images
}
