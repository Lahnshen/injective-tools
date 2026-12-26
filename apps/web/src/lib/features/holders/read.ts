// Where a token's holders are read from, page after page, straight from the browser:
//   · a bank denom (peggy, ibc, factory, and erc20:0x… of bank-backed ERC-20s): the LCD's denom_owners_by_query, 999 a
//     page, in address order, with no total;
//   · a CW20: the balances in the contract's own state, 100 a page (holders.ts reads the keys);
//   · a runup.fun coin, which keeps its own balances: our API, which finds out who can have some;
//   · any other ERC-20 that keeps its own balances: only Blockscout lists those.
// INJ has far too many holders to read this way.
import type { Hex } from 'viem'
import { apiGet, ApiError } from '../../api'
import { BlockscoutBehind, blockscoutPage, blockscoutToken } from '../explorer/evm'
import { lcd, wasmQuery } from '../../injective/rpc'
import { parseAccount } from '../portfolio/address'
import { cw20Holders, CW20_BALANCES_START, type Holder } from './holders'

export type Source = { kind: 'bank'; denom: string } | { kind: 'cw20'; contract: string } | { kind: 'runup'; coin: Hex } | { kind: 'erc20'; address: Hex }

/** A token whose holders can't be listed here, whatever is tried again. */
export class NotListable extends Error {}

/** Where `denom`'s holders are, and its total supply (base units) when that's known. */
export async function sourceOf(denom: string, signal: AbortSignal): Promise<{ source: Source; supply?: bigint }> {
	if (denom === 'inj') throw new NotListable('INJ has too many holders to list here.')
	if (denom.startsWith('cw20:')) {
		const contract = denom.slice(5)
		const info = await wasmQuery<{ total_supply?: string }>(contract, { token_info: {} }, { signal })
		return { source: { kind: 'cw20', contract }, supply: digits(info.total_supply) }
	}
	const supply = await bankSupply(denom, signal)
	// An ERC-20 the bank doesn't know keeps its own balances.
	if (denom.startsWith('erc20:') && !supply) {
		const address = denom.slice(6) as Hex
		const coin = await runupCoin(address, signal)
		if (coin) return { source: { kind: 'runup', coin: address }, supply: digits(coin.supply) }
		const info = await blockscoutToken(address, signal).catch(onlyThere)
		return { source: { kind: 'erc20', address }, supply: digits(info?.total_supply ?? undefined) }
	}
	return { source: { kind: 'bank', denom }, supply }
}

async function bankSupply(denom: string, signal: AbortSignal): Promise<bigint> {
	const { amount } = await lcd<{ amount?: { amount?: string } }>(`/cosmos/bank/v1beta1/supply/by_denom?denom=${encodeURIComponent(denom)}`, { signal })
	return digits(amount?.amount) ?? 0n
}

/** Without Blockscout there is no list of these holders, and half a list is worse than none: it may be paid from. */
const onlyThere = (err: unknown): never => {
	throw new Error(`Blockscout, the only list of them, ${err instanceof BlockscoutBehind ? 'is still reading the chain' : 'isn’t answering'}`)
}

const digits = (text: string | undefined) => (text && /^\d+$/.test(text) ? BigInt(text) : undefined)

/** The next page of holders, and whether it was the last. A failed page can be asked for again: it starts where it left. */
export type Pager = (signal: AbortSignal) => Promise<{ holders: Holder[]; done: boolean }>

export function pager(source: Source): Pager {
	if (source.kind === 'bank') return bankPager(source.denom)
	if (source.kind === 'cw20') return cw20Pager(source.contract)
	if (source.kind === 'runup') return runupPager(source.coin)
	return blockscoutPager(source.address)
}

function bankPager(denom: string): Pager {
	let key: string | undefined
	return async (signal) => {
		const after = key ? `&pagination.key=${encodeURIComponent(key)}` : ''
		const page = await lcd<{ denom_owners?: { address: string; balance?: { amount?: string } }[]; pagination?: { next_key?: string | null } }>(
			`/cosmos/bank/v1beta1/denom_owners_by_query?denom=${encodeURIComponent(denom)}&pagination.limit=999${after}`,
			{ signal },
		)
		const holders = (page.denom_owners ?? []).flatMap((o) => {
			const amount = digits(o.balance?.amount)
			return amount ? [{ address: o.address, amount }] : []
		})
		key = page.pagination?.next_key ?? undefined
		return { holders, done: !key }
	}
}

function cw20Pager(contract: string): Pager {
	let key = CW20_BALANCES_START
	return async (signal) => {
		const page = await lcd<{ models?: { key: string; value: string }[]; pagination?: { next_key?: string | null } }>(
			`/cosmwasm/wasm/v1/contract/${contract}/state?pagination.limit=100&pagination.key=${encodeURIComponent(key)}`,
			{ signal },
		)
		const { holders, past } = cw20Holders(page.models ?? [])
		const next = page.pagination?.next_key
		if (next) key = next
		return { holders, done: past || !next }
	}
}

/** Every holder of a runup.fun coin, as our API has them; `missing`: the part of the supply nobody was found for yet. */
type RunupCoin = { supply: string; missing: string; owners: { address: string; amount: string }[] }

/** Undefined when the token isn't one. */
const runupCoin = (token: Hex, signal: AbortSignal) =>
	apiGet<RunupCoin>(`/memes/owners/${token}`, { signal }).catch((err) => {
		if (err instanceof ApiError && err.status === 404) return undefined
		throw err
	})

const LOOK_AGAIN_MS = 5_000

/** The ones known, then the ones our server finds while it reads the coin's transfers (minutes, the first time). */
function runupPager(token: Hex): Pager {
	const given = new Set<string>()
	return async (signal) => {
		if (given.size) await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS))
		const coin = await runupCoin(token, signal)
		const holders = (coin?.owners ?? []).flatMap((o) => {
			const injective = parseAccount(o.address)?.injective
			if (!injective || given.has(injective)) return []
			given.add(injective)
			return [{ address: injective, amount: BigInt(o.amount) }]
		})
		return { holders, done: !coin || coin.missing === '0' }
	}
}

function blockscoutPager(token: Hex): Pager {
	let cursor: Parameters<typeof blockscoutPage>[1]
	return async (signal) => {
		const page = await blockscoutPage<{ address: { hash: string }; value: string }>(`/tokens/${token}/holders`, cursor, signal).catch(onlyThere)
		const holders = page.items.flatMap((item) => {
			const injective = parseAccount(item.address.hash)?.injective
			const amount = digits(item.value)
			return injective && amount ? [{ address: injective, amount }] : []
		})
		cursor = page.next
		return { holders, done: !cursor }
	}
}
