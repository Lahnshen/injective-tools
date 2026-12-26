// The Community BuyBack commit ticket. The contract takes a commit (join_pool) only with a tx_id that Injective's BuyBack
// service (the BFF) issues to a signed-in wallet, and browsers can't call the BFF (no CORS). So the app relays, holding
// nothing between requests:
//   1. startSignIn: the BFF's nonce, and the exact sign-in text the user signs in their wallet (free, no transaction).
//   2. getTicket: the user's signature → BFF sign-in → tx_id for the amount → BFF logout; only the tx_id comes back.
// The access token and the refresh cookie live in this request's memory only. Neither they nor the signature are
// logged, stored or returned: logs name the step and the BFF's status, nothing else. Like Injective One, the user signs
// in again for every commit (a ticket is single-use).
import { isAccountAddress } from '../address'

const BFF = 'https://bff-api.injective.network'
const TIMEOUT_MS = 15_000

// The text Injective One has the wallet sign, character for character (note the space before "\n Wallet address").
const INTRO = 'Sign this message to verify that you control this wallet and sign in.\n\nThis does not send a blockchain transaction or cost any gas fees.\n\nNonce: '
const ADDRESS_SEP = ' \n Wallet address: '
const signInMessage = (nonce: string, address: string) => `${INTRO}${nonce}${ADDRESS_SEP}${address}`

// The BFF's nonces are UUIDs; any short token of these characters is accepted, so a format change there doesn't break
// commits, while the text around it stays fixed.
const NONCE = /^[A-Za-z0-9_-]{8,128}$/

const ONE_INJ = 10n ** 18n
const MIN_AMOUNT = ONE_INJ
const MAX_AMOUNT = 100_000n * ONE_INJ

const REFUSED = 'Injective’s BuyBack service didn’t accept the signature. Try again.'
const UNAVAILABLE = 'Injective’s BuyBack service is unavailable. Try again in a minute.'

/** A failure written for the user, with the HTTP status the route answers. */
export class TicketError extends Error {
	constructor(
		message: string,
		readonly status: 400 | 401 | 403 | 502,
	) {
		super(message)
	}
}

export type TicketRequest = { address: string; message: string; signature: string; amount: string }

/**
 * The request when every field is well formed, else what's wrong. The message must be the sign-in text for this
 * address, rebuilt from the nonce found in it (nothing else in it is taken as given); the signature an EVM personal_sign
 * (0x, 65 bytes) or an ADR-036 signature (base64, 64 bytes); the amount whole INJ base units, 1 to 100,000 INJ.
 */
export function parseTicketRequest(body: unknown): TicketRequest | { error: string } {
	const { address, message, signature, amount } = (body ?? {}) as Record<string, unknown>
	if (typeof address !== 'string' || !isAccountAddress(address)) return { error: 'Not an Injective address (inj1…, 42 characters).' }
	if (typeof message !== 'string' || !message.startsWith(INTRO)) return { error: 'Not the BuyBack sign-in message.' }
	const nonce = message.slice(INTRO.length).split(ADDRESS_SEP)[0]!
	if (!NONCE.test(nonce) || signInMessage(nonce, address) !== message) return { error: 'Not the BuyBack sign-in message for this address.' }
	if (typeof signature !== 'string' || !(/^0x[0-9a-fA-F]{130}$/.test(signature) || /^[A-Za-z0-9+/]{86}==$/.test(signature)))
		return { error: 'The signature isn’t in a known format.' }
	if (typeof amount !== 'string' || !/^[1-9]\d{0,40}$/.test(amount)) return { error: 'The amount must be whole INJ base units.' }
	if (BigInt(amount) < MIN_AMOUNT || BigInt(amount) > MAX_AMOUNT) return { error: 'The amount must be between 1 and 100,000 INJ.' }
	return { address, message, signature, amount }
}

type Answer = { ok: boolean; status: number; data: unknown; cookie: string }

/**
 * One POST to the BFF. No Origin or Referer (server-side calls don't need them), no redirects (the bearer token must not
 * follow one). Logs only the step and the status.
 */
async function bff(step: string, path: string, body: unknown, headers: Record<string, string> = {}): Promise<Answer> {
	let res: Response
	try {
		res = await fetch(BFF + path, {
			method: 'POST',
			headers: { accept: 'application/json', 'content-type': 'application/json', ...headers },
			body: JSON.stringify(body),
			redirect: 'error',
			signal: AbortSignal.timeout(TIMEOUT_MS),
		})
	} catch (err) {
		console.warn(`buyback ticket: ${step} ${err instanceof Error && err.name === 'TimeoutError' ? 'timed out' : 'could not be reached'}`)
		throw new TicketError(UNAVAILABLE, 502)
	}
	if (!res.ok) console.warn(`buyback ticket: ${step} answered ${res.status}`)
	const data = await res.json().catch(() => undefined)
	// name=value of each cookie set: the sign-in's refresh cookie, which only the logout gets back.
	const cookie = res.headers
		.getSetCookie()
		.map((c) => c.split(';')[0]!.trim())
		.filter(Boolean)
		.join('; ')
	return { ok: res.ok, status: res.status, data, cookie }
}

const field = (data: unknown, key: string): unknown => ((data as { data?: Record<string, unknown> } | undefined)?.data ?? {})[key]

/** The BFF's own reason (its `error` or `message`), on one line and short; undefined when it gave none. */
function reasonOf(data: unknown): string | undefined {
	const { error, message } = (data ?? {}) as { error?: unknown; message?: unknown }
	const raw = typeof error === 'string' ? error : typeof message === 'string' ? message : ''
	return raw.replace(/\s+/g, ' ').trim().slice(0, 200) || undefined
}

/** Step 1: a nonce for the address, and the text the user signs. */
export async function startSignIn(address: string): Promise<{ nonce: string; message: string }> {
	const res = await bff('start', '/api/v1/authorization/start', { userAddress: address })
	const nonce = field(res.data, 'nonce')
	if (!res.ok || typeof nonce !== 'string' || !NONCE.test(nonce)) {
		if (res.ok) console.warn('buyback ticket: start answered without a usable nonce')
		throw new TicketError(UNAVAILABLE, 502)
	}
	return { nonce, message: signInMessage(nonce, address) }
}

/** Steps 3–5: sign in with the user's signature, get a tx_id for the amount, and always log out again. */
export async function getTicket({ address, message, signature, amount }: TicketRequest): Promise<string> {
	const signedIn = await bff('sign-in', '/api/v1/authorization', { data: message, signature, network: 'mainnet', sender: address })
	if (!signedIn.ok) {
		// 4xx: the signature didn't verify, or the nonce is used or expired; a new sign-in fixes both.
		const refused = signedIn.status >= 400 && signedIn.status < 500 && signedIn.status !== 429
		throw new TicketError(refused ? REFUSED : UNAVAILABLE, refused ? 401 : 502)
	}
	const token = field(signedIn.data, 'accessToken')
	const logoutHeaders: Record<string, string> = signedIn.cookie ? { cookie: signedIn.cookie } : {}
	if (typeof token === 'string' && token) logoutHeaders.authorization = `Bearer ${token}`
	try {
		if (typeof token !== 'string' || !token) {
			console.warn('buyback ticket: sign-in answered without a token')
			throw new TicketError(UNAVAILABLE, 502)
		}
		const issued = await bff('tx-id', '/api/v1/auction/tx-id?network=mainnet', { amount }, { authorization: `Bearer ${token}` })
		const txId = field(issued.data, 'txId')
		if (issued.ok && typeof txId === 'string' && /^[A-Za-z0-9+/=_-]{8,512}$/.test(txId)) return txId
		if (issued.ok) console.warn('buyback ticket: tx-id answered without a usable ticket')
		// Its only input is the amount: a 400/422 with a reason is about the amount (or the round), worth showing as is.
		const reason = issued.status === 400 || issued.status === 422 ? reasonOf(issued.data) : undefined
		throw reason ? new TicketError(reason, 400) : new TicketError(UNAVAILABLE, 502)
	} finally {
		// The session ends here whatever happened above; a failed logout only leaves a session that expires on its own.
		await bff('logout', '/api/v1/authorization/logout', {}, logoutHeaders).catch(() => {})
	}
}
