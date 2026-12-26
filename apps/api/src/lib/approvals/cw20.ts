// CW20 allowances: what the account let others take of each CW20 it holds (all_allowances on each contract).
import type { Registry } from '../tokens/registry'
import { lcd, wasmQuery } from '../http'
import { mapLimit } from '../tokens/util'
import { isUnlimited } from './events'
import type { Approval } from './types'
import { knownName } from './spenders'

const PARALLEL = 4
const LIMIT = 30

type Expiry = { never?: object; at_time?: string; at_height?: number }
type AllAllowances = { allowances: { spender: string; allowance: string; expires?: Expiry }[] }

/** A CW20 expiry in ms: at_time is nanoseconds; a block height can't be turned into a time here, so it has none. */
export function expiryMs(expires: Expiry | undefined): number | undefined {
	if (!expires?.at_time || !/^\d+$/.test(expires.at_time)) return undefined
	return Number(BigInt(expires.at_time) / 1_000_000n)
}

/** Whether an inj1… address is a CosmWasm contract (the LCD knows its contract info). */
async function isContract(address: string): Promise<boolean> {
	try {
		await lcd(`/cosmwasm/wasm/v1/contract/${address}`, 5_000)
		return true
	} catch {
		return false
	}
}

/** The allowances on each held CW20 (contract → balance). A contract that doesn't answer is left out. */
export async function cw20Approvals(owner: string, held: Map<string, string>, registry: Registry): Promise<Approval[]> {
	const lists = await mapLimit([...held.keys()], PARALLEL, async (contract) => {
		const res = await wasmQuery<AllAllowances>(contract, { all_allowances: { owner, limit: LIMIT } }, 5_000).catch(() => undefined)
		return (res?.allowances ?? []).filter((a) => /^\d+$/.test(a.allowance) && a.allowance !== '0').map((a) => ({ contract, ...a }))
	})
	const found = lists.flat()
	if (!found.length) return []

	const spenders = [...new Set(found.map((a) => a.spender))]
	const contracts = new Map(await mapLimit(spenders, PARALLEL, async (s) => [s, await isContract(s)] as const))
	// A supply only matters for an allowance below 2^96 (above it, it's unlimited anyway).
	const supplies = new Map(
		await mapLimit([...new Set(found.filter((a) => !isUnlimited(BigInt(a.allowance))).map((a) => a.contract))], PARALLEL, async (c) => {
			const info = await wasmQuery<{ total_supply?: string }>(c, { token_info: {} }, 5_000).catch(() => undefined)
			return [c, info?.total_supply && /^\d+$/.test(info.total_supply) ? BigInt(info.total_supply) : undefined] as const
		}),
	)
	return found.map((a) => {
		const token = registry.byDenom.get(`cw20:${a.contract}`)
		return {
			kind: 'cw20',
			token: a.contract,
			denom: `cw20:${a.contract}`,
			symbol: token?.symbol,
			name: token?.name,
			decimals: token?.decimals,
			spender: a.spender,
			spenderName: knownName(a.spender),
			spenderIsContract: contracts.get(a.spender) ?? true,
			allowance: a.allowance,
			unlimited: isUnlimited(BigInt(a.allowance), supplies.get(a.contract)),
			expiresAt: expiryMs(a.expires),
			balance: held.get(a.contract) ?? '0',
		}
	})
}
