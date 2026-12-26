// How the perps terminal writes its numbers and times: fixed decimals for a column, a countdown.

/** A number with exactly `decimals` decimals and thousands separators, for a column that must line up. */
export const fixed = (n: number, decimals: number) => n.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })

/** Seconds as "00:27:15". */
export function hms(seconds: number): string {
	const s = Math.max(0, Math.floor(seconds))
	const pad = (n: number) => String(n).padStart(2, '0')
	return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`
}

/** A size in short, for the book's columns: 1.2K, 3.45M; small ones with up to `decimals` decimals. */
export function size(n: number, decimals: number): string {
	if (Math.abs(n) >= 100_000) return Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(n)
	return n.toLocaleString('en-US', { maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : decimals })
}
