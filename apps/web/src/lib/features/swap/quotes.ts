// Asks every venue that applies, in parallel, and ranks the answers by what they pay (base units of the output).
import { isWrapPair, unwrapTx, wrapTx } from '$lib/features/wrap/winj'
import { sendEvmTx } from '$lib/injective/tx'
import { Refused } from './choice-vet'
import { quoteChoice } from './choice'
import { quoteClmm } from './clmm'
import { quoteCurve } from './curve'
import { normalizeDenom } from './forms'
import { quoteHelix } from './helix'
import type { Quote, SwapRequest, VenueId } from './types'

/** A venue whose answer was refused before signing, with the reason to show. */
export type RefusedVenue = { venue: VenueId; name: string; reason: string }
/** `failed`: venues that couldn't be asked this round (timeout, busy node): "no route" isn't known for them. */
export type QuoteSet = { quotes: Quote[]; refused: RefusedVenue[]; failed: string[] }

const VENUES: Record<Exclude<VenueId, 'wrap'>, { name: string; quote: (req: SwapRequest) => Promise<Quote | null> }> = {
	choice: { name: 'Choice', quote: quoteChoice },
	helix: { name: 'Helix order book', quote: quoteHelix },
	// Loaded on first use: the spot market venue brings the exchange module's clients (sdk-ts).
	spot: { name: 'Helix spot market', quote: async (req) => (await import('./spot')).quoteSpot(req) },
	clmm: { name: 'Choice pool (legacy)', quote: quoteClmm },
	curve: { name: 'Launchpad curve', quote: quoteCurve },
}

const isWrap = (req: Pick<SwapRequest, 'from' | 'to'>) => isWrapPair(normalizeDenom(req.from.denom), normalizeDenom(req.to.denom))

/** INJ ⇄ wINJ is 1:1 through wINJ's deposit/withdraw: no slippage, no other route. */
function quoteWrap(req: SwapRequest): Quote {
	const wrap = req.from.denom === 'inj'
	return {
		venue: 'wrap',
		name: wrap ? 'Wrap' : 'Unwrap',
		request: req,
		amountIn: req.amountIn,
		amountOut: req.amountIn,
		minOut: req.amountIn,
		slippage: false,
		needsEvm: true,
		signable: !!req.account?.canEvm,
		at: Date.now(),
		execute: () => sendEvmTx(wrap ? wrapTx(req.amountIn) : unwrapTx(req.amountIn)),
	}
}

/** Once one venue has a route this wallet can take, the others get this long: one that hangs doesn't hold up the swap. */
const GRACE_MS = 4_000

/** Every venue's quote for the request, best first, and the venues whose answers were refused. */
export async function quoteAll(req: SwapRequest): Promise<QuoteSet> {
	if (isWrap(req)) return { quotes: [quoteWrap(req)], refused: [], failed: [] }
	const ids = Object.keys(VENUES) as (keyof typeof VENUES)[]
	const usable = (q: Quote) => !q.needsEvm || !req.account || req.account.canEvm
	let enough = () => {}
	const late = new Promise<never>((_, reject) => (enough = () => reject(new Error('No answer in time.'))))
	const asked = ids.map(async (id) => {
		const quote = await VENUES[id].quote(req)
		if (quote && usable(quote)) setTimeout(enough, GRACE_MS)
		return quote
	})
	const results = await Promise.allSettled(asked.map((quote) => Promise.race([quote, late])))
	const quotes: Quote[] = []
	const refused: RefusedVenue[] = []
	const failed: string[] = []
	results.forEach((result, i) => {
		const id = ids[i]!
		if (result.status === 'fulfilled') {
			if (result.value) quotes.push(result.value)
		} else if (result.reason instanceof Refused) {
			refused.push({ venue: id, name: VENUES[id].name, reason: result.reason.message })
		} else {
			// Left out of this round; the next refresh asks it again.
			failed.push(VENUES[id].name)
			console.warn(`swap: ${VENUES[id].name} quote failed`, result.reason)
		}
	})
	return { quotes: rank(quotes), refused, failed }
}

/** One venue's fresh quote (to re-check a quote right before signing). Throws Refused when its answer is refused. */
export async function quoteVenue(venue: VenueId, req: SwapRequest): Promise<Quote | null> {
	if (venue === 'wrap') return isWrap(req) ? quoteWrap(req) : null
	return VENUES[venue].quote(req)
}

/** How old a quote may be and still be signed as it was shown. Every venue's transaction can be sent for longer than this. */
const KEEPS_MS = 60_000

/** Whether a quote can still be signed as it was shown: the same venue's fresh one still pays its minimum. */
export const holds = (shown: Quote, fresh: Quote, now = Date.now()): boolean =>
	shown.signable && now - shown.at < KEEPS_MS && fresh.amountIn === shown.amountIn && fresh.amountOut >= shown.minOut

/**
 * Which of a venue's two quotes to sign, the one on the screen or the one just asked. The fresh one when its minimum is at
 * least the one shown. When the price has moved the other way, the one shown while it holds: its minimum is what the user
 * agreed to. Undefined when neither will do: the fresh one has to be looked at first.
 */
export function toSign(shown: Quote, fresh: Quote, now = Date.now()): Quote | undefined {
	if (fresh.minOut >= shown.minOut) return fresh
	return holds(shown, fresh, now) ? shown : undefined
}

/** Best output first. */
export const rank = (quotes: Quote[]) => [...quotes].sort((a, b) => (a.amountOut === b.amountOut ? 0 : a.amountOut > b.amountOut ? -1 : 1))
