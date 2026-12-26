// EVM reads for the approvals: many view calls at once through Multicall3, and which addresses are contracts.
import { decodeFunctionResult, encodeFunctionData, parseAbi, type Hex } from 'viem'
import { EVM_RPC } from '../../config'
import { evmRpc, postJson } from '../http'
import { mapLimit } from '../tokens/util'

/** Multicall3, at the same address on every EVM chain (Injective's included). */
const MULTICALL3: Hex = '0xcA11bde05977b3631167028862bE2a173976CA11'
const multicallAbi = parseAbi(['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[])'])
// Each call is a cheap view; 150 of them stay well under a node's eth_call gas cap.
const CHUNK = 150
const PARALLEL = 3

export type Call = { to: Hex; data: Hex }

async function aggregate(calls: Call[]): Promise<(Hex | undefined)[]> {
	const data = encodeFunctionData({ abi: multicallAbi, functionName: 'aggregate3', args: [calls.map((c) => ({ target: c.to, allowFailure: true, callData: c.data }))] })
	const raw = await evmRpc<Hex>('eth_call', [{ to: MULTICALL3, data }, 'latest'])
	const results = decodeFunctionResult({ abi: multicallAbi, functionName: 'aggregate3', data: raw })
	return results.map((r) => (r.success && r.returnData !== '0x' ? r.returnData : undefined))
}

/**
 * Every call's answer, in order; undefined where it reverted or returned nothing. A chunk that fails as a whole is
 * tried once more, then counts as reverted: a call left out is a right not shown, never a failed page.
 */
export async function multicall(calls: Call[]): Promise<(Hex | undefined)[]> {
	const chunks: Call[][] = []
	for (let i = 0; i < calls.length; i += CHUNK) chunks.push(calls.slice(i, i + CHUNK))
	const answers = await mapLimit(chunks, PARALLEL, async (chunk) => {
		for (let attempt = 0; ; attempt++) {
			try {
				return await aggregate(chunk)
			} catch (err) {
				if (attempt) {
					console.warn('approvals: multicall failed:', err instanceof Error ? err.message : err)
					return chunk.map(() => undefined)
				}
			}
		}
	})
	return answers.flat()
}

type RpcAnswer = { id: number; result?: Hex }

/** Which of `addresses` have code (contracts), in one JSON-RPC batch. Unknown (the call failed) counts as a contract. */
export async function hasCode(addresses: Hex[]): Promise<Map<string, boolean>> {
	const out = new Map<string, boolean>()
	if (!addresses.length) return out
	const body = addresses.map((a, id) => ({ jsonrpc: '2.0', id, method: 'eth_getCode', params: [a, 'latest'] }))
	const answers = await postJson<RpcAnswer[]>(EVM_RPC, body, {}, 8_000).catch(() => [] as RpcAnswer[])
	const byId = new Map(answers.map((r) => [r.id, r.result]))
	// Calling a personal wallet a contract hides a warning; the other way round would raise a false alarm. Neither is
	// good, but a failed read is rare and the next refresh reads it again.
	addresses.forEach((a, id) => out.set(a.toLowerCase(), byId.has(id) ? byId.get(id) !== '0x' : true))
	return out
}
