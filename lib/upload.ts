'use client'

import { createClient } from './supabase/browser'

// Skalar ner till max 1600 px och JPEG 0.8 – ett mobilfoto på 4–8 MB blir ca 200–400 kB.
export async function compressImage(file: File, maxSize = 1600, quality = 0.8): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Bilden kunde inte komprimeras'))), 'image/jpeg', quality),
  )
}

export async function uploadFile(path: string, blob: Blob) {
  const { error } = await createClient().storage.from('attachments').upload(path, blob, { contentType: blob.type })
  if (error) throw new Error('Uppladdningen misslyckades. Kontrollera anslutningen och försök igen.')
  return path
}
