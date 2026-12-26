// The time range of the page's charts (30D, 90D, 1Y, All), kept in the URL, and the arithmetic over days they share.

export type Range = '30d' | '90d' | '1y' | 'all'

export const RANGES: { value: Range; label: string }[] = [
	{ value: '30d', label: '30D' },
	{ value: '90d', label: '90D' },
	{ value: '1y', label: '1Y' },
	{ value: 'all', label: 'All' },
]

const DAYS: Record<Range, number> = { '30d': 30, '90d': 90, '1y': 365, all: Infinity }

/** The range a URL's ?range= names; 90 days when it names none. */
export const rangeOf = (text: string | null): Range => RANGES.find((r) => r.value === text)?.value ?? '90d'

/** The last days of a daily series that the range covers: all of it for "All" (a series of a year shows its year). */
export const lastDays = <T>(items: T[], range: Range): T[] => (items.length > DAYS[range] ? items.slice(-DAYS[range]) : items.slice())

/** What a muted line under a figure says about the days it's over: "90 days", "1 year", "2 years". */
export function period(days: number): string {
	if (days < 360) return `${days} ${days === 1 ? 'day' : 'days'}`
	const years = Math.round(days / 365)
	return `${years} ${years === 1 ? 'year' : 'years'}`
}

/** 00:00 UTC of a 'YYYY-MM-DD' day, in ms. */
export const dayStart = (day: string) => Date.parse(`${day}T00:00:00Z`)

/** The average of the last 7 values against the average of the first 7, as a fraction; undefined under 14 values. */
export function weekChange(values: number[]): number | undefined {
	if (values.length < 14) return undefined
	const average = (part: number[]) => part.reduce((a, b) => a + b, 0) / part.length
	const first = average(values.slice(0, 7))
	return first > 0 ? average(values.slice(-7)) / first - 1 : undefined
}

/** The last value against the one before, as a fraction (a sum of the last 24 hours against the 24 before, say). */
export const changeOf = (now: number, before: number) => (before > 0 ? now / before - 1 : undefined)
