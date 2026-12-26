// What the chain says about a denom beyond the token list: an IBC coin's path, and whether a bank coin has an ERC-20 twin.
import { erc20Of } from '$lib/features/portfolio/actions'
import { lcd } from '$lib/injective/rpc'

type IbcTrace = { path: string; base: string }

/**
 * An IBC coin's path ("transfer/channel-1") and its denom on the chain it came from. The node answers the older
 * denom_traces; newer nodes answer only denoms (ibc-go v10), with the path as hops: both are tried.
 */
export async function ibcTrace(denom: string, signal?: AbortSignal): Promise<IbcTrace | undefined> {
	const hash = denom.replace(/^ibc\//, '')
	try {
		const { denom_trace } = await lcd<{ denom_trace?: { path: string; base_denom: string } }>(`/ibc/apps/transfer/v1/denom_traces/${hash}`, { signal })
		if (denom_trace) return { path: denom_trace.path, base: denom_trace.base_denom }
	} catch (err) {
		if (signal?.aborted) throw err
	}
	type Hop = { port_id: string; channel_id: string }
	const { denom: found } = await lcd<{ denom?: { base: string; trace?: Hop[] } }>(`/ibc/apps/transfer/v1/denoms/${hash}`, { signal })
	if (!found) return
	return { path: (found.trace ?? []).map((h) => `${h.port_id}/${h.channel_id}`).join('/'), base: found.base }
}

/** The ERC-20 that shares a bank coin's balance on Injective EVM, or null. CW20s have none. */
export const erc20Twin = (denom: string) => (denom.startsWith('cw20:') || denom.startsWith('erc20:') ? Promise.resolve(null) : erc20Of(denom))
