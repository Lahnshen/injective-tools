// Sending NFTs to another account: EVM collections with safeTransferFrom (sendEvmTx), several of one collection in one
// transaction (Talis721's multicall, ERC-1155's safeBatchTransferFrom); CW721 with transfer_nft (broadcast; its message is
// in transfer-msgs.ts, which needs sdk-ts).
import { encodeFunctionData, getAddress, parseAbi, type Hex } from 'viem'
import type { Recipient } from '$lib/features/portfolio/address'
import { deadline } from '$lib/deadline'
import { lcd } from '$lib/injective/rpc'
import { ENDPOINTS } from '$lib/injective/config'
import type { NftStandard, OwnedNft } from './types'

/**
 * At most this many NFTs in one EVM transaction: 200 of a Talis721 are about 3.5M gas and 40 KB of data (32 were
 * simulated on mainnet: 607,536 gas), well under what a block and MetaMask (128 KiB) take.
 */
export const MAX_EVM_NFTS = 200

/** Why this wallet can't send it (`evm`: it can send EVM transactions), or undefined when it can. */
export function whyNotSendable(n: Pick<OwnedNft, 'tokenId' | 'transferable' | 'standard'>, evm: boolean): string | undefined {
	// Without its number there's nothing to name in a transfer.
	if (!n.tokenId) return 'Its number couldn’t be read right now'
	if (!n.transferable) return 'The collection blocks transfers'
	if (n.standard !== 'cw721' && !evm) return 'Needs an EVM wallet'
}

/** The zero address and 0x…dEaD: a token sent there is burned, never a real recipient. */
export const isBurnAddress = (r: Recipient) => !!r.evm && /^0x(0{40}|0{36}dead)$/i.test(r.evm)

/** The node answered, with an error: for eth_call, the contract refused (a revert). */
class RpcError extends Error {
	constructor(
		message: string,
		readonly code: number | undefined,
	) {
		super(message)
	}
}

async function evmRpc<T>(method: string, params: unknown[]): Promise<T> {
	const res = await fetch(ENDPOINTS.evmRpc, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
		signal: deadline(12_000),
	})
	const body = (await res.json().catch(() => undefined)) as { result?: T; error?: { message?: string; code?: number } } | undefined
	if (body?.error) throw new RpcError(body.error.message ?? 'The Injective EVM node refused the call.', body.error.code)
	if (!body || body.result === undefined) throw new Error(`Injective EVM RPC answered ${res.status}.`)
	return body.result
}

/** Whether an address holds contract code on either side of Injective; 'unknown' when the nodes didn't answer. */
export async function addressKind(r: Recipient): Promise<'contract' | 'account' | 'unknown'> {
	if (!r.evm) return 'contract'
	const [evmCode, wasm] = await Promise.all([
		evmRpc<string>('eth_getCode', [r.evm, 'latest']).catch(() => undefined),
		lcd(`/cosmwasm/wasm/v1/contract/${r.inj}`).then(
			() => true,
			(err: unknown) => (/not found|no such contract/i.test(err instanceof Error ? err.message : '') ? false : undefined),
		),
	])
	if ((evmCode !== undefined && evmCode !== '0x') || wasm === true) return 'contract'
	return evmCode === undefined || wasm === undefined ? 'unknown' : 'account'
}

const erc721 = parseAbi(['function safeTransferFrom(address from, address to, uint256 tokenId)'])
/** Talis721's batch: each call is run on the collection itself, as the sender, all or nothing. */
const multicall = parseAbi(['function multicall(bytes[] data) returns (bytes[] results)'])
const erc1155 = parseAbi([
	'function safeTransferFrom(address from, address to, uint256 id, uint256 amount, bytes data)',
	'function safeBatchTransferFrom(address from, address to, uint256[] ids, uint256[] amounts, bytes data)',
])

export type EvmNftItem = { tokenId: string; amount: bigint }

/**
 * The EVM transaction that sends these tokens of one collection (`amount` of each, for an ERC-1155) from `from` to `to`:
 * one call for one token, a batch for several.
 */
export function evmTransferTx(standard: Exclude<NftStandard, 'cw721'>, collection: string, from: Hex, to: Hex, items: EvmNftItem[]): { to: Hex; data: Hex } {
	if (!items.length || items.length > MAX_EVM_NFTS) throw new Error(`One transaction sends 1 to ${MAX_EVM_NFTS} NFTs.`)
	let data: Hex
	if (standard === 'erc1155') {
		data =
			items.length === 1
				? encodeFunctionData({ abi: erc1155, functionName: 'safeTransferFrom', args: [from, to, BigInt(items[0]!.tokenId), items[0]!.amount, '0x'] })
				: encodeFunctionData({ abi: erc1155, functionName: 'safeBatchTransferFrom', args: [from, to, items.map((i) => BigInt(i.tokenId)), items.map((i) => i.amount), '0x'] })
	} else {
		const calls = items.map((i) => encodeFunctionData({ abi: erc721, functionName: 'safeTransferFrom', args: [from, to, BigInt(i.tokenId)] }))
		data = calls.length === 1 ? calls[0]! : encodeFunctionData({ abi: multicall, functionName: 'multicall', args: [calls] })
	}
	return { to: getAddress(collection), data }
}

/** The check of a transfer couldn't be made (the node didn't answer): not a refusal, so it can be tried again. */
export class CheckFailed extends Error {}

/** The collection refuses the transfer; `message` says why, shortly. */
export class TransferRefused extends Error {}

/**
 * Runs the transfer as an eth_call from the owner first, so a transfer the collection refuses (not transferable, a
 * recipient contract that can't take NFTs…) is explained before the wallet opens. Throws TransferRefused with a short
 * reason, or CheckFailed when the node gave no verdict.
 */
export async function simulateEvm(from: Hex, tx: { to: Hex; data: Hex }): Promise<void> {
	try {
		await evmRpc<string>('eth_call', [{ from, to: tx.to, data: tx.data }, 'latest'])
	} catch (err) {
		// A revert is JSON-RPC error 3 or -32000 "execution reverted…"; anything else (a timeout, a busy node) is no verdict.
		const message = err instanceof Error ? err.message : String(err)
		if (!(err instanceof RpcError) || !(err.code === 3 || /revert|invalid opcode/i.test(message))) throw new CheckFailed('Couldn’t check the transfer: the Injective EVM node didn’t answer. Try again.')
		throw new TransferRefused(`The collection would refuse this transfer${/execution reverted:?\s*$/i.test(message) ? '.' : `: ${message.replace(/^execution reverted:?\s*/i, '')}`}`)
	}
}
