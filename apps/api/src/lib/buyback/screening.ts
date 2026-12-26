// Injective One's screening lists for the Community BuyBack (docs/research/buyback.md, "Commit flow"): countries where
// it isn't offered and restricted accounts (OFAC and others). Both are public JSON on Injective's CloudFront, read here
// so the web app doesn't depend on CloudFront's CORS, and cached for an hour (a day of stale copy if CloudFront fails:
// the lists change rarely, and an outage shouldn't stop every commit).
import { evmAddressOf } from '../address'
import { cached } from '../cache'
import { getJson, UpstreamError } from '../http'

const LISTS = 'https://d1baot60r65stl.cloudfront.net/json'
const HOUR_MS = 60 * 60_000
const STALE_MS = 24 * HOUR_MS

/** ISO 3166-1 alpha-2 codes of the countries where the BuyBack isn't offered. */
export const restrictedCountries = () =>
	cached(
		'buyback:restricted-countries',
		HOUR_MS,
		async () => {
			const list = await getJson<unknown>(`${LISTS}/geo/countries.json`)
			if (!Array.isArray(list) || !list.every((c) => typeof c === 'string' && /^[A-Z]{2}$/.test(c)))
				throw new UpstreamError('d1baot60r65stl.cloudfront.net countries.json: unexpected answer')
			return list as string[]
		},
		STALE_MS,
	)

/** Restricted accounts as lowercase 0x addresses. */
const restrictedWallets = () =>
	cached(
		'buyback:restricted-wallets',
		HOUR_MS,
		async () => {
			const list = await getJson<unknown>(`${LISTS}/wallets/ofacAndRestricted.json`)
			if (!Array.isArray(list) || !list.every((a) => typeof a === 'string'))
				throw new UpstreamError('d1baot60r65stl.cloudfront.net ofacAndRestricted.json: unexpected answer')
			return new Set(list.map((a: string) => a.toLowerCase()))
		},
		STALE_MS,
	)

/** Whether the account is on Injective's restricted list (compared by its EVM address, as Injective One does). */
export async function isRestricted(injAddress: string): Promise<boolean> {
	const evm = evmAddressOf(injAddress)
	if (!evm) throw new Error(`Not an account address: ${injAddress}`)
	return (await restrictedWallets()).has(evm.toLowerCase())
}
