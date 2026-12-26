// Dates typed as text, read the same way in every browser (Date.parse reads "25 Dec 2026 14:00" in some and not others),
// and the words for how far one is from now.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

type Parts = { y: number; mo: number; d: number; h: number; mi: number; s: number; msec: number; zone?: number }

/**
 * Milliseconds since 1970 for "2026-12-25", "2026-12-25T14:00:00Z", "2026-12-25 14:00", "25 Dec 2026 14:00",
 * "Dec 25, 2026, 14:00:30 UTC"; undefined for anything else. Without a time zone, it's local time.
 */
export function parseDate(input: string): number | undefined {
	const text = input.trim()
	const parts = iso(text) ?? written(text)
	if (!parts) return
	const { y, mo, d, h, mi, s, msec, zone } = parts
	if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59 || y < 1970 || y > 9999) return
	const at = zone === undefined ? new Date(y, mo - 1, d, h, mi, s, msec) : new Date(Date.UTC(y, mo - 1, d, h, mi, s, msec) - zone * 60_000)
	// 31 Feb rolls over into March: refuse it rather than show another day.
	const check = zone === undefined ? at.getDate() : new Date(at.getTime() + zone * 60_000).getUTCDate()
	return check === d ? at.getTime() : undefined
}

/** Minutes east of UTC from "Z", "UTC", "GMT", "+07:00", "-0530"; undefined when there's none; NaN when it's odd. */
function zoneOf(text: string | undefined): number | undefined {
	if (!text) return
	if (/^(z|utc|gmt)$/i.test(text)) return 0
	const m = text.match(/^(?:utc|gmt)?([+-])(\d{2}):?(\d{2})?$/i)
	if (!m) return NaN
	return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0))
}

const TIME = String.raw`(?:[t ,]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3})\d*)?)?)?\s*(z|utc|gmt|(?:utc|gmt)?[+-]\d{2}:?\d{2})?`

function iso(text: string): Parts | undefined {
	const m = text.match(new RegExp(String.raw`^(\d{4})-(\d{2})-(\d{2})${TIME}$`, 'i'))
	return m ? build(m[1]!, m[2]!, m[3]!, m.slice(4)) : undefined
}

function written(text: string): Parts | undefined {
	const month = String.raw`([a-z]{3,9})\.?`
	// "25 Dec 2026 14:00" or "Dec 25, 2026 14:00"
	const dayFirst = text.match(new RegExp(String.raw`^(\d{1,2})\s+${month},?\s+(\d{4})${TIME}$`, 'i'))
	const monthFirst = text.match(new RegExp(String.raw`^${month}\s+(\d{1,2}),?\s+(\d{4})${TIME}$`, 'i'))
	const m = dayFirst ?? monthFirst
	if (!m) return
	const [day, name] = dayFirst ? [m[1]!, m[2]!] : [m[2]!, m[1]!]
	const mo = MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1
	// "Decem" isn't a month: the whole name, or its first three letters.
	const full = new Intl.DateTimeFormat('en-US', { month: 'long' }).format(new Date(2000, mo - 1, 1)).toLowerCase()
	if (!mo || (name.length > 3 && !full.startsWith(name.toLowerCase()))) return
	return build(m[3]!, String(mo), day, m.slice(4))
}

function build(y: string, mo: string, d: string, [h, mi, s, msec, zone]: (string | undefined)[]): Parts | undefined {
	const offset = zoneOf(zone)
	if (Number.isNaN(offset)) return
	return { y: +y, mo: +mo, d: +d, h: +(h ?? 0), mi: +(mi ?? 0), s: +(s ?? 0), msec: +(msec ?? '0').padEnd(3, '0'), zone: offset }
}

const UNITS: [number, string][] = [
	[365 * 86_400_000, 'year'],
	[30 * 86_400_000, 'month'],
	[7 * 86_400_000, 'week'],
	[86_400_000, 'day'],
	[3_600_000, 'hour'],
	[60_000, 'minute'],
	[1000, 'second'],
]

/** "3 hours ago", "in 2 days", "now": the biggest whole unit. */
export function relative(at: number, now: number): string {
	const diff = at - now
	const abs = Math.abs(diff)
	const unit = UNITS.find(([size]) => abs >= size)
	if (!unit) return 'now'
	const n = Math.floor(abs / unit[0])
	const words = `${n} ${unit[1]}${n === 1 ? '' : 's'}`
	return diff < 0 ? `${words} ago` : `in ${words}`
}

/** When a block was (or will be) made, from the latest one and the average time between blocks. */
export const blockTime = (height: number, latest: { height: number; at: number }, msPerBlock: number) => latest.at + (height - latest.height) * msPerBlock
