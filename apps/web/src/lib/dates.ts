// Dates and times, shown the same way everywhere: local, 24-hour, with the year only when it isn't this one.

type Time = number | string | Date

const PARTS = new Intl.DateTimeFormat('en-US', {
	month: 'short',
	day: 'numeric',
	year: 'numeric',
	hour: '2-digit',
	minute: '2-digit',
	second: '2-digit',
	hourCycle: 'h23',
	timeZoneName: 'short',
})

/** A local time's fields, put together by hand: engines join them differently ('Dec 24, 19:37', 'Dec 24 at 19:37'). */
function fields(at: Time) {
	const f = Object.fromEntries(PARTS.formatToParts(new Date(at)).map((p) => [p.type, p.value]))
	return { date: `${f.month} ${f.day}`, year: f.year, time: `${f.hour}:${f.minute}`, seconds: f.second, zone: f.timeZoneName }
}

/** 'Dec 24', or 'Dec 24, 2025' in another year. */
export function fmtDay(at: Time, now: Time = Date.now()): string {
	const f = fields(at)
	return f.year === fields(now).year ? f.date : `${f.date}, ${f.year}`
}

/** 'Dec 24, 19:37', or 'Dec 24, 2025, 19:37' in another year. */
export const fmtDayTime = (at: Time, now: Time = Date.now()): string => `${fmtDay(at, now)}, ${fields(at).time}`

/** 'HH:MM:SS', for what happened just now: '19:37:43'. */
export function fmtClock(at: Time): string {
	const f = fields(at)
	return `${f.time}:${f.seconds}`
}

/** In full with its time zone, for a title: 'Dec 24, 2026, 19:37:43 GMT+7'. */
export function fmtExactTime(at: Time): string {
	const f = fields(at)
	return `${f.date}, ${f.year}, ${f.time}:${f.seconds} ${f.zone}`
}

/** How long ago, in one unit: '12s', '3m', '5h', '2d', '4mo', '1y'. */
export function fmtAge(at: Time, now: number = Date.now()): string {
	const s = Math.max(0, Math.floor((now - new Date(at).getTime()) / 1000))
	if (s < 60) return `${s}s`
	if (s < 3600) return `${Math.floor(s / 60)}m`
	if (s < 86_400) return `${Math.floor(s / 3600)}h`
	if (s < 30 * 86_400) return `${Math.floor(s / 86_400)}d`
	if (s < 365 * 86_400) return `${Math.floor(s / (30 * 86_400))}mo`
	return `${Math.floor(s / (365 * 86_400))}y`
}

/** How long still, in two units at most: '2d 4h', '5h 12m', '12m', 'under 1m'. */
export function fmtLeft(ms: number): string {
	const minutes = Math.floor(ms / 60_000)
	if (minutes < 1) return 'under 1m'
	const d = Math.floor(minutes / 1440)
	const h = Math.floor((minutes % 1440) / 60)
	const m = minutes % 60
	if (d) return h ? `${d}d ${h}h` : `${d}d`
	return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`
}
