// What net worth is made of, for the donut: by token or by place. Debts aren't a part of what's held: they're summed apart.
import type { Piece, Place } from './history'

export type Part = { id: string; label: string; value: number }

const PLACE_LABELS: Record<Place, string> = {
	wallet: 'Wallet',
	staking: 'Staking',
	'liquid-staking': 'Liquid staking',
	trading: 'Perps',
	orders: 'Limit orders',
	accounts: 'Trading accounts',
	lending: 'Lending',
	memes: 'Meme coins',
	buyback: 'BuyBack',
}

const OTHER = 'other'

/**
 * The positive pieces grouped by token (`labelOf` names a denom; money in no token goes by what it is, else "Other") or
 * by place, largest first; past `max` parts the rest is one "Other". `debts`: what is owed, as a positive number.
 */
export function allocation(pieces: Piece[], by: 'tokens' | 'places', labelOf: (denom: string) => string, max = 6): { parts: Part[]; debts: number } {
	const groups = new Map<string, Part>()
	let debts = 0
	for (const p of pieces) {
		if (p.usd < 0) {
			debts -= p.usd
			continue
		}
		const id = by === 'places' ? p.place : p.denom ? p.denom : p.label ? `label:${p.label}` : OTHER
		const label = by === 'places' ? PLACE_LABELS[p.place] : p.denom ? labelOf(p.denom) : (p.label ?? 'Other')
		const group = groups.get(id) ?? { id, label, value: 0 }
		group.value += p.usd
		groups.set(id, group)
	}
	const sorted = [...groups.values()].filter((g) => g.value > 0 && g.id !== OTHER).sort((a, b) => b.value - a.value)
	const rest = sorted.slice(max).reduce((sum, g) => sum + g.value, groups.get(OTHER)?.value ?? 0)
	const parts = sorted.slice(0, max)
	if (rest > 0) parts.push({ id: OTHER, label: 'Other', value: rest })
	return { parts, debts }
}
