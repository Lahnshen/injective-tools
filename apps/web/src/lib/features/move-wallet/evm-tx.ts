// A planned EVM transaction as the call sendEvmTx() sends: transfer() on a plain ERC-20; safeTransferFrom() on one NFT,
// or a batch of them for several of one collection.
import type { Hex } from 'viem'
import { evmTransferTx } from '$lib/features/nfts/transfer'
import { erc20TransferTx } from '$lib/features/portfolio/erc20'
import type { EvmTx } from './plan'

export function evmCall(tx: EvmTx, from: Hex, to: Hex): { to: Hex; data: Hex } {
	if ('erc20' in tx) return erc20TransferTx(tx.erc20.denom, to, tx.erc20.amount)
	const { standard, collection } = tx.nfts[0]!
	if (standard === 'cw721') throw new Error('A CW721 NFT moves in a Cosmos transaction.')
	return evmTransferTx(
		standard,
		collection,
		from,
		to,
		tx.nfts.map((n) => ({ tokenId: n.tokenId, amount: n.amount })),
	)
}
