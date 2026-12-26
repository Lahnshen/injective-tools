// Launch metadata is written by whoever launched the coin: anything in it may be missing, the wrong type, huge, or
// hostile. These helpers turn it into short plain text and https URLs (the web app renders both as text and links only).
import { text } from '../text'
import type { MemeLaunch } from './types'

/** An https URL (no credentials, at most 512 characters), or undefined. Plain http and every other scheme are dropped. */
export function httpsUrl(value: unknown): string | undefined {
	if (typeof value !== 'string') return undefined
	const s = value.trim()
	if (s.length > 512 || !/^https:\/\/\S+$/i.test(s)) return undefined
	try {
		const u = new URL(s)
		return u.protocol === 'https:' && !u.username && !u.password ? u.href : undefined
	} catch {
		return undefined
	}
}

/** Social links as https URLs: handles become x.com / t.me links, bare domains https:// ones. */
export function links(m: Record<string, unknown>): MemeLaunch['links'] {
	const handle = (v: unknown) => text(v, 200)?.replace(/^@/, '')
	const tw = handle(m.twitter)
	const tg = handle(m.telegram)
	const web = text(m.website, 512)
	const out: NonNullable<MemeLaunch['links']> = {}
	const twitter = tw && (httpsUrl(tw) ?? (/^[A-Za-z0-9_]{1,30}$/.test(tw) ? `https://x.com/${tw}` : undefined))
	const telegram = tg && (httpsUrl(tg) ?? (/^[A-Za-z0-9_]{3,40}$/.test(tg) ? `https://t.me/${tg}` : undefined))
	const website = web && (httpsUrl(web) ?? (/^[\w-]+(\.[\w-]+)*\.[a-z]{2,}(\/\S*)?$/i.test(web) ? httpsUrl(`https://${web}`) : undefined))
	if (twitter) out.twitter = twitter
	if (telegram) out.telegram = telegram
	if (website) out.website = website
	return Object.keys(out).length ? out : undefined
}
