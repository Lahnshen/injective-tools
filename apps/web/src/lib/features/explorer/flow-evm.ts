// The token moves of an EVM transaction. Its Cosmos transaction's events already hold every move of a bank-backed token
// (INJ, wINJ, a MultiVM token): those are its moves. A plain ERC-20, which lives only in its contract, shows only in the
// receipt's Transfer logs: those are added, except where a log repeats a bank move (a MultiVM token emits both).
import { getAddress } from 'viem'
import type { Move } from './flow'

/** keccak256("Transfer(address,address,uint256)"). */
export const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const ZERO = '0x0000000000000000000000000000000000000000'

export type EvmLog = { address: string; topics: string[]; data: string }

/** A 32-byte topic as the address it holds (lower case). */
const topicAddress = (topic: string) => `0x${topic.slice(-40).toLowerCase()}`

/**
 * ERC-20 Transfer logs as moves ('erc20:<contract>' tokens, written as the bank writes them: checksummed): three topics
 * and a 32-byte amount. An NFT's Transfer has its
 * id as a fourth topic and is left out. From the zero address is a mint, to it a burn.
 */
export function logMoves(logs: EvmLog[]): Move[] {
	const out: Move[] = []
	for (const log of logs) {
		if (log.topics.length !== 3 || log.topics[0]?.toLowerCase() !== TRANSFER_TOPIC || !/^0x[0-9a-fA-F]{64}$/.test(log.data)) continue
		const amount = BigInt(log.data)
		if (amount === 0n) continue
		const from = topicAddress(log.topics[1])
		const to = topicAddress(log.topics[2])
		out.push({ from: from === ZERO ? undefined : from, to: to === ZERO ? undefined : to, denom: `erc20:${getAddress(log.address)}`, amount })
	}
	return out
}

/**
 * The bank moves, then each log move that no bank move already stands for: not of a bank-backed token (`bankBacked`
 * says, by its lower-case contract: all of its moves are bank moves already), and not with the same sender, recipient and amount as
 * a bank move (`key` makes inj1… and 0x… one). Each bank move stands for one log move at most.
 */
export function mergeMoves(bank: Move[], logs: Move[], key: (address: string) => string, bankBacked: (contract: string) => boolean = () => false): Move[] {
	const k = (a: string | undefined) => (a === undefined ? '' : key(a))
	const unused = bank.map((m) => `${k(m.from)}>${k(m.to)}>${m.amount}`)
	const extra = logs.filter((m) => {
		if (bankBacked(m.denom.slice('erc20:'.length).toLowerCase())) return false
		const i = unused.indexOf(`${k(m.from)}>${k(m.to)}>${m.amount}`)
		if (i === -1) return true
		unused[i] = ''
		return false
	})
	return [...bank, ...extra]
}
