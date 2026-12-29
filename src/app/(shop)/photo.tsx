// A product photo, on the list and on the product page. It reaches the browser, so it takes plain data only.
import type { Media } from '@/payload-types'

/** What the pages need of an uploaded photo. */
export type Picture = Pick<Media, 'url' | 'alt' | 'width' | 'height'>

/** The photo, or an empty frame of the same shape when there is none. `lazy` waits until it is scrolled near. */
export function Photo({ photo, lazy = false }: { photo: Picture | null; lazy?: boolean }) {
  if (!photo?.url) return <div className="photo" />
  return <img className="photo" src={photo.url} alt={photo.alt} width={photo.width ?? undefined} height={photo.height ?? undefined} loading={lazy ? 'lazy' : undefined} />
}
