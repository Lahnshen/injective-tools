// Words for a trade in progress and for a failed one.
import { fmtPrice } from '$lib/format'
import { TxUnconfirmed } from '$lib/injective/tx'
import { SettleError } from './session'
import type { Progress } from './trade'

const quotes = (n: number) => (n === 1 ? '1 quote' : `${n} quotes`)

export function progressText(p: Progress): string {
	if (p.step === 'requesting') return 'Requesting quotes…'
	if (p.step === 'quotes') return `${quotes(p.count)}, best ${fmtPrice(Number(p.best))}`
	return `Settling ${quotes(p.count)}…`
}

/**
 * A failed trade: a readable message, the chain's own words (shown verbatim) and a hint on what to do. When the margin
 * can't be taken (the contract moves it from the bank balance through the taker's MsgSend grant), the chain's reason is
 * all there is to show. One that was sent and may still go through isn't a failure: it says so, with its hash.
 */
export function describeFailure(err: unknown): { message: string; raw?: string; hint?: string; txHash?: string } {
	const message = err instanceof Error ? err.message : String(err)
	if (err instanceof TxUnconfirmed) return { message, txHash: err.txHash }
	if (!(err instanceof SettleError)) return { message }
	const raw = err.raw
	let hint: string | undefined
	// The gas comes from the trader's INJ: "1000inj is smaller than 480000000000000inj".
	if (/\d+inj is smaller than/i.test(raw)) hint = 'Not enough INJ for the gas. Add a little INJ, then try again.'
	else if (/fee allowance|fee-grant|feegrant|spend limit|basic allowance/i.test(raw)) hint = 'The session’s gas allowance may be used up or gone: renew one-click trading.'
	else if (/authorization not found|unauthorized|grant/i.test(raw)) hint = 'The session’s permission is gone: enable one-click trading again.'
	else if (/insufficient|balance|spendable|smaller than|margin/i.test(raw))
		hint = 'TrueCurrent takes the USDC margin from your Injective balance. Check that you hold enough USDC (not only in an exchange subaccount), then try again.'
	else if (/rejected|expired|expiry|nonce/i.test(raw)) hint = 'The quotes expired or were taken before the trade landed. Nothing was traded; try again.'
	return { message, raw, hint, txHash: err.txHash }
}
