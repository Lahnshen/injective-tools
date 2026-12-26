// NFTs an EVM call sends: ERC-721's safeTransferFrom, ERC-1155's one or many, and the batch this app sends for several of
// one Talis collection (a multicall of safeTransferFrom calls: features/nfts/transfer.ts).
import { decodeFunctionData, parseAbi, type Address, type Hex } from 'viem'

const abi = parseAbi([
	'function safeTransferFrom(address from, address to, uint256 tokenId)',
	'function safeTransferFrom(address from, address to, uint256 tokenId, bytes data)',
	'function safeTransferFrom(address from, address to, uint256 id, uint256 value, bytes data)',
	'function safeBatchTransferFrom(address from, address to, uint256[] ids, uint256[] values, bytes data)',
	'function multicall(bytes[] data)',
])

/** `ids`: the tokens sent; `count`: how many NFTs that is (an ERC-1155 token has copies). */
export type NftSend = { from: Address; to: Address; ids: readonly bigint[]; count: bigint }

const sum = (list: readonly bigint[]) => list.reduce((total, n) => total + n, 0n)

/**
 * The NFTs a call's input sends, all from one address to another; undefined when it does anything else (a batch with
 * another call in it, or with two recipients, too). `batched`: it's a call inside a batch, which can't hold a batch.
 */
export function nftSend(input: Hex, batched = false): NftSend | undefined {
	try {
		const call = decodeFunctionData({ abi, data: input })
		if (call.functionName === 'safeBatchTransferFrom') {
			const [from, to, ids, counts] = call.args
			return ids.length && ids.length === counts.length ? { from, to, ids, count: sum(counts) } : undefined
		}
		if (call.functionName === 'safeTransferFrom') {
			const [from, to, id] = call.args
			return { from, to, ids: [id], count: call.args.length === 5 ? call.args[3] : 1n }
		}
		if (batched) return
		const sends = call.args[0].map((data) => nftSend(data, true))
		const first = sends[0]
		if (!first || !sends.every((s): s is NftSend => s?.from === first.from && s.to === first.to)) return
		return { from: first.from, to: first.to, ids: sends.flatMap((s) => s.ids), count: sum(sends.map((s) => s.count)) }
	} catch {
		return undefined // none of these methods
	}
}
