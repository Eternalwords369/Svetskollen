import { describe, expect, it } from 'vitest'
import { PDF_DOWNLOAD_CONCURRENCY, PdfExportError, downloadPdfImages, mapWithConcurrency } from '@/lib/pdf-images'

function blob(text: string) {
  return new Blob([text], { type: 'image/jpeg' })
}

describe('PDF-bilder', () => {
  it('begränsar samtidiga nedladdningar', async () => {
    let inFlight = 0
    let maxInFlight = 0
    const items = Array.from({ length: 12 }, (_, i) => i)
    await mapWithConcurrency(items, PDF_DOWNLOAD_CONCURRENCY, async () => {
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise((r) => setTimeout(r, 20))
      inFlight -= 1
      return true
    })
    expect(maxInFlight).toBeLessThanOrEqual(PDF_DOWNLOAD_CONCURRENCY)
    expect(maxInFlight).toBeGreaterThan(1)
  })

  it('avbryter när en bild, signatur eller logotyp inte kan hämtas', async () => {
    const db = {
      storage: {
        from: () => ({
          download: async (path: string) =>
            path.endsWith('saknas.jpg')
              ? { data: null, error: { message: 'not found' } }
              : { data: blob(path), error: null },
        }),
      },
    }
    await expect(downloadPdfImages(db, ['a/b/ok.jpg', 'a/b/saknas.jpg'])).rejects.toBeInstanceOf(PdfExportError)
    await expect(downloadPdfImages(db, ['a/b/ok.jpg', 'a/b/saknas.jpg'])).rejects.toThrow(
      'En bild, signatur eller logotyp kunde inte hämtas. PDF:en skapades inte. Försök igen.',
    )
  })

  it('hämtar alla bilder när nedladdningen lyckas', async () => {
    const db = {
      storage: {
        from: () => ({
          download: async (path: string) => ({ data: blob(path), error: null }),
        }),
      },
    }
    const images = await downloadPdfImages(db, ['logo.png', 'foto.jpg', 'foto.jpg'])
    expect([...images.keys()]).toEqual(['logo.png', 'foto.jpg'])
    expect(images.get('logo.png')?.format).toBe('png')
    expect(images.get('foto.jpg')?.format).toBe('jpg')
  })

  it('avbryter när en filsökväg har ett format som inte kan bäddas in', async () => {
    const db = {
      storage: {
        from: () => ({
          download: async () => ({ data: blob('x'), error: null }),
        }),
      },
    }
    await expect(downloadPdfImages(db, ['logo.webp'])).rejects.toBeInstanceOf(PdfExportError)
  })
})
