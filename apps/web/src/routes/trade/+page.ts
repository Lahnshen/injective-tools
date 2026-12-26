import { redirect } from '@sveltejs/kit'
import { perpUrl, spotUrl } from '$lib/features/trade/links'
import { lcd } from '$lib/injective/rpc'
import type { PageLoad } from './$types'

// The old Spot & Perps page. Perps moved to /perps; spot orders are the swap page's Limit tab. Old links carry the
// market id (?m=), which alone doesn't say spot or perp: the chain's spot market query does.
export const load: PageLoad = async ({ url }) => {
	const id = url.searchParams.get('m') ?? ''
	if (!/^0x[0-9a-f]{64}$/i.test(id)) redirect(307, '/perps')
	const spot = await lcd<{ market?: { base_denom: string; quote_denom: string } }>(`/injective/exchange/v2/spot/markets/${id}`).catch(() => undefined)
	redirect(307, spot?.market ? spotUrl(spot.market.base_denom, spot.market.quote_denom) : perpUrl(id))
}
