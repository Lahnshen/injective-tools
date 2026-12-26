// Small display helpers shared by the Memes pages.
import type { Hex } from '$lib/wallet/wallet.svelte'
import type { MemeLaunch } from './types'

/** An https URL, else undefined: links and images from launch metadata are shown only as https (the API checks too). */
export const safeUrl = (url: string | undefined) => (url && /^https:\/\/[^\s"'<>]+$/i.test(url) ? url : undefined)

const SITES = new Map([
	['x.com', 'X'],
	['twitter.com', 'X'],
	['t.me', 'Telegram'],
	['telegram.me', 'Telegram'],
	['discord.gg', 'Discord'],
	['discord.com', 'Discord'],
])

/** The site a link goes to, by name for the usual ones: whoever launched a coin can put any link under "X". */
export function siteOf(url: string): string {
	const host = new URL(url).hostname.replace(/^www\./, '')
	return SITES.get(host) ?? host
}

/** A coin's curve progress in words: "9.79%", "<0.01%", or "Graduated" / "Founding sale" when it isn't on its curve. */
export function progressLabel(l: Pick<MemeLaunch, 'progressPct' | 'phase'>): string {
	if (l.phase === 'graduated') return 'Graduated'
	if (l.phase === 'presale') return 'Founding sale'
	const pct = Math.min(100, Math.max(0, l.progressPct))
	if (pct === 0) return '0%'
	return `${pct < 0.01 ? '<0.01' : pct.toFixed(pct >= 10 ? 1 : 2)}%`
}

/** The token address in a coin link that names the coin by its token ("0x…" or "erc20:0x…") instead of its launch id. */
export function tokenInId(id: string): Hex | undefined {
	const m = /^(?:erc20:)?(0x[0-9a-fA-F]{40})$/.exec(id)
	return m ? (m[1] as Hex) : undefined
}

/** "Long INJ 2x" from a runup perp thesis (ticker "INJ/USDC PERP"). */
export const perpLabel = (p: NonNullable<MemeLaunch['perp']>) => `${p.side === 'long' ? 'Long' : 'Short'} ${p.ticker.split('/')[0]} ${p.leverage}x`

/** A market cap in whole dollars, "$2,889"; compact from a million, "$1.24M". */
export function fmtMcap(value: number | undefined): string {
	if (value === undefined || !Number.isFinite(value)) return '–'
	if (Math.abs(value) >= 1e6) return Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 2 }).format(value)
	if (value > 0 && value < 1) return '<$1'
	return `$${Math.round(value).toLocaleString('en-US')}`
}
