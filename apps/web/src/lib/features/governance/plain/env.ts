// The real Env for the decoder: tokens and prices from the app's registry, markets, contract labels and validator names
// from the explorer's lookups, settings and blocks from the LCD, past block times from the indexer, earlier proposals
// from the governance list. Every lookup is cached for the page's life (lookups.ts memoizes; params and blocks here).
import { deadline } from '$lib/deadline'
import { addressName, marketInfo, memo, tokenInfo } from '$lib/features/explorer/describe/lookups'
import { chainName, clientChain } from '$lib/features/explorer/describe/ibc-chains'
import { ENDPOINTS } from '$lib/injective/config'
import { lcd } from '$lib/injective/rpc'
import { tokens } from '$lib/tokens/tokens.svelte'
import { fetchProposal, fetchProposals } from '../api'
import { kindOf } from '../kind'
import type { ProposalSummary } from '../types'
import { oracleText } from './exchange'
import type { Env, MarketNow } from './types'

const INDEXER = ENDPOINTS.indexer.replace(/\/$/, '')

// Where each module's settings are on the LCD.
const PARAMS: Record<string, string> = {
	exchange: '/injective/exchange/v2/exchangeParams',
	mint: '/cosmos/mint/v1beta1/params',
	staking: '/cosmos/staking/v1beta1/params',
	distribution: '/cosmos/distribution/v1beta1/params',
	slashing: '/cosmos/slashing/v1beta1/params',
	consensus: '/cosmos/consensus/v1/params',
	auction: '/injective/auction/v1beta1/params',
	peggy: '/peggy/v1/params',
	evm: '/injective/evm/v1/params',
	txfees: '/injective/txfees/v1beta1/params',
	wasm: '/cosmwasm/wasm/v1/codes/params',
	oracle: '/injective/oracle/v1beta1/params',
	tokenfactory: '/injective/tokenfactory/v1beta1/params',
	insurance: '/injective/insurance/v1beta1/params',
	erc20: '/injective/erc20/v1beta1/params',
	permissions: '/injective/permissions/v1beta1/params',
}

const params = memo(async (module: string) => {
	const path = PARAMS[module]
	return path ? (await lcd<{ params?: Record<string, unknown> }>(path)).params : undefined
})

type LcdMarket = Record<string, unknown> & { oracle_type?: string; oracle_base?: string; oracle_quote?: string; open_notional_cap?: { capped?: { value?: string } } | null }
type LcdDerivative = { market?: { market?: LcdMarket; perpetual_info?: { market_info?: Record<string, string> } } }

const MARKET_KEYS = ['ticker', 'status', 'initial_margin_ratio', 'maintenance_margin_ratio', 'reduce_margin_ratio', 'maker_fee_rate', 'taker_fee_rate', 'relayer_fee_share_rate', 'min_price_tick_size', 'min_quantity_tick_size', 'min_notional']

/** A market's settings now, as v2 keys in human units: derivative first (most updates are), then spot. */
const marketNow = memo(async (id: string): Promise<MarketNow | undefined> => {
	const flat = (m: LcdMarket): MarketNow => {
		const out: MarketNow = {}
		for (const k of MARKET_KEYS) if (m[k] !== undefined && m[k] !== null) out[k] = String(m[k])
		if (m.oracle_type) out.oracle = oracleText(m.oracle_type, m.oracle_base ?? '', m.oracle_quote ?? '')
		if (m.open_notional_cap !== undefined) out.open_notional_cap = m.open_notional_cap?.capped?.value ?? 'uncapped'
		if (typeof m.has_disabled_minimal_protocol_fee === 'boolean') out.has_disabled_minimal_protocol_fee = m.has_disabled_minimal_protocol_fee ? 'True' : 'False'
		return out
	}
	try {
		const d = await lcd<LcdDerivative>(`/injective/exchange/v2/derivative/markets/${id}`)
		if (d.market?.market) {
			const out = flat(d.market.market)
			const info = d.market.perpetual_info?.market_info
			if (info?.hourly_funding_rate_cap) out.hourly_funding_rate_cap = info.hourly_funding_rate_cap
			if (info?.hourly_interest_rate) out.hourly_interest_rate = info.hourly_interest_rate
			return out
		}
	} catch {
		// Not a derivative market: try spot.
	}
	const s = await lcd<{ market?: LcdMarket }>(`/injective/exchange/v2/spot/markets/${id}`).catch(() => undefined)
	return s?.market ? flat(s.market) : undefined
})

// The chain's height and time now, read once a minute at most, to place blocks still to come.
let head: { at: number; promise: Promise<{ height: number; time: number }> } | undefined
function latest() {
	if (!head || Date.now() - head.at > 60_000) {
		const promise = lcd<{ block: { header: { height: string; time: string } } }>('/cosmos/base/tendermint/v1beta1/blocks/latest').then((b) => ({
			height: Number(b.block.header.height),
			time: Date.parse(b.block.header.time),
		}))
		head = { at: Date.now(), promise }
		promise.catch(() => (head = undefined))
	}
	return head.promise
}

// Injective makes a block about every 0.5 s (63,072,000 a year, as its mint settings say).
const BLOCK_MS = 500

/** A past block's time from the indexer (the LCD keeps only recent blocks); a coming one's from the time per block. */
const pastBlock = memo(async (height: string): Promise<number | undefined> => {
	const res = await fetch(`${INDEXER}/api/explorer/v1/blocks/${height}`, { signal: deadline(15_000) })
	if (!res.ok) return undefined
	const body = (await res.json()) as { data?: { block_unix_timestamp?: number } }
	return body.data?.block_unix_timestamp
})

// The list, for earlier proposals of a kind: read once for the page's life.
let list: Promise<ProposalSummary[]> | undefined
function summaries(): Promise<ProposalSummary[]> {
	list ??= fetchProposals().then((r) => r.proposals)
	list.catch(() => (list = undefined))
	return list
}

const proposal = memo((id: string) => fetchProposal(Number(id)))

export const realEnv: Env = {
	async token(denom) {
		const t = await tokenInfo(denom)
		// A placeholder is a token nobody lists: its amounts stay in base units.
		return t.sources.includes('placeholder') ? undefined : { symbol: t.symbol, name: t.name, decimals: t.decimals }
	},
	price: async (denom) => tokens.prices[denom],
	async market(id) {
		const m = await marketInfo(id)
		return m && { ticker: m.ticker, kind: m.kind, baseDenom: m.baseDenom, quoteDenom: m.quoteDenom, baseDecimals: m.baseDecimals, quoteDecimals: m.quoteDecimals }
	},
	marketNow,
	params,
	addressName,
	async ibcChain(clientId) {
		const id = await clientChain(clientId)
		return id ? chainName(id) : undefined
	},
	async blockTime(height) {
		const now = await latest()
		if (height > now.height) return { at: now.time + (height - now.height) * BLOCK_MS, estimated: true }
		const at = await pastBlock(String(height))
		return at ? { at, estimated: false } : undefined
	},
	async passedBefore(id, types) {
		const all = await summaries()
		return all.filter((p) => p.id < id && p.status === 'passed' && p.types.some((t) => types.includes(t))).map((p) => p.id).sort((a, b) => b - a)
	},
	proposal: (id) => proposal(String(id)),
	now: () => Date.now(),
	label: (type) => kindOf([type]),
}
