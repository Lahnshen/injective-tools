// An EVM receipt's logs in the shape the Logs list shows, with the events every token emits decoded here (Transfer,
// Approval, wINJ's Deposit and Withdrawal): what Blockscout would decode, without it. Others are named later from the
// signature database (`namedLogs`).
import { decodeEventLog, encodeAbiParameters, encodeEventTopics, parseAbi, parseAbiItem, type AbiEvent, type Hex } from 'viem'
import type { RpcLog } from '../evm'
import type { BsLog, BsLogParam } from '../evm-tx/log-types'
import { plainValue } from '../signatures'

const EVENTS = parseAbi([
	'event Transfer(address indexed from, address indexed to, uint256 value)',
	'event Approval(address indexed owner, address indexed spender, uint256 value)',
	'event Deposit(address indexed dst, uint256 wad)',
	'event Withdrawal(address indexed src, uint256 wad)',
])

/** The event's signature, as Blockscout writes it: 'Transfer(address indexed from, address indexed to, uint256 value)'. */
const callOf = (event: AbiEvent) =>
	`${event.name}(${event.inputs.map((i) => [i.type, i.indexed && 'indexed', i.name].filter(Boolean).join(' ')).join(', ')})`

/** The log as `event`; null when it isn't one: encoding the values again must give back its topics and data. */
function decodeAs(event: AbiEvent, log: Pick<RpcLog, 'topics' | 'data'>): BsLog['decoded'] {
	try {
		const { args } = decodeEventLog({ abi: [event], topics: log.topics as [Hex, ...Hex[]], data: log.data, strict: true })
		const values = event.inputs.map((p, i) => (args as unknown as Record<string, unknown>)[p.name || i])
		const topicArgs = event.inputs.flatMap((p, i) => (p.indexed ? [values[i]] : []))
		const topics = encodeEventTopics({ abi: [event], eventName: event.name, args: topicArgs } as Parameters<typeof encodeEventTopics>[0])
		const unindexed = event.inputs.filter((p) => !p.indexed)
		const data = unindexed.length ? encodeAbiParameters(unindexed, event.inputs.flatMap((p, i) => (p.indexed ? [] : [values[i]]))) : '0x'
		const same = (a: readonly (Hex | Hex[] | null)[], b: readonly (Hex | null)[]) => a.length === b.length && a.every((t, i) => typeof t === 'string' && t.toLowerCase() === b[i]?.toLowerCase())
		if (!same(topics, log.topics) || data.toLowerCase() !== log.data.toLowerCase()) return null
		const parameters: BsLogParam[] = event.inputs.map((p, i) => ({ name: p.name ?? '', type: p.type, indexed: !!p.indexed, value: plainValue(values[i]) }))
		return { method_call: callOf(event), method_id: log.topics[0]!.slice(0, 10), parameters }
	} catch {
		return null
	}
}

function decode(log: RpcLog): BsLog['decoded'] {
	// An NFT's Transfer has its id in a topic: not this ERC-20 one, it stays raw.
	for (const event of EVENTS) {
		const decoded = decodeAs(event, log)
		if (decoded) return decoded
	}
	return null
}

export function receiptLogs(logs: RpcLog[]): BsLog[] {
	return logs.map((log) => ({
		index: Number(log.logIndex),
		address: { hash: log.address, name: null, is_contract: true },
		topics: log.topics,
		data: log.data,
		decoded: decode(log),
	}))
}

/** The topic0s of the logs nobody decoded: what to ask the signature database. */
export const unnamedTopics = (logs: BsLog[]) => [...new Set(logs.flatMap((l) => (!l.decoded && !l.signature && l.topics[0] ? [l.topics[0].toLowerCase()] : [])))]

/**
 * A log decoded with a signature from the database ("Swap(address,uint256)"). It doesn't say which parameters are in
 * topics: when all of them are, or none (the count of topics tells), it decodes; otherwise only the signature is known.
 */
export function decodeLog(log: Pick<BsLog, 'topics' | 'data'>, signature: string): { decoded: BsLog['decoded'] } | { signature: string } {
	const topics = log.topics.filter((t): t is Hex => t !== null)
	let event: AbiEvent
	try {
		event = parseAbiItem(`event ${signature}`) as AbiEvent
	} catch {
		return { signature }
	}
	const indexed = topics.length - 1
	const n = event.inputs.length
	if (indexed !== 0 && indexed !== n) return { signature }
	const placed: AbiEvent = { ...event, inputs: event.inputs.map((p) => ({ ...p, indexed: indexed === n })) }
	const decoded = decodeAs(placed, { topics, data: log.data })
	return decoded ? { decoded } : { signature }
}

/** The logs again, those nobody decoded named (and decoded where it can be) with the database's signatures by topic. */
export function namedLogs(logs: BsLog[], events: Record<string, string>): BsLog[] {
	return logs.map((log) => {
		const signature = !log.decoded && log.topics[0] ? events[log.topics[0].toLowerCase()] : undefined
		return signature ? { ...log, ...decodeLog(log, signature) } : log
	})
}
