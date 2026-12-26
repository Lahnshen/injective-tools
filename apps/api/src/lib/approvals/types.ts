// The /api/approvals answer. apps/web/src/lib/features/approvals/types.ts mirrors it (keep the two in step).

export type Approval = {
	/** operator: setApprovalForAll on a collection, or with `tokenId` one NFT. */
	kind: 'erc20' | 'permit2' | 'operator' | 'cw20'
	/** The ERC-20 or collection 0x address, or the CW20's inj1 address. */
	token: string
	/** The app's id of the token (a bank denom, erc20:0x…, cw20:inj1…), when it is a token. */
	denom?: string
	symbol?: string
	name?: string
	decimals?: number
	/** One NFT of the collection (an ERC-721 approve still set); absent for a whole collection. */
	tokenId?: string
	/** 0x… (cw20: inj1…). */
	spender: string
	/** A contract this app knows, else its verified name when Blockscout answers. */
	spenderName?: string
	spenderIsContract: boolean
	/** What it allows now, base units, decimal string; '1' for an operator. */
	allowance: string
	unlimited: boolean
	/** ms: Permit2 and CW20 allowances with an expiry. */
	expiresAt?: number
	/** What the account holds of it now (NFTs: items of the collection); at risk is min(balance, allowance). */
	balance: string
	/** The newest of the account's transactions that set it (EVM hash). */
	lastTx?: { hash: string; time: number }
}

export type Approvals = {
	address: { injective: string; evm: string }
	approvals: Approval[]
	/** How many of the account's EVM transactions were read; complete: all of them. */
	scanned: { txs: number; complete: boolean }
	/** Whether Blockscout's logs answered (it adds approvals older than the scan). */
	logs: boolean
	at: number
}
