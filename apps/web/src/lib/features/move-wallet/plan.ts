// How everything chosen goes to the new address in as few signatures as possible. Pure: the messages themselves are built
// in plan-msgs.ts (sdk-ts), and simulating, splitting and sending happen in mover.svelte.ts.
//
// - Cosmos side: bank coins (INJ, tokenfactory, IBC, Peggy, MultiVM ERC-20s) in one MsgSend, sorted by denom as the chain
//   wants its Coins; a CW20 `transfer` per CW20 and a `transfer_nft` per CW721. When the contract messages are too many
//   for one transaction, they go first in transactions of their own, and the MsgSend with INJ goes in the last one, so
//   INJ pays every fee before it leaves.
// - EVM side: each plain ERC-20 is a transaction of its own; the NFTs of one collection go together (a batch call, up to
//   200 a transaction). They're sent before the Cosmos ones (they need INJ for gas too).
import { GAS_RESERVE } from '$lib/injective/gas'
import { INJ_DENOM } from '$lib/injective/config'
import { MAX_EVM_NFTS } from '$lib/features/nfts/transfer'
import type { NftStandard } from '$lib/features/nfts/types'

export type Coin = { denom: string; amount: bigint }
/** A CW20 balance; `denom` is the token id 'cw20:<contract>'. */
export type Cw20 = { denom: string; contract: string; amount: bigint }
export type Nft = { standard: NftStandard; collection: string; collectionName: string; tokenId: string; name: string; amount: bigint }

/** What was chosen, as the wallet holds it now. INJ is apart: its amount is decided last, from the fee. */
export type Selection = {
	coins: Coin[]
	cw20: Cw20[]
	cw721: Nft[]
	erc20: Coin[]
	evmNfts: Nft[]
	/** INJ is moved too. */
	inj: boolean
}

export type CosmosTx = { kind: 'cosmos'; coins: Coin[]; cw20: Cw20[]; nfts: Nft[]; inj: boolean }
/** A plain ERC-20, or NFTs of one collection (MAX_EVM_NFTS at most). */
export type EvmTx = { kind: 'evm'; erc20: Coin } | { kind: 'evm'; nfts: Nft[] }
export type PlannedTx = CosmosTx | EvmTx

/**
 * How many contract messages one Cosmos transaction starts with. A CW20 transfer or an NFT transfer costs about
 * 150–250k gas, so 100 stay far under the 75M a transaction may hold; a simulation that says more splits it again.
 */
const MAX_CONTRACT_MSGS = 100

/** The chain's order for Coins: by denom, byte by byte. */
export const sortCoins = (coins: Coin[]) => [...coins].sort((a, b) => (a.denom < b.denom ? -1 : a.denom > b.denom ? 1 : 0))

export function planMove(sel: Selection, maxMsgs = MAX_CONTRACT_MSGS): PlannedTx[] {
	const evm: EvmTx[] = [...sel.erc20.map((erc20) => ({ kind: 'evm' as const, erc20 })), ...byCollection(sel.evmNfts).map((nfts) => ({ kind: 'evm' as const, nfts }))]
	const coins = sortCoins(sel.coins.filter((c) => c.amount > 0n && c.denom !== INJ_DENOM))
	const contracts: (Cw20 | Nft)[] = [...sel.cw20.filter((c) => c.amount > 0n), ...sel.cw721]
	const cosmos: CosmosTx[] = []
	for (let i = 0; i < contracts.length; i += maxMsgs) cosmos.push(cosmosTx(contracts.slice(i, i + maxMsgs)))
	if (coins.length || sel.inj) {
		// The coins and INJ go in the last transaction, with the last contract messages when there's room.
		const last = cosmos.at(-1)
		if (last && last.cw20.length + last.nfts.length < maxMsgs) Object.assign(last, { coins, inj: sel.inj })
		else cosmos.push({ kind: 'cosmos', coins, cw20: [], nfts: [], inj: sel.inj })
	}
	return [...evm, ...cosmos]
}

/** EVM NFTs by collection, in the order they come, each collection cut into transactions of `max`. */
export function byCollection(nfts: Nft[], max = MAX_EVM_NFTS): Nft[][] {
	const groups = new Map<string, Nft[]>()
	for (const n of nfts) {
		const key = n.collection.toLowerCase()
		groups.set(key, [...(groups.get(key) ?? []), n])
	}
	return [...groups.values()].flatMap((group) => Array.from({ length: Math.ceil(group.length / max) }, (_, i) => group.slice(i * max, (i + 1) * max)))
}

/**
 * The NFTs of one EVM transaction the collection takes, and those it refuses with why: one that is locked mustn't hold up
 * the others. `simulate` throws for a transfer that wouldn't go; `refusal` says why when that's the collection's doing,
 * and undefined when it isn't (the node didn't answer): then the error is thrown on, and the check fails as a whole.
 */
export async function narrowNfts(nfts: Nft[], simulate: (nfts: Nft[]) => Promise<void>, refusal: (err: unknown) => string | undefined): Promise<{ keep: Nft[]; left: { nft: Nft; why: string }[] }> {
	const why = new Map<Nft, string>()
	const bad = await findFailing(nfts, async (subset) => {
		try {
			await simulate(subset)
			return true
		} catch (err) {
			const reason = refusal(err)
			if (reason === undefined) throw err
			if (subset.length === 1) why.set(subset[0]!, reason)
			return false
		}
	})
	return { keep: nfts.filter((n) => !bad.includes(n)), left: bad.map((nft) => ({ nft, why: why.get(nft)! })) }
}

const isCw20 = (item: Cw20 | Nft): item is Cw20 => 'contract' in item

function cosmosTx(items: (Cw20 | Nft)[], coins: Coin[] = [], inj = false): CosmosTx {
	return { kind: 'cosmos', coins, cw20: items.filter(isCw20), nfts: items.filter((i): i is Nft => !isCw20(i)), inj }
}

/** One thing a Cosmos transaction moves, so that a simulation that fails can be narrowed down to it. */
export type Item = { type: 'coin'; coin: Coin } | { type: 'cw20'; cw20: Cw20 } | { type: 'nft'; nft: Nft }

export const itemsOf = (tx: CosmosTx): Item[] => [
	...tx.cw20.map((cw20): Item => ({ type: 'cw20', cw20 })),
	...tx.nfts.map((nft): Item => ({ type: 'nft', nft })),
	...tx.coins.map((coin): Item => ({ type: 'coin', coin })),
]

/** A transaction that moves only these items (INJ as `inj` says). */
export const withItems = (items: Item[], inj: boolean): CosmosTx => ({
	kind: 'cosmos',
	coins: sortCoins(items.flatMap((i) => (i.type === 'coin' ? [i.coin] : []))),
	cw20: items.flatMap((i) => (i.type === 'cw20' ? [i.cw20] : [])),
	nfts: items.flatMap((i) => (i.type === 'nft' ? [i.nft] : [])),
	inj,
})

/**
 * A transaction that needs more gas than one may hold, in two: the contract messages halved, the coins and INJ with the
 * second half (so INJ stays last). With no contract messages, the coins are halved. Undefined when it can't be split.
 */
export function split(tx: CosmosTx): [CosmosTx, CosmosTx] | undefined {
	const contracts: (Cw20 | Nft)[] = [...tx.cw20, ...tx.nfts]
	if (contracts.length > 1 || (contracts.length === 1 && (tx.coins.length || tx.inj))) {
		const mid = Math.ceil(contracts.length / 2)
		const first = contracts.length === 1 ? contracts : contracts.slice(0, mid)
		const second = contracts.length === 1 ? [] : contracts.slice(mid)
		return [cosmosTx(first), cosmosTx(second, tx.coins, tx.inj)]
	}
	if (tx.coins.length > 1) {
		const mid = Math.ceil(tx.coins.length / 2)
		return [cosmosTx([], tx.coins.slice(0, mid)), cosmosTx([], tx.coins.slice(mid), tx.inj)]
	}
}

/**
 * The items that make `ok` fail, by halving: a paused or restricted token makes the whole transaction fail, and is found
 * in about 2·log2(n) simulations instead of n.
 */
export async function findFailing<T>(items: T[], ok: (subset: T[]) => Promise<boolean>): Promise<T[]> {
	if (!items.length || (await ok(items))) return []
	if (items.length === 1) return items
	const mid = Math.ceil(items.length / 2)
	return [...(await findFailing(items.slice(0, mid), ok)), ...(await findFailing(items.slice(mid), ok))]
}

/** A fee with room to spare: what a simulation said, × 1.2. */
export const padFee = (fee: bigint) => (fee * 12n + 9n) / 10n

/**
 * The INJ the last transaction sends: the balance less its fee (× 1.2), and less what's kept for later fees unless
 * everything goes. Never below zero.
 */
export function injToSend(balance: bigint, fee: bigint, moveAll: boolean): bigint {
	const left = balance - padFee(fee) - (moveAll ? 0n : GAS_RESERVE)
	return left > 0n ? left : 0n
}

/** How many tokens and NFTs a transaction moves (INJ is a token). */
export function countOf(tx: PlannedTx): { tokens: number; nfts: number } {
	if (tx.kind === 'evm') return 'erc20' in tx ? { tokens: 1, nfts: 0 } : { tokens: 0, nfts: tx.nfts.length }
	return { tokens: tx.coins.length + tx.cw20.length + (tx.inj ? 1 : 0), nfts: tx.nfts.length }
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** "14 tokens and 3 NFTs" */
export function whatOf({ tokens, nfts }: { tokens: number; nfts: number }): string {
	const parts = [tokens ? plural(tokens, 'token') : '', nfts ? plural(nfts, 'NFT') : ''].filter(Boolean)
	return parts.join(' and ')
}

/** "3 signatures: 1 for 14 tokens and 3 NFTs, 1 for an ERC-20, 1 for 35 EVM NFTs" */
export function summary(plan: PlannedTx[]): string {
	if (!plan.length) return 'Nothing to move'
	const cosmos = plan.filter((t): t is CosmosTx => t.kind === 'cosmos')
	const erc20 = plan.filter((t) => t.kind === 'evm' && 'erc20' in t).length
	const nftTxs = plan.filter((t) => t.kind === 'evm' && 'nfts' in t)
	const evmNfts = nftTxs.reduce((n, t) => n + countOf(t).nfts, 0)
	const parts: string[] = []
	if (cosmos.length) {
		const total = cosmos.map(countOf).reduce((a, b) => ({ tokens: a.tokens + b.tokens, nfts: a.nfts + b.nfts }))
		parts.push(`${cosmos.length} for ${whatOf(total)}`)
	}
	if (erc20) parts.push(`${erc20} for ${erc20 === 1 ? 'an ERC-20' : `${erc20} ERC-20s`}`)
	if (nftTxs.length) parts.push(`${nftTxs.length} for ${evmNfts === 1 ? 'an EVM NFT' : `${evmNfts} EVM NFTs`}`)
	// One kind of transaction says it in one go: "1 signature for 6 tokens".
	if (parts.length === 1) return `${plural(plan.length, 'signature')} ${parts[0]!.replace(/^\d+ /, '')}`
	return `${plural(plan.length, 'signature')}: ${parts.join(', ')}`
}
