// Which EVM events give someone a right over the account's tokens, and what they name. The events only say who was
// approved once: what each still allows is read on chain afterwards (approvals.ts), so a later revoke drops it there.
import { getAddress, toEventSelector, type Hex } from 'viem'
import type { EvmLog } from './protobuf'

/** Uniswap's canonical Permit2 (the same address on every chain). */
export const PERMIT2: Hex = '0x000000000022D473030F116dDEE9F6B43aC78BA3'

export const TOPICS = {
	/** ERC-20 Approval(owner, spender, value); ERC-721 has the same topic with the token id as a fourth topic. */
	approval: toEventSelector('Approval(address,address,uint256)'),
	approvalForAll: toEventSelector('ApprovalForAll(address,address,bool)'),
	/** Permit2's own Approval(owner, token, spender, amount, expiration) and Permit(…, nonce). */
	permit2Approval: toEventSelector('Approval(address,address,address,uint160,uint48)'),
	permit2Permit: toEventSelector('Permit(address,address,address,uint160,uint48,uint48)'),
	transfer: toEventSelector('Transfer(address,address,uint256)'),
} as const

/**
 * A right someone may still have, to be checked on chain: an ERC-20 allowance, a Permit2 allowance, an operator over a
 * whole collection, or (with `tokenId`) one NFT.
 */
export type Candidate = { kind: 'erc20' | 'permit2' | 'operator'; token: Hex; spender: Hex; tokenId?: string }

/** The address in an indexed topic (32 bytes, the address in the last 20); undefined when the topic isn't one. */
export function topicAddress(topic: string | undefined): Hex | undefined {
	if (!topic || !/^0x0{24}[0-9a-fA-F]{40}$/.test(topic)) return undefined
	return getAddress(`0x${topic.slice(26)}`)
}

const ZERO = '0x0000000000000000000000000000000000000000'
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** The right a log gave away from `owner`, if it gave one. */
export function candidateOf(log: EvmLog, owner: Hex): Candidate | undefined {
	const [topic0, t1, t2, t3] = log.topics
	if (!topic0 || !same(topicAddress(t1) ?? ZERO, owner) || !/^0x[0-9a-fA-F]{40}$/.test(log.address)) return undefined
	const emitter = getAddress(log.address)

	if (same(emitter, PERMIT2)) {
		if (!same(topic0, TOPICS.permit2Approval) && !same(topic0, TOPICS.permit2Permit)) return undefined
		const token = topicAddress(t2)
		const spender = topicAddress(t3)
		return token && spender ? { kind: 'permit2', token, spender } : undefined
	}
	if (same(topic0, TOPICS.approval)) {
		const spender = topicAddress(t2)
		if (!spender) return undefined
		if (log.topics.length === 3) return { kind: 'erc20', token: emitter, spender }
		// ERC-721: one item. Approving the zero address clears it.
		if (log.topics.length === 4 && !same(spender, ZERO) && /^0x[0-9a-fA-F]{64}$/.test(t3)) return { kind: 'operator', token: emitter, spender, tokenId: BigInt(t3).toString() }
		return undefined
	}
	if (same(topic0, TOPICS.approvalForAll) && log.topics.length === 3) {
		const operator = topicAddress(t2)
		return operator ? { kind: 'operator', token: emitter, spender: operator } : undefined
	}
	return undefined
}

/** A token the owner received or sent (an ERC-20 Transfer with 3 topics): worth checking against the known spenders. */
export function transferredToken(log: EvmLog, owner: Hex): Hex | undefined {
	const [topic0, from, to] = log.topics
	if (log.topics.length !== 3 || !same(topic0 ?? '', TOPICS.transfer) || !/^0x[0-9a-fA-F]{40}$/.test(log.address)) return undefined
	return same(topicAddress(from) ?? ZERO, owner) || same(topicAddress(to) ?? ZERO, owner) ? getAddress(log.address) : undefined
}

/** One key per right: the same approval seen twice (in the scan and the known pairs) is checked once. */
export const candidateKey = (c: Candidate) => `${c.kind}:${c.token.toLowerCase()}:${c.spender.toLowerCase()}:${c.tokenId ?? ''}`

/** 2^96: above any real amount of any token, below the "max uint" every app asks for. */
const HUGE = 2n ** 96n

/** Unlimited: at least 2^96, or more than 1,000 times the token's supply (when it's known). */
export const isUnlimited = (allowance: bigint, supply?: bigint) => allowance >= HUGE || (!!supply && supply > 0n && allowance > supply * 1000n)
