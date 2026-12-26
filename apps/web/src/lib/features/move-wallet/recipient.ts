// What's known about the address everything goes to, before anything is sent: whether it's a contract (an account's keys
// can't spend from a contract's address) and whether it has ever been used (a new address is fine, as long as its keys
// are really yours).
import { accountTxs, wasmContract } from '$lib/features/explorer/api'
import { hasEvmCode } from '$lib/features/explorer/evm'
import type { Recipient } from '$lib/features/portfolio/address'
import { lcd } from '$lib/injective/rpc'
import { withTimeout } from '$lib/poll'

/** Each read may take this long; one that doesn't answer leaves its part unknown, and the rest still shows. */
const READ_MS = 12_000

type RecipientCheck = {
	kind: 'contract' | 'account' | 'unknown'
	/** The chain has an account for it: it has received or sent something. undefined: couldn't tell. */
	exists?: boolean
	/** Its last Cosmos transaction (ms), when it has one. */
	lastTxAt?: number
	/** How many transactions the explorer counts for it; undefined when it didn't answer. */
	txs?: number
}

export async function checkRecipient(r: Recipient, signal?: AbortSignal): Promise<RecipientCheck> {
	const bounded = <T>(read: Promise<T>) => withTimeout(read, READ_MS).catch(() => undefined)
	const [evmCode, wasm, exists, history] = await Promise.all([
		r.evm ? bounded(hasEvmCode(r.evm, signal)) : Promise.resolve(false),
		bounded(wasmContract(r.inj, signal).then((c) => !!c)),
		withTimeout(lcd(`/cosmos/auth/v1beta1/accounts/${r.inj}`, { signal }), READ_MS).then(
			() => true,
			(err: unknown) => (err instanceof Error && /not found/i.test(err.message) ? false : undefined),
		),
		bounded(accountTxs(r.inj, 0, 1, signal)),
	])
	// Code on either side of Injective makes it a contract (a 32-byte address always is one).
	const kind = !r.evm || evmCode || wasm ? 'contract' : evmCode === undefined || wasm === undefined ? 'unknown' : 'account'
	return { kind, exists, lastTxAt: history?.items[0]?.block_unix_timestamp, txs: history?.total }
}

/** The confirmation: the last 4 characters of the address, typed again (case doesn't matter). */
export const confirms = (typed: string, address: string) => typed.trim().length === 4 && address.trim().toLowerCase().endsWith(typed.trim().toLowerCase())
