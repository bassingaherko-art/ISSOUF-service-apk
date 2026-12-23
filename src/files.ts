import { supabase } from './supabase'

// Réduit les photos avant envoi pour économiser les données
export async function shrink(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file
  try {
    const img = await createImageBitmap(file)
    const ratio = Math.min(1, 1280 / Math.max(img.width, img.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.width * ratio); canvas.height = Math.round(img.height * ratio)
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', 0.75))
    if (!blob || blob.size >= file.size) return file
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })
  } catch { return file }
}

export const safeName = (name: string) => crypto.randomUUID() + '-' + name.replace(/[^A-Za-z0-9._-]/g, '_').slice(-80)

export async function signedUrls(bucket: string, paths: string[]): Promise<Record<string, string>> {
  if (!paths.length) return {}
  const { data } = await supabase.storage.from(bucket).createSignedUrls(paths, 3600)
  return Object.fromEntries((data ?? []).filter(d => d.path && d.signedUrl).map(d => [d.path!, d.signedUrl]))
}
