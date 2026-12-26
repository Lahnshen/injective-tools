// The token movements of a Cosmos transaction, read from its events (like Etherscan's "Tokens transferred"): bank
// transfers, bank mints and burns, and CW20 transfers, mints and burns. Pure; one pass over the logs.
import { logIndex, type ExplorerEvent, type ExplorerTx } from './api'
import { parseCoins } from './describe/parts'

export type TransferKind = 'transfer' | 'mint' | 'burn'

export type Transfer = {
	/** The top-level message that emitted it (0-based). */
	msgIndex: number
	/** Absent for a mint. */
	from?: string
	/** Absent for a burn. */
	to?: string
	/** A bank denom, or 'cw20:<contract>' for a CW20 token (the token registry resolves both). */
	denom: string
	/** Base units. */
	amount: string
	kind: TransferKind
}

type Attribute = { key: string; value: string }

/**
 * An event's attributes split into records of `keys`. Before SDK 0.50 the logs merged every event of a type within a
 * message into one, so one `transfer` event can hold many recipient/sender/amount groups, and not always in that order
 * (contract-sent transfers list amount first). A record ends when it has every key, or when a key comes again.
 * Other attributes (msg_index, authz_msg_index) are skipped.
 */
function records(attributes: Attribute[], keys: readonly string[]): Record<string, string>[] {
	const out: Record<string, string>[] = []
	let current: Record<string, string> = {}
	const flush = () => {
		if (Object.keys(current).length) out.push(current)
		current = {}
	}
	for (const { key, value } of attributes) {
		if (!keys.includes(key)) continue
		if (key in current) flush()
		current[key] = value
		if (keys.every((k) => k in current)) flush()
	}
	flush()
	return out
}

/** One movement per coin of a coin string ('5inj,10peggy0x…'); zero amounts are skipped. */
function bankMoves(msgIndex: number, kind: TransferKind, coins: string | undefined, from?: string, to?: string): Transfer[] {
	return parseCoins(coins)
		.filter((c) => /^\d+$/.test(c.amount) && BigInt(c.amount) > 0n)
		.map((c) => ({ msgIndex, from, to, denom: c.denom, amount: c.amount, kind }))
}

const BANK_TRANSFER = ['recipient', 'sender', 'amount'] as const
const COINBASE = ['minter', 'amount'] as const
const BURN = ['burner', 'amount'] as const
const STAKE = ['delegator', 'amount'] as const

/** The module account that holds all staked INJ. */
const STAKING_POOL = 'inj1fl48vsnmsdzcv85q5d2q4z5ajdha8yu3lj7tt0'

/** cw20-base actions that move tokens (their `from`, `to` and `amount` attributes). */
const CW20_ACTIONS = new Map<string, TransferKind>([
	['transfer', 'transfer'],
	['send', 'transfer'],
	['transfer_from', 'transfer'],
	['send_from', 'transfer'],
	['mint', 'mint'],
	['burn', 'burn'],
	['burn_from', 'burn'],
])

/**
 * CW20 movements in a `wasm` event. One event can hold several contracts' actions (merged logs before SDK 0.50, as
 * above): each `_contract_address` starts a new action. Only cw20-base action names with an integer amount count, so a
 * contract's own "transfer" of native coins (an amount with a denom) or an NFT's (no amount) is left out.
 */
function cw20Moves(msgIndex: number, attributes: Attribute[]): Transfer[] {
	const out: Transfer[] = []
	let action: Record<string, string> | undefined
	const flush = () => {
		const a = action
		action = undefined
		const kind = a && CW20_ACTIONS.get(a.action)
		if (!a || !kind || !/^\d+$/.test(a.amount ?? '') || BigInt(a.amount) === 0n) return
		out.push({
			msgIndex,
			from: kind === 'mint' ? undefined : a.from || undefined,
			to: kind === 'burn' ? undefined : a.to || undefined,
			denom: `cw20:${a._contract_address}`,
			amount: a.amount,
			kind,
		})
	}
	for (const { key, value } of attributes) {
		if (key === '_contract_address') {
			flush()
			action = { _contract_address: value }
		} else if (action && !(key in action)) {
			action[key] = value
		}
	}
	flush()
	return out
}

function eventMoves(msgIndex: number, event: ExplorerEvent): Transfer[] {
	const attributes = event.attributes ?? []
	switch (event.type) {
		// coin_spent and coin_received repeat what transfer, coinbase, burn and delegate say: they are left out.
		case 'transfer':
			return records(attributes, BANK_TRANSFER).flatMap((r) => bankMoves(msgIndex, 'transfer', r.amount, r.sender, r.recipient))
		case 'coinbase':
			return records(attributes, COINBASE).flatMap((r) => bankMoves(msgIndex, 'mint', r.amount, undefined, r.minter))
		case 'burn':
			return records(attributes, BURN).flatMap((r) => bankMoves(msgIndex, 'burn', r.amount, r.burner, undefined))
		// Staking moves the coins without a transfer event. (Older versions of the chain left out by whom.)
		case 'delegate':
			return records(attributes, STAKE).flatMap((r) => (r.delegator ? bankMoves(msgIndex, 'transfer', r.amount, r.delegator, STAKING_POOL) : []))
		case 'wasm':
			return cw20Moves(msgIndex, attributes)
		default:
			return []
	}
}

/** Every token movement of a transaction, in event order across its messages. [] for a failed one (it has no logs). */
export function transfers(tx: ExplorerTx): Transfer[] {
	return (
		(tx.logs ?? [])
			.map((log) => ({ msgIndex: logIndex(log), events: log.events ?? [] }))
			// The explorer API can list a multi-message transaction's logs out of order; the chain ran them in order.
			.sort((a, b) => a.msgIndex - b.msgIndex)
			.flatMap(({ msgIndex, events }) => events.flatMap((event) => eventMoves(msgIndex, event)))
	)
}
