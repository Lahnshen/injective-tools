// The Contract tab's reads: from Injective EVM's JSON-RPC its bytecode, where a proxy forwards calls, the functions its
// bytecode has and its view functions' results; from Blockscout, when it answers, its verified source and ABI (and its
// implementation's, for a proxy).
import type { Abi, Hex } from 'viem'
import { deadline } from '$lib/deadline'
import { ENDPOINTS } from '$lib/injective/config'
import { EvmRevert } from '$lib/injective/rpc'
import { blockscout } from '../evm'
import { bytecodeSelectors, cloneTarget, standardAbi, wordAddress } from './selectors'

const TIMEOUT_MS = 20_000
/** eth_calls per JSON-RPC batch: one request for a usual contract, small enough for the public node. */
const BATCH = 25

/** A constructor argument as Blockscout decodes it: the value (nested arrays for tuples), then its ABI parameter. */
export type BsConstructorArg = [value: unknown, param: { name?: string; type: string; components?: unknown[] }]

/** Blockscout's /smart-contracts/<address>. An unverified contract has only bytecode and proxy fields (no is_verified). */
export type BsSmartContract = {
	is_verified?: boolean
	is_partially_verified?: boolean
	name?: string | null
	language?: string | null
	compiler_version?: string | null
	optimization_enabled?: boolean | null
	optimization_runs?: number | null
	evm_version?: string | null
	license_type?: string | null
	verified_at?: string | null
	source_code?: string | null
	file_path?: string | null
	additional_sources?: { file_path: string; source_code: string }[] | null
	abi?: Abi | null
	constructor_args?: Hex | null
	decoded_constructor_args?: BsConstructorArg[] | null
	proxy_type?: string | null
	implementations?: { address_hash: Hex; name: string | null }[] | null
}

/** What the Contract tab shows: the contract, and for a proxy its (first) implementation. */
export type ContractData = {
	/** Blockscout's answer; empty when it has none or didn't answer. */
	contract: BsSmartContract
	/** False when Blockscout didn't answer: whether the source is verified isn't known. */
	lookedUp: boolean
	/** The proxy's implementation and its verified ABI (undefined when it isn't verified). */
	implementation?: { address: Hex; name: string | null; abi?: Abi }
	/** How it forwards calls (proxyLabel's keys): Blockscout's word, else what its code and storage say. */
	proxyType?: string
	/** Size of the deployed bytecode in bytes. */
	bytecodeSize: number
	/** Without a verified ABI: the selectors in its bytecode (its implementation's, for a proxy). */
	selectors?: string[]
	/** Without a verified ABI: a token standard's, when its functions are all there (see standardAbi). */
	guessed?: { standard: string; abi: Abi }
}

// Storage slots that hold a proxy's implementation (EIP-1967, and the OpenZeppelin slot older proxies like USDC's use)
// or its beacon (EIP-1967), whose implementation() says where calls go.
const IMPLEMENTATION_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc'
const BEACON_SLOT = '0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50'
const OZ_SLOT = '0x7050c9e0f4ca769c69bd3a8ef740bc37934f8e2c036e5a723fd8ee048ed3f8c3'
const IMPLEMENTATION_CALL = '0x5c60da1b' // implementation()

/** Blockscout's view, or undefined when it doesn't answer: it is an extra, the node is enough. */
const blockscoutContract = (address: Hex, signal?: AbortSignal) =>
	blockscout<BsSmartContract>(`/smart-contracts/${address}`, signal).then(
		(c) => ({ contract: c ?? {}, lookedUp: true }),
		(err: unknown) => {
			if (signal?.aborted) throw err
			return { contract: {} as BsSmartContract, lookedUp: false }
		},
	)

/** One JSON-RPC result, or the error that came instead. */
function resultOf(answer: RpcAnswer | undefined): Hex {
	if (answer?.result === undefined || answer.error) throw new Error(answer?.error?.message ?? 'Injective EVM RPC gave no answer.')
	return answer.result
}

/** What the node says: the code, and where a proxy forwards calls. */
async function fromNode(address: Hex, signal?: AbortSignal): Promise<{ code: Hex; proxy?: { type: string; implementation: Hex } }> {
	const answers = await rpcBatch(
		[
			{ method: 'eth_getCode', params: [address, 'latest'] },
			...[IMPLEMENTATION_SLOT, BEACON_SLOT, OZ_SLOT].map((slot) => ({ method: 'eth_getStorageAt', params: [address, slot, 'latest'] })),
		],
		signal,
	)
	const code = resultOf(answers[0])
	const slot = (i: number) => (answers[i]?.result ? wordAddress(answers[i].result) : undefined)
	const clone = cloneTarget(code)
	if (clone) return { code, proxy: { type: 'eip1167', implementation: clone } }
	const direct = slot(1)
	if (direct) return { code, proxy: { type: 'eip1967', implementation: direct } }
	const beacon = slot(2)
	if (beacon) {
		const [answer] = await rpcBatch([{ method: 'eth_call', params: [{ to: beacon, data: IMPLEMENTATION_CALL }, 'latest'] }], signal)
		const implementation = wordAddress(answer?.result)
		if (implementation) return { code, proxy: { type: 'eip1967_beacon', implementation } }
	}
	const oz = slot(3)
	if (oz) return { code, proxy: { type: 'eip1967_oz', implementation: oz } }
	return { code }
}

/**
 * The contract as the node and Blockscout know it. The node always: its bytecode's size, whether it is a proxy and of
 * what, and, without a verified ABI, the functions in its bytecode (its implementation's). Blockscout when it answers:
 * the verified source and ABI, its implementation's.
 */
export async function loadContract(address: Hex, signal?: AbortSignal): Promise<ContractData> {
	const [{ contract, lookedUp }, node] = await Promise.all([blockscoutContract(address, signal), fromNode(address, signal)])
	const known = contract.implementations?.[0]
	const implAddress = known?.address_hash ?? node.proxy?.implementation
	const implContract = implAddress && lookedUp ? await blockscoutContract(implAddress, signal) : undefined
	const implementation = implAddress
		? {
				address: implAddress,
				name: known?.name ?? implContract?.contract.name ?? null,
				abi: implContract?.contract.is_verified && implContract.contract.abi?.length ? implContract.contract.abi : undefined,
			}
		: undefined
	const verified = (contract.is_verified && contract.abi?.length) || implementation?.abi
	let selectors: string[] | undefined
	if (!verified) {
		const code = implementation ? resultOf((await rpcBatch([{ method: 'eth_getCode', params: [implementation.address, 'latest'] }], signal))[0]) : node.code
		selectors = bytecodeSelectors(code)
	}
	return {
		contract,
		lookedUp,
		implementation,
		proxyType: contract.proxy_type ?? node.proxy?.type,
		bytecodeSize: (node.code.length - 2) / 2,
		selectors,
		guessed: selectors && standardAbi(selectors),
	}
}

type RpcAnswer = { id: number; result?: Hex; error?: { message?: string; data?: unknown } }

/**
 * A JSON-RPC batch; one answer per call, in order. The public node sometimes fails a whole request (a gateway error,
 * a dropped connection) or single calls ("header not found", "Unavailable"): those are retried twice, a revert never is.
 */
async function rpcBatch(calls: { method: string; params: unknown[] }[], signal?: AbortSignal): Promise<RpcAnswer[]> {
	const answers: (RpcAnswer | undefined)[] = calls.map(() => undefined)
	for (let attempt = 0; ; attempt++) {
		const pending = calls.flatMap((_, i) => (answers[i] === undefined || (attempt > 0 && transient(answers[i]!)) ? [i] : []))
		if (!pending.length || attempt > 2) break
		if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 400 * 2 ** (attempt - 1)))
		try {
			const got = await rpcOnce(pending.map((i) => calls[i]!), signal)
			pending.forEach((i, n) => (answers[i] = got[n]))
		} catch (err) {
			// A network failure (TypeError) or a gateway error: retried; an abort or a timeout ends it.
			if (signal?.aborted || attempt >= 2 || !(err instanceof TypeError || err instanceof GatewayError)) throw err
		}
	}
	return answers.map((a, id) => a ?? { id, error: { message: 'Injective EVM RPC gave no answer.' } })
}

class GatewayError extends Error {}

const transient = (a: RpcAnswer) => !!a.error && /header not found|unavailable|timeout|timed out|connection|too many requests/i.test(a.error.message ?? '')

async function rpcOnce(calls: { method: string; params: unknown[] }[], signal?: AbortSignal): Promise<RpcAnswer[]> {
	const res = await fetch(ENDPOINTS.evmRpc, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(calls.map((c, id) => ({ jsonrpc: '2.0', id, ...c }))),
		signal: deadline(TIMEOUT_MS, signal),
	})
	const body = (await res.json().catch(() => undefined)) as RpcAnswer[] | undefined
	if ([429, 502, 503, 504].includes(res.status)) throw new GatewayError(`Injective EVM RPC answered ${res.status}.`)
	if (!res.ok || !Array.isArray(body)) throw new Error(`Injective EVM RPC answered ${res.status}.`)
	// Answers may come in any order: match them by id.
	return calls.map((_, id) => body.find((a) => a.id === id) ?? { id, error: { message: 'Injective EVM RPC gave no answer.' } })
}

/** One eth_call's outcome: the returned data, or the error (an EvmRevert when the call reverted). */
export type CallOutcome = { data: Hex } | { error: Error }

/** Several eth_calls to one contract at the latest block, batched; one outcome per call, in order. */
export async function callMany(to: Hex, datas: Hex[], signal?: AbortSignal): Promise<CallOutcome[]> {
	const out: CallOutcome[] = []
	for (let i = 0; i < datas.length; i += BATCH) {
		const answers = await rpcBatch(
			datas.slice(i, i + BATCH).map((data) => ({ method: 'eth_call', params: [{ to, data }, 'latest'] })),
			signal,
		)
		out.push(...answers.map(outcome))
	}
	return out
}

function outcome(answer: RpcAnswer): CallOutcome {
	if (answer.result !== undefined && !answer.error) return { data: answer.result }
	const message = answer.error?.message ?? 'The call failed.'
	const data = typeof answer.error?.data === 'string' && /^0x(?:[0-9a-fA-F]{2})*$/.test(answer.error.data) ? (answer.error.data as Hex) : undefined
	return { error: data || /revert/i.test(message) ? new EvmRevert(message, data) : new Error(message) }
}

/** Blockscout's license_type values as people write them. */
const LICENSES: Record<string, string> = {
	none: 'None',
	unlicense: 'Unlicense',
	mit: 'MIT',
	gnu_gpl_v2: 'GPL-2.0',
	gnu_gpl_v3: 'GPL-3.0',
	gnu_lgpl_v2_1: 'LGPL-2.1',
	gnu_lgpl_v3: 'LGPL-3.0',
	bsd_2_clause: 'BSD-2-Clause',
	bsd_3_clause: 'BSD-3-Clause',
	mpl_2_0: 'MPL-2.0',
	osl_3_0: 'OSL-3.0',
	apache_2_0: 'Apache-2.0',
	gnu_agpl_v3: 'AGPL-3.0',
	bsl_1_1: 'BSL-1.1',
}

export const licenseLabel = (license: string) => LICENSES[license] ?? license

/** Blockscout's proxy_type values in words. */
const PROXIES: Record<string, string> = {
	eip1167: 'Minimal proxy (EIP-1167)',
	eip1967: 'EIP-1967',
	eip1967_oz: 'EIP-1967 (OpenZeppelin)',
	eip1967_beacon: 'EIP-1967 beacon',
	eip1822: 'UUPS (EIP-1822)',
	eip930: 'EIP-930',
	eip2535: 'Diamond (EIP-2535)',
	master_copy: 'Safe master copy',
	basic_implementation: 'Basic implementation',
	basic_get_implementation: 'Basic implementation',
	comptroller: 'Comptroller',
	clone_with_immutable_arguments: 'Clone with immutable args',
	eip7702: 'EIP-7702 delegation',
	resolved_delegate_proxy: 'Resolved delegate proxy',
	erc7760: 'ERC-7760',
}

export const proxyLabel = (proxy: string) => PROXIES[proxy] ?? proxy
