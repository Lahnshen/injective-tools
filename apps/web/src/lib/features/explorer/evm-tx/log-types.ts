// An EVM transaction's event logs, in the shape Blockscout gives them (and evm-logs.ts makes of a receipt's).
import type { BsAddress, BsParam } from '../evm'
import type { Hex } from 'viem'

/** A decoded argument of an event: Blockscout's BsParam, and whether it sits in a topic. */
export type BsLogParam = BsParam & { indexed: boolean }

export type BsLog = {
	index: number
	/** The contract that emitted it. */
	address: BsAddress
	/** topic0 is the event's signature hash; Blockscout pads the list to four with nulls. */
	topics: (Hex | null)[]
	data: Hex
	/** Absent when Blockscout knows neither the contract's ABI nor the event's signature. */
	decoded: { method_call: string; method_id: string; parameters: BsLogParam[] } | null
	/**
	 * The event's signature from the signature database ("Swap(address,uint256,bool)") when it couldn't be decoded with
	 * it: it doesn't say which parameters are in topics.
	 */
	signature?: string
}
