// The CW721 transfer, built as an sdk-ts message for broadcast(). Kept apart from transfer.ts so the portfolio loads
// sdk-ts only when the user sends a CW721 token: import this module with import() in the action.
import { MsgExecuteContractCompat } from '@injectivelabs/sdk-ts'

/** The CosmWasm message that sends a CW721 token. */
export const cw721TransferMsg = (sender: string, collection: string, recipient: string, tokenId: string) =>
	MsgExecuteContractCompat.fromJSON({ sender, contractAddress: collection, msg: { transfer_nft: { recipient, token_id: tokenId } } })
