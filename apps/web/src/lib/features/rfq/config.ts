// TrueCurrent RFQ on Injective mainnet: contracts, endpoints and timings, from docs/research/truecurrent.md (verified
// 2026-12-18). Every endpoint here accepts browser origins.
import { USDC_DENOM } from '../../injective/config'
import type { Token } from '$lib/tokens/types'

/** The CosmWasm RFQ contract (v0.2.0) that settles accepted quotes. */
export const RFQ_CONTRACT = 'inj12stwq95jet57edcu4a65r48r46s9rzrs938n8k'

/** TakerStream (gRPC-web over WebSocket): requests go out, the makers' signed quotes come back. */
export const TAKER_WS = 'wss://rfq.ws.injective.network'
/** Pricing API, gRPC-web: indicative bid/ask per notional tier. */
export const RFQ_PRICER = 'https://rfq-pricer.grpc-web.injective.network'
/** The market list TrueCurrent's app shows. */
export const TC_MARKETS_URL = 'https://bff-api.injective.network/api/v1/derivative/markets/tc'

/** Every TrueCurrent market is margined in native USDC (Injective EVM ERC-20, 6 decimals). */
export { USDC_DENOM }
const USDC_DECIMALS = 6
/** As a Token for TokenIcon, which shows the USDC logo before the token list has loaded. */
export const USDC: Token = { denom: USDC_DENOM, symbol: 'USDC', name: 'USD Coin', decimals: USDC_DECIMALS, kind: 'evm', verified: true, sources: [] }

/** The contract takes at most this many quotes per accept_quote. */
export const MAX_QUOTES = 25
/** Quotes are collected this long after the request, and up to EXTENDED when none has come yet. */
export const COLLECT_MS = 300
export const COLLECT_EXTENDED_MS = 500
/** A quote that expires sooner than this is left out: the tx needs about a block to land. */
export const EXPIRY_MARGIN_MS = 600
/** The indexer refuses a worst price further than this from the mark price. */
export const MARK_BAND = 0.2
export const DEFAULT_SLIPPAGE_BPS = 50
export const DEFAULT_LEVERAGE = 5

/** Exchange-module authz grants the contract needs from every taker (GenericAuthorization). */
export const CONTRACT_GRANTS = [
	'/injective.exchange.v2.MsgPrivilegedExecuteContract',
	'/injective.exchange.v2.MsgBatchUpdateOrders',
	'/cosmos.bank.v1beta1.MsgSend',
] as const

/** The session key's grant and fee allowance last this long. */
export const SESSION_DAYS = 7
/** Gas the session key may spend from the user's allowance over the session, in INJ base units (0.1 INJ). */
export const SESSION_GAS_ALLOWANCE = 100_000_000_000_000_000n
/** Sent to a new session address so it exists on chain and can sign (0.0001 INJ). */
export const SESSION_FUNDING = 100_000_000_000_000n
/** accept_quote calls the session grant allows, a ceiling well above what the gas allowance pays for. */
export const SESSION_MAX_CALLS = 1000

/** Fixed gas for one accept_quote (measured ≈ 2.3M for one quote) and for each extra quote. */
export const GAS_FIRST_QUOTE = 3_000_000
export const GAS_PER_EXTRA_QUOTE = 1_100_000
/** Settlement txs time out after this many blocks (TrueCurrent's app uses 30). */
export const TX_TIMEOUT_BLOCKS = 30
export const POST_TIMEOUT_MS = 10_000
/** A settlement is looked for this often at first, then every few seconds until its fate is known, or for FOLLOW_MS. */
export const INCLUSION_POLL_MS = 300
export const INCLUSION_TIMEOUT_MS = 15_000
export const FOLLOW_MS = 90_000
