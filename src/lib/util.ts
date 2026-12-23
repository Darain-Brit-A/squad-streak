/** Shrink a camera photo to about 100 KB. Redrawing also removes location metadata. */
export async function compress(file: File): Promise<Blob> {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new Error('This phone cannot read that photo. Take a new one, or pick a JPEG.')
  })
  const scale = Math.min(1, 1280 / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(image.width * scale)
  canvas.height = Math.round(image.height * scale)
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.72))
  if (!blob) throw new Error('Could not read that photo')
  return blob
}

export function timeLeft(until: string, now = Date.now()) {
  const minutes = Math.max(0, Math.round((Date.parse(until) - now) / 60000))
  if (minutes >= 2880) return `${Math.floor(minutes / 1440)} days`
  if (minutes >= 60) return `${Math.floor(minutes / 60)} h ${minutes % 60} min`
  return `${minutes} min`
}

export async function share(text: string, url: string) {
  if (navigator.share) {
    await navigator.share({ text, url }).catch(() => {})
  } else {
    await navigator.clipboard.writeText(`${text} ${url}`)
    alert('Copied. Paste it into your group chat.')
  }
}

/** "2026-12-23" reads as "Wed 23 Dec". */
export const fmtDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

export const appUrl = () => location.origin + location.pathname
