// A token's name and picture, from metadata in the shapes Injective collections use: ERC-721 JSON (name, image), and
// older Talis CW721 JSON (title, media). Metadata is anyone's text: only what's shown is kept, and it's bounded.
import { cached } from '../cache'
import { UpstreamError } from '../http'
import { text } from '../text'
import { fetchMetadata, imageUrl } from './upstream'

export type Meta = { name?: string; image?: string }

const MAX_NAME = 200
const MAX_LINK = 4_096
const NOT_IMAGE = /\.(mp4|webm|mov|m4v|ogv|mp3|wav|ogg|glb|gltf|html?)(\?|#|$)/i

/** Whether a media URL is a picture: by its declared type, else by its file extension. */
export const isImage = (url: string, type?: unknown) => (typeof type === 'string' && type ? type.startsWith('image') : !NOT_IMAGE.test(url))

const nameOf = (v: unknown) => text(typeof v === 'number' ? String(v) : v, MAX_NAME)
const link = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

export function parseMeta(raw: Record<string, unknown> | null | undefined): Meta {
	if (!raw || typeof raw !== 'object') return {}
	const media = link(raw.media)
	const image = link(raw.image) ?? link(raw.image_url) ?? (media && isImage(media, raw.media_type) ? media : undefined)
	return { name: nameOf(raw.name) ?? nameOf(raw.title), image: imageUrl(image) }
}

const failedAt = new Map<string, number>()
const RETRY_FAILED_MS = 10_000

/** The name and picture at a token URI (cached 24 h). A URI that failed is not fetched again for 10 s. */
export async function metaAt(uri: string): Promise<Meta> {
	// A data: URI is the metadata itself: nothing to fetch, and nothing worth keeping.
	if (/^data:/i.test(uri.trim())) return parseMeta(await fetchMetadata(uri))
	if (uri.length > MAX_LINK) throw new UpstreamError('Token URI too long')
	if (Date.now() - (failedAt.get(uri) ?? 0) < RETRY_FAILED_MS) throw new UpstreamError('Metadata unavailable', 503)
	return cached(`nfts:meta:${uri}`, 24 * 3_600_000, async () => {
		try {
			const meta = parseMeta(await fetchMetadata(uri))
			failedAt.delete(uri)
			return meta
		} catch (err) {
			if (failedAt.size > 5_000) failedAt.clear()
			failedAt.set(uri, Date.now())
			throw err
		}
	}, 0)
}
