// How the page says its numbers and kinds.
import { fmtPct } from '$lib/format'
import type { LiveKind } from './types'

/** A count with thousands separators. */
export const count = (v: number) => Math.round(v).toLocaleString('en-US')

/** A change with its sign: "+2.8%", "−0.7%", and "0.0%" without one. */
export function signed(v: number | undefined, digits = 1): string {
	if (v === undefined) return ''
	const shown = Number(v.toFixed(digits + 2))
	return `${shown > 0 ? '+' : shown < 0 ? '−' : ''}${fmtPct(Math.abs(shown), digits)}`
}

/** Seconds, as a block time: "0.61 s". */
export const seconds = (v: number) => `${v.toFixed(2)} s`

/** What the chain is busy with, in plain words. */
export const KIND_WORDS: Record<LiveKind, string> = {
	perps: 'Perps',
	spot: 'Spot trading',
	evm: 'EVM apps',
	contract: 'Contracts',
	transfer: 'Transfers',
	oracle: 'Price feeds',
	bridge: 'Bridges',
	stake: 'Staking',
	other: 'Other',
}
