// Tokens whose history is another's: the same coin in another form, and Hydro's INJ liquid staking tokens.
import { WINJ } from '../memes/constants'
import { CW20_ADAPTER, cw20Of } from '../tokens/denoms'
import { HYDRO_DENOMS } from '../tokens/registry'

/** What the registry knows of a token's ERC-20 form: the chain's token pair. */
export type Erc20Lookup = { erc20Of(denom: string): string | undefined; denomOfErc20(address: string): string | undefined }

/**
 * The other denoms of the same coin, 1:1: a CW20 and its CW20-adapter bank denom, wINJ and INJ, and a bank denom and the
 * 'erc20:' denom of its ERC-20 form.
 */
export function sameCoin(denom: string, erc20: Erc20Lookup): string[] {
	const out = new Set<string>()
	const cw20 = cw20Of(denom)
	if (cw20) {
		out.add(`cw20:${cw20}`)
		out.add(`factory/${CW20_ADAPTER}/${cw20}`)
	}
	const winj = `erc20:${WINJ}`
	if (denom === 'inj') out.add(winj)
	if (denom.toLowerCase() === winj.toLowerCase()) out.add('inj')
	if (denom.startsWith('erc20:')) {
		const bank = erc20.denomOfErc20(denom.slice(6))
		if (bank) out.add(bank)
	} else {
		const address = erc20.erc20Of(denom)
		if (address) out.add(`erc20:${address}`)
	}
	out.delete(denom)
	return [...out]
}

const HYDRO = new Set<string>(Object.values(HYDRO_DENOMS))

/**
 * Hydro's liquid staking tokens follow INJ: their history is INJ's × what one is worth in INJ now (the app's prices of
 * the two), since hINJ redeems 1:1 and yINJ's rate grows too slowly to show on a chart.
 */
export function injFactor(denom: string, prices: Record<string, number>): number | undefined {
	if (!HYDRO.has(denom)) return undefined
	const factor = prices[denom] / prices.inj
	return Number.isFinite(factor) && factor > 0 ? factor : undefined
}
