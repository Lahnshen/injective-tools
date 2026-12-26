// What a transaction page reads: the transaction by hash (Cosmos, else EVM with its Cosmos twin), its moves, the
// Cosmos details the explorer API leaves out, and the chain's height.
import { lcd } from '$lib/injective/rpc'
import { NotFound, cosmosTx, latestBlocks, type ExplorerTx, type ExplorerTxDetail } from '../api'
import { evmTx, type EvmTx } from '../evm'
import { registryToken } from '../evm-token'
import { cosmosTwin, evmHashOf } from '../evm-tx/cosmos-link'
import type { Move } from '../flow'
import { logMoves, mergeMoves } from '../flow-evm'
import { parseAddress } from '../links'
import { transfers } from '../transfers'

export type Found =
	/** evmHash: the EVM transaction it also is. */
	| { kind: 'cosmos'; tx: ExplorerTxDetail; evmHash?: string }
	/** cosmos: the Cosmos transaction it also is, in full; undefined when it couldn't be found (or it is pending). */
	| { kind: 'evm'; tx: EvmTx; cosmos?: ExplorerTxDetail }
	| { kind: 'missing' }

/** A transaction by its 0x… hash: the explorer API's Cosmos transaction, else the EVM node's. */
export async function findTx(hash: string, signal: AbortSignal): Promise<Found> {
	try {
		const tx = await cosmosTx(hash, signal)
		return { kind: 'cosmos', tx, evmHash: tx.messages?.map((_, i) => evmHashOf(tx, i)).find((h) => h !== undefined) }
	} catch (err) {
		if (!(err instanceof NotFound)) throw err
	}
	const tx = await evmTx(hash, signal)
	if (!tx) return { kind: 'missing' }
	if (tx.blockNumber === undefined) return { kind: 'evm', tx }
	// Its Cosmos twin holds its bank moves and the switch's other side; the page still works without it.
	const twin = await cosmosTwin(hash, tx.blockNumber, signal).catch(() => undefined)
	const cosmos = twin ? await cosmosTx(twin.hash, signal).catch(() => undefined) : undefined
	return { kind: 'evm', tx, cosmos }
}

/** A Cosmos transaction's token moves, from its events. */
export const cosmosMoves = (tx: ExplorerTx): Move[] => transfers(tx).map((t) => ({ from: t.from, to: t.to, denom: t.denom, amount: BigInt(t.amount) }))

const evmKey = (a: string) => parseAddress(a)?.evm.toLowerCase() ?? a.toLowerCase()

/**
 * An EVM transaction's token moves: its Cosmos twin's bank moves and the plain ERC-20s of its logs (flow-evm.ts). Without
 * the twin: the INJ it sent and its logs' transfers.
 */
export function evmMoves(tx: EvmTx, cosmos: ExplorerTxDetail | undefined): Move[] {
	if (!tx.receipt?.success) return []
	// A bank token's contract logs its moves too: they are that token's (its logo, its price).
	const own = (m: Move): Move => ({ ...m, denom: registryToken(m.denom.slice('erc20:'.length))?.denom ?? m.denom })
	const logs = logMoves(tx.receipt.logs)
	if (cosmos) {
		const bank = cosmosMoves(cosmos)
		const denoms = new Set(bank.map((m) => m.denom.toLowerCase()))
		// A token is bank-backed when the bank moved it under its erc20: denom, or under the denom the registry pairs it with.
		const backed = (contract: string) => denoms.has(`erc20:${contract}`) || denoms.has(registryToken(contract)?.denom.toLowerCase() ?? '')
		return mergeMoves(bank, logs, evmKey, backed).map((m) => (m.denom.startsWith('erc20:') ? own(m) : m))
	}
	const sent: Move[] = tx.value > 0n && tx.to ? [{ from: tx.from, to: tx.to, denom: 'inj', amount: tx.value }] : []
	return [...sent, ...logs.map(own)]
}

/** What the explorer API leaves out of a Cosmos transaction: each signer's sequence, its timeout and gas limit. */
export type CosmosExtra = { sequences: string[]; timeoutHeight?: number; gasLimit?: number; granter?: string }

export async function cosmosExtra(hash: string, signal: AbortSignal): Promise<CosmosExtra> {
	type Body = {
		tx?: { body?: { timeout_height?: string }; auth_info?: { signer_infos?: { sequence?: string }[]; fee?: { gas_limit?: string; granter?: string } } }
	}
	const { tx } = await lcd<Body>(`/cosmos/tx/v1beta1/txs/${hash.replace(/^0x/i, '').toUpperCase()}`, { signal })
	const timeout = Number(tx?.body?.timeout_height ?? 0)
	const gas = Number(tx?.auth_info?.fee?.gas_limit ?? 0)
	return {
		sequences: (tx?.auth_info?.signer_infos ?? []).map((s) => s.sequence ?? ''),
		timeoutHeight: timeout > 0 ? timeout : undefined,
		gasLimit: gas > 0 ? gas : undefined,
		granter: tx?.auth_info?.fee?.granter || undefined,
	}
}

/** The chain's latest height, for "1,203 blocks ago". */
export const latestHeight = async (signal: AbortSignal) => (await latestBlocks(1, signal))[0]?.height ?? 0

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 })
/** Gas used of the limit: "182,331 of 240,000"; past a million in short ("971.45K of 1.46M"), so it fits its cell. */
export function gasText(used: number | bigint, limit: number | bigint): string {
	const f = (n: number | bigint) => (Number(limit) >= 1_000_000 ? compact.format(Number(n)) : n.toLocaleString('en-US'))
	return `${f(used)} of ${f(limit)}`
}
