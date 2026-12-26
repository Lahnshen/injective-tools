// Reads from the app's API (apps/api/src/routes/buyback.ts), and the commit ticket it relays from Injective's BuyBack service.
import { apiGet, apiPost } from '$lib/api'
import type { BuybackAccount, BuybackRound, HistoryRound } from './types'

export const fetchRound = () => apiGet<BuybackRound>('/buyback/round')
export const fetchAccount = (address: string) => apiGet<BuybackAccount>(`/buyback/account/${address}`)
export const fetchHistory = () => apiGet<HistoryRound[]>('/buyback/history')

/** ISO country codes where the BuyBack isn't offered (Injective's list). */
export const fetchRestrictedCountries = () => apiGet<string[]>('/buyback/restricted-countries')

/** The sign-in text for `address` to sign (free, no transaction). */
export const startSignIn = (address: string) => apiPost<{ nonce: string; message: string }>('/buyback/auth/start', { address })

/** That text signed → a one-time tx_id for join_pool with exactly `amount` (INJ base units). */
export const requestTicket = (req: { address: string; message: string; signature: string; amount: string }) =>
	apiPost<{ txId: string }>('/buyback/ticket', req)
