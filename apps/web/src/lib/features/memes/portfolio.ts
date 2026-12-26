import { apiGet } from '$lib/api'
import { worth, type Holding, type PortfolioProvider } from '$lib/portfolio/types'
import { LAUNCHPAD_NAME, type MemeHolding } from './types'

// The memes feature's portfolio section: sprout.fun and runup.fun coins the account holds (GET /api/memes/holdings).
// Every one is a wallet balance too, counted here and not there.
export const provider: PortfolioProvider = async (injectiveAddress) => {
	const held = await apiGet<MemeHolding[]>(`/memes/holdings/${injectiveAddress}`)
	if (!held.length) return null
	const holdings = held.map((h): Holding => ({
		id: h.launchId,
		label: h.symbol,
		sublabel: `${h.name} · ${LAUNCHPAD_NAME[h.launchpad]}`,
		// The denom gives the amount its decimals (18); the image is the coin's logo, which the token list doesn't have.
		denom: h.denom,
		amount: h.amount,
		usd: h.valueUsd,
		inWallet: true,
		image: h.image,
		href: `/memes/${h.launchId}`,
	}))
	return { key: 'memes', title: 'Meme coins', usd: worth(holdings), holdings, href: '/memes' }
}
