// A token's biggest holders and how many there are. Nobody ranks them: the bank lists a denom's owners in address order
// (999 a page), a CW20 keeps them in its state (100 a page). So the whole list is read once in the background, a page
// after the other, and only its biggest are kept, for half an hour: 40,000 owners take half a minute, and until then the
// answer says how many were read. A plain ERC-20 has no list anywhere; runup.fun's coins have this server's own.
import type { Hex } from 'viem'
import { lcd, UpstreamError, wasmQuery } from '../http'
import { limiter } from '../limiter'
import { runupOwners } from '../memes/runup'

export type Owner = { address: string; amount: bigint }
type Ready = {
	state: 'ready'
	/** How many hold it. */
	total: number
	/** Base units. */
	supply: string
	/** The biggest, at most 100, biggest first; amounts in base units. */
	top: { address: string; amount: string }[]
	/** The part of the supply whose holders aren't known yet (a runup coin's, after it was sent on). */
	missing?: string
}
export type TokenHolders = Ready | { state: 'reading'; read: number } | { state: 'unlisted' }

const TOP = 100
const FRESH_MS = 30 * 60_000
/** How long an answer waits for a list: most are read by then. */
const WAIT_MS = 2_500
/** Lists read at once, and how many may wait for their turn: each costs up to a hundred calls to the LCD. */
const readSlot = limiter(4)
const MAX_READING = 20
/** Lists kept: the ones asked for last. */
const MAX_KEPT = 300
/** A page that failed is asked for again after these pauses, on top of lcd()'s own retries. */
const PAUSES_MS = [2_000, 5_000, 15_000]

type List = { answer?: Ready | { state: 'unlisted' }; at: number; read: number; reading?: Promise<void>; failed?: unknown }
const lists = new Map<string, List>()

/** Who holds `denom`: the list, or how far reading it has come. Throws when it couldn't be read. */
export async function holdersOf(denom: string): Promise<TokenHolders> {
	// Hundreds of thousands: too many to read this way.
	if (denom === 'inj') return { state: 'unlisted' }
	if (denom.startsWith('erc20:')) {
		const coin = await runupOwners(denom.slice(6) as Hex)
		if (coin) return ready(coin.owners.length, coin.supply, coin.owners.slice(0, TOP), coin.missing)
	}
	const list = keep(denom)
	if (Date.now() - list.at > FRESH_MS && !list.reading) {
		if ([...lists.values()].filter((l) => l.reading).length >= MAX_READING) throw new UpstreamError('Many lists of holders are being read right now. Try again in a minute.', 503)
		list.read = 0
		list.failed = undefined
		list.reading = readSlot(() => read(denom, list))
			.catch((err) => void (list.failed = err))
			.finally(() => (list.reading = undefined))
	}
	if (!list.answer) await Promise.race([list.reading, Bun.sleep(WAIT_MS)])
	if (list.answer) return list.answer
	if (list.failed) throw list.failed
	return { state: 'reading', read: list.read }
}

/** The denom's list, put at the end of the map; from its front, the lists nobody asked for in a while are dropped. */
function keep(denom: string): List {
	const list = lists.get(denom) ?? { at: 0, read: 0 }
	lists.delete(denom)
	lists.set(denom, list)
	for (const [key, l] of lists) {
		if (lists.size <= MAX_KEPT) break
		if (!l.reading) lists.delete(key)
	}
	return list
}

const ready = (total: number, supply: bigint, top: Owner[], missing = 0n): Ready => ({
	state: 'ready',
	total,
	supply: String(supply),
	top: top.map((o) => ({ address: o.address, amount: String(o.amount) })),
	...(missing > 0n && { missing: String(missing) }),
})

async function read(denom: string, list: List) {
	const source = await sourceOf(denom)
	let top: Owner[] = []
	for await (const page of source?.pages ?? []) {
		list.read += page.length
		top = biggest([...top, ...page], TOP)
	}
	list.answer = source ? ready(list.read, source.supply, top) : { state: 'unlisted' }
	list.at = Date.now()
}

/** The `n` biggest, biggest first. */
export const biggest = (owners: Owner[], n: number): Owner[] => owners.sort((a, b) => (a.amount > b.amount ? -1 : a.amount < b.amount ? 1 : 0)).slice(0, n)

const digits = (text: unknown): bigint => (typeof text === 'string' && /^\d+$/.test(text) ? BigInt(text) : 0n)

/** Where a token's owners are, and its supply; undefined when nobody lists them. */
async function sourceOf(denom: string): Promise<{ supply: bigint; pages: AsyncGenerator<Owner[]> } | undefined> {
	if (denom.startsWith('cw20:')) {
		const contract = denom.slice(5)
		const info = await wasmQuery<{ total_supply?: string }>(contract, { token_info: {} })
		return { supply: digits(info.total_supply), pages: cw20Owners(contract) }
	}
	// An ERC-20 the bank knows nothing of keeps its own balances.
	const { amount } = await lcd<{ amount?: { amount?: string } }>(`/cosmos/bank/v1beta1/supply/by_denom?denom=${encodeURIComponent(denom)}`)
	const supply = digits(amount?.amount)
	return supply > 0n ? { supply, pages: bankOwners(denom) } : undefined
}

async function again<T>(call: () => Promise<T>): Promise<T> {
	for (const pause of PAUSES_MS) {
		try {
			return await call()
		} catch {
			await Bun.sleep(pause)
		}
	}
	return call()
}

/** By key, as the public node asks (no offset, no count, at most 999 a page). */
async function* bankOwners(denom: string): AsyncGenerator<Owner[]> {
	type Page = { denom_owners?: { address: string; balance?: { amount?: string } }[]; pagination?: { next_key?: string | null } }
	let key: string | null | undefined
	do {
		const after: string = key ? `&pagination.key=${encodeURIComponent(key)}` : ''
		const page: Page = await again(() => lcd<Page>(`/cosmos/bank/v1beta1/denom_owners_by_query?denom=${encodeURIComponent(denom)}&pagination.limit=999${after}`, 30_000))
		yield (page.denom_owners ?? []).map((o) => ({ address: o.address, amount: digits(o.balance?.amount) })).filter((o) => o.amount > 0n)
		key = page.pagination?.next_key
	} while (key)
}

/** A CW20 keeps each balance under the key 00 07 "balance" + the address (cw-storage-plus's length-prefixed namespace). */
const BALANCES = '000762616c616e6365'
/** The first key of that namespace, as `pagination.key` takes it. */
const BALANCES_KEY = Buffer.from(BALANCES, 'hex').toString('base64')

/** The balances in one page of a CW20's state, and whether the page went past them. Throws when they look different. */
export function cw20Balances(models: { key: string; value: string }[]): { owners: Owner[]; past: boolean } {
	const owners: Owner[] = []
	for (const { key, value } of models) {
		const hex = key.toLowerCase()
		if (!hex.startsWith(BALANCES)) return { owners, past: true }
		const address = Buffer.from(hex.slice(BALANCES.length), 'hex').toString('latin1')
		// The amount as JSON: "1234".
		const amount = /^"(\d+)"$/.exec(Buffer.from(value, 'base64').toString('utf8'))?.[1]
		if (!amount || !/^inj1[02-9ac-hj-np-z]{38}([02-9ac-hj-np-z]{20})?$/.test(address)) throw new UpstreamError('This token keeps its holders in a way that can’t be read.')
		if (BigInt(amount) > 0n) owners.push({ address, amount: BigInt(amount) })
	}
	return { owners, past: false }
}

async function* cw20Owners(contract: string): AsyncGenerator<Owner[]> {
	type Page = { models?: { key: string; value: string }[]; pagination?: { next_key?: string | null } }
	let key: string | null | undefined = BALANCES_KEY
	while (key) {
		const page: Page = await again(() => lcd<Page>(`/cosmwasm/wasm/v1/contract/${contract}/state?pagination.limit=100&pagination.key=${encodeURIComponent(key!)}`))
		const { owners, past } = cw20Balances(page.models ?? [])
		yield owners
		key = past ? undefined : page.pagination?.next_key
	}
}
