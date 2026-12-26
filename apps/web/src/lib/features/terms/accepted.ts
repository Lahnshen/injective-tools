// What this browser remembers of the terms: which version it accepted, and when.

/** The day the text (TermsText.svelte) was last changed, with a number when it was the day's second change ('2026-12-26.2').
 *  A new one asks everybody again: change it with what the text says, not for a typo. */
export const VERSION = '2026-12-26.3'
export const UPDATED = VERSION.slice(0, 10)
export const KEY = 'terms-accepted'

export const stamp = (at: number) => JSON.stringify({ version: VERSION, at })

/** When this version was accepted (ms). Undefined for another version, for nothing, and for what can't be read. */
export function acceptedAt(stored: string | null): number | undefined {
	try {
		const { version, at } = JSON.parse(stored ?? '') as { version?: unknown; at?: unknown }
		return version === VERSION && Number.isFinite(at) ? (at as number) : undefined
	} catch {
		// Also '2026-11-04': the bridge's own terms, from before there were any for the whole app.
		return undefined
	}
}
