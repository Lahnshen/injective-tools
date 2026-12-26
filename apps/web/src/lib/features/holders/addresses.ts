// Addresses pasted as text: one or more per line, between any separators (commas, semicolons, tabs, spaces, quotes), or a
// column of a CSV whose first line names the columns. inj1… and 0x… are the same accounts; 32-byte inj1… addresses
// (contracts) are taken too. Lines without an address are reported, and an address given twice is taken once.
import { visible } from '../multisend/parse'
import { parseAccount, parseRecipient } from '../portfolio/address'

export type Pasted = {
	/** As given (`text`), and as inj1…; `evm` for 20-byte accounts. */
	accounts: { text: string; injective: string; evm?: `0x${string}` }[]
	/** Lines with something on them but no address that works: their numbers (from 1) and text. */
	bad: { line: number; text: string }[]
	/** Addresses given again (as inj1… or as 0x…) and taken once. */
	merged: number
	/** Addresses past `max`, left out. */
	over: number
}

/** Anything that starts like an address, mistyped or not. */
const ADDRESS_LIKE = /^(inj1|0x)/i

/** The accounts in `text`, at most `max`, in the order given. */
export function readAddresses(text: string, max = Infinity): Pasted {
	const pasted: Pasted = { accounts: [], bad: [], merged: 0, over: 0 }
	const seen = new Set<string>()
	visible(text)
		.split(/\r\n|\n|\r/)
		.forEach((raw, i) => {
			const line = raw.trim()
			if (!line || line.startsWith('#') || line.startsWith('//')) return
			const fields = line.split(/[\s,;|"'`]+/).filter(Boolean)
			const candidates = fields.filter((f) => ADDRESS_LIKE.test(f))
			const account = candidates.map(read).find((a) => a !== undefined)
			if (!account) {
				// A first line of column names isn't a mistake.
				const header = !pasted.accounts.length && !pasted.bad.length && !candidates.length && /[a-z]/i.test(line)
				if (!header) pasted.bad.push({ line: i + 1, text: line })
				return
			}
			if (seen.has(account.injective)) {
				pasted.merged++
				return
			}
			seen.add(account.injective)
			if (pasted.accounts.length >= max) pasted.over++
			else pasted.accounts.push(account)
		})
	return pasted
}

function read(field: string): Pasted['accounts'][number] | undefined {
	const account = parseAccount(field)
	if (account) return { text: field, injective: account.injective, evm: account.evm }
	const contract = parseRecipient(field)
	if (typeof contract !== 'string' && !contract.evm) return { text: field, injective: contract.inj }
}
