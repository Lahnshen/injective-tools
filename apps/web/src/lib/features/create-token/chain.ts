// What the chain knows about tokens made with TokenFactory, read from the LCD (paths checked on 2026-12-25: the
// metadata and authority of a factory denom answer only at these forms, not with the denom URL-encoded in the path).
import { lcd } from '$lib/injective/rpc'
import { creationFee, partsOf } from './token'

type Coin = { denom: string; amount: string }

/** The creation fee from the module's params. */
export async function fetchCreationFee(signal?: AbortSignal) {
	const { params } = await lcd<{ params: { denom_creation_fee?: Coin[] } }>('/injective/tokenfactory/v1beta1/params', { signal })
	return creationFee(params)
}

/** The denoms an account made, in the order the chain keeps them (by name). */
export async function fetchCreated(creator: string, signal?: AbortSignal): Promise<string[]> {
	const { denoms } = await lcd<{ denoms?: string[] }>(`/injective/tokenfactory/v1beta1/denoms_from_creator/${creator}`, { signal })
	return denoms ?? []
}

/** A made token as the chain describes it. `symbol`, `name`… are empty when it has no metadata. */
export type MadeToken = {
	denom: string
	subdenom: string
	name: string
	symbol: string
	logo: string
	description: string
	decimals: number
	supply: bigint
	/** '' or NOBODY when nobody controls it. */
	admin: string
	adminBurn: boolean
}

type BankMetadata = { name?: string; symbol?: string; uri?: string; description?: string; decimals?: number; display?: string; denom_units?: { denom: string; exponent: number }[] }

export async function fetchMadeToken(denom: string, signal?: AbortSignal): Promise<MadeToken> {
	const parts = partsOf(denom)
	if (!parts) throw new Error('Not a TokenFactory denom')
	const q = encodeURIComponent(denom)
	const [meta, authority, supply] = await Promise.all([
		// A denom without metadata answers 404 "client metadata for denom …": it simply has none.
		lcd<{ metadata?: BankMetadata }>(`/cosmos/bank/v1beta1/denoms_metadata_by_query_string?denom=${q}`, { signal }).catch((err: unknown) => {
			if (err instanceof Error && /metadata for denom/i.test(err.message)) return { metadata: undefined }
			throw err
		}),
		lcd<{ authority_metadata?: { admin?: string; admin_burn_allowed?: boolean } }>(`/injective/tokenfactory/v1beta1/denoms/${parts.creator}/${encodeURIComponent(parts.subdenom)}/authority_metadata`, { signal }),
		lcd<{ amount?: Coin }>(`/cosmos/bank/v1beta1/supply/by_denom?denom=${q}`, { signal }),
	])
	const m = meta.metadata ?? {}
	return {
		denom,
		subdenom: parts.subdenom,
		name: m.name ?? '',
		symbol: m.symbol ?? '',
		logo: m.uri ?? '',
		description: m.description ?? '',
		decimals: m.decimals ?? m.denom_units?.find((u) => u.denom === m.display)?.exponent ?? 0,
		supply: BigInt(supply.amount?.amount ?? '0'),
		admin: authority.authority_metadata?.admin ?? '',
		adminBurn: authority.authority_metadata?.admin_burn_allowed ?? false,
	}
}
