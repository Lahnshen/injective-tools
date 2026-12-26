// Trimmed real proposals and a fake Env for plain.test.ts: what the chain and the token lists said, kept fixed.
import type { Env, MarketNow, MarketRef, Proposal, TokenInfo } from './types'

const LEGACY = '/cosmos.gov.v1.MsgExecLegacyContent'
const GOV = 'inj10d07y265gmmuvt4z0w9aw880jnsr700jstypyt'

export const legacy = (content: Record<string, unknown>) => ({ '@type': LEGACY, content, authority: GOV })

/** A proposal around its messages; dates are mainnet's for the id given. */
export function proposal(id: number, status: Proposal['status'], messages: Record<string, unknown>[], title = `Proposal ${id}`): Proposal {
	return {
		id,
		title,
		status,
		types: messages.map((m) => String(m['@type'] === LEGACY ? (m.content as Record<string, unknown>)['@type'] : m['@type'])),
		proposer: GOV,
		expedited: false,
		submitTime: '2026-12-10T12:00:00Z',
		depositEndTime: '2026-12-12T12:00:00Z',
		votingStartTime: '2026-12-10T12:00:00Z',
		votingEndTime: '2026-12-14T12:00:00Z',
		totalDeposit: '0',
		tally: { yes: '0', no: '0', veto: '0', abstain: '0' },
		summary: '',
		metadata: '',
		messages,
	}
}

export const DENOMS = {
	usdt: 'peggy0xdAC17F958D2ee523a2206206994597C13D831ec7',
	wbtc: 'peggy0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599',
	nexo: 'peggy0xB62132e35a6c13ee1EE0f84dC5d40bad8d815206',
	drugs: 'factory/inj178zy7myyxewek7ka7v9hru8ycpvfnen6xeps89/DRUGS',
}

const TOKENS: Record<string, TokenInfo> = {
	inj: { symbol: 'INJ', decimals: 18 },
	[DENOMS.usdt]: { symbol: 'USDT', decimals: 6 },
	[DENOMS.wbtc]: { symbol: 'wBTC', decimals: 8 },
	[DENOMS.nexo]: { symbol: 'NEXO', decimals: 18 },
	[DENOMS.drugs]: { symbol: 'DRUGS', decimals: 18 },
}

const PRICES: Record<string, number> = { inj: 5.27, [DENOMS.usdt]: 1 }

export const MARKET_IDS = {
	lit: '0xe80a9831d803cbac31f66d07f82c76b8959575261e3290a8ea16e1fa241e76fa',
	arkb: '0x44672f326a2b71a8c12808da73351a38c3287372965b14ddf61929a14753bbd2',
}

const MARKETS: Record<string, MarketRef> = {
	[MARKET_IDS.lit]: { ticker: 'LIT/USDT PERP', kind: 'perp', quoteDenom: DENOMS.usdt, baseDecimals: 0, quoteDecimals: 6 },
	[MARKET_IDS.arkb]: { ticker: 'ARKB/USDT PERP', kind: 'perp', quoteDenom: DENOMS.usdt, baseDecimals: 0, quoteDecimals: 6 },
}

/** What the chain had when the tests were written. */
const NOW: Record<string, MarketNow> = {
	[MARKET_IDS.lit]: { initial_margin_ratio: '0.2', maintenance_margin_ratio: '0.1', status: 'Active', ticker: 'LIT/USDT PERP' },
}

const PARAMS: Record<string, Record<string, unknown>> = {
	staking: { unbonding_time: '1814400s', max_validators: 50, max_entries: 7, historical_entries: 10000, bond_denom: 'inj', min_commission_rate: '0.050000000000000000' },
}

const LIGHT_CLIENTS: Record<string, string> = { '07-tendermint-135': 'sommelier-3', '07-tendermint-144': 'kaiyo-1' }

/** A fake Env: fixed answers, other proposals from `others`. */
export function fakeEnv(others: Proposal[] = []): Env {
	return {
		token: async (d) => TOKENS[d],
		price: async (d) => PRICES[d],
		market: async (id) => MARKETS[id],
		marketNow: async (id) => NOW[id],
		params: async (m) => PARAMS[m],
		addressName: async () => undefined,
		ibcChain: async (id) => LIGHT_CLIENTS[id],
		blockTime: async (h) => ({ at: Date.parse('2026-12-17T15:14:00Z') + (h - 197_000_000) * 500, estimated: h > 197_550_000 }),
		passedBefore: async (id, types) => others.filter((p) => p.id < id && p.status === 'passed' && p.types.some((t) => types.includes(t))).map((p) => p.id).sort((a, b) => b - a),
		proposal: async (id) => others.find((p) => p.id === id),
		now: () => Date.parse('2026-12-25T12:00:00Z'),
		label: (t) => t.split('.').pop() ?? t,
	}
}
