import { createHash } from 'node:crypto'
import { Hono } from 'hono'
import { cached } from '../lib/cache'
import { lcd, UpstreamError } from '../lib/http'

// /api/stake: network-wide staking figures and the active validator set, from the chain's LCD.
// The connected account's delegations, rewards and unbondings are read by the browser straight from the LCD (fresh).
export const router = new Hono()

const TTL = 10 * 60_000
const SECONDS_PER_YEAR = 365 * 24 * 60 * 60
// Blocks between the two blocks we time to measure the real block time. The official LCD keeps ~100k blocks of
// history, so this stays well inside what it can serve (about 8 hours of blocks).
const BLOCK_SAMPLE = 50_000

export type StakeOverview = {
	/** Yearly staking reward rate for a delegator before validator commission, as a fraction (0.078 = 7.8%). */
	apr: number
	/** The same rate as the chain's own parameters state it (assuming its nominal block time). For reference only. */
	nominalApr: number
	/** Mint module's current inflation rate (fraction). */
	inflation: number
	/** Bonded INJ, base units. */
	bondedTokens: string
	/** bondedTokens / totalSupply. */
	bondedRatio: number
	/** Share of rewards that goes to the community pool (fraction). */
	communityTax: number
	unbondingDays: number
	/** Most unbonding (or redelegation) entries a delegator may have with one validator (or pair) at once. */
	maxEntries: number
	/** Total INJ supply, base units. */
	totalSupply: string
	/** Average seconds per block over BLOCK_SAMPLE blocks (the last good measurement); null when none ever succeeded. */
	blockTime: number | null
	/** True when blockTime is null, so apr is the nominal figure: an estimate the page marks as such. */
	nominal: boolean
	/** What the mint module assumes, from its blocks_per_year parameter. */
	nominalBlockTime: number
}

export type StakeValidator = {
	operatorAddress: string
	/** What its blocks name it by, hex, upper case ('' for a kind of key we don't know). */
	consensus: string
	moniker: string
	identity: string
	website: string
	details: string
	/** Commission rate (fraction). */
	commission: number
	maxCommission: number
	/** Bonded INJ, base units. */
	votingPower: string
	/** Share of all bonded INJ (fraction). */
	votingPowerShare: number
	status: 'bonded' | 'unbonding' | 'unbonded'
	jailed: boolean
	/** Delegator APR with this validator: overview apr × (1 − commission). */
	apr: number
}

type LcdValidator = {
	operator_address: string
	consensus_pubkey?: { '@type': string; key: string }
	jailed: boolean
	status: string
	tokens: string
	description: { moniker: string; identity: string; website: string; details: string }
	commission: { commission_rates: { rate: string; max_rate: string } }
}

const STATUS: Record<string, StakeValidator['status']> = {
	BOND_STATUS_BONDED: 'bonded',
	BOND_STATUS_UNBONDING: 'unbonding',
	BOND_STATUS_UNBONDED: 'unbonded',
}

// The official LCD rate-limits bursts per IP (429, cleared after ~15 s). A cold cache needs ~10 requests, so they go
// out a few at a time, and a 429 is retried with backoff instead of failing the page.
const MAX_ACTIVE = 3
let active = 0
const waiting: (() => void)[] = []

async function get<T>(path: string): Promise<T> {
	if (active >= MAX_ACTIVE) await new Promise<void>((resolve) => waiting.push(resolve))
	active++
	try {
		for (let attempt = 1; ; attempt++) {
			try {
				return await lcd<T>(path)
			} catch (err) {
				if (attempt >= 5 || !(err instanceof UpstreamError) || !/ 429\b/.test(err.message)) throw err
				await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1)))
			}
		}
	} finally {
		active--
		waiting.shift()?.()
	}
}

type Block = { block: { header: { height: string; time: string } } }

// Block times are RFC 3339 with nanoseconds; Date.parse wants at most milliseconds.
const blockTimeMs = (b: Block) => Date.parse(b.block.header.time.replace(/(\.\d{3})\d+/, '$1'))

/** Average seconds per block over the last BLOCK_SAMPLE blocks. Throws when the LCD can't serve the older block. */
async function measureBlockTime(): Promise<number> {
	const latest = await get<Block>('/cosmos/base/tendermint/v1beta1/blocks/latest')
	const height = Number(latest.block.header.height)
	const older = await get<Block>(`/cosmos/base/tendermint/v1beta1/blocks/${height - BLOCK_SAMPLE}`)
	const seconds = (blockTimeMs(latest) - blockTimeMs(older)) / 1000 / BLOCK_SAMPLE
	if (!Number.isFinite(seconds) || seconds <= 0) throw new Error(`Implausible block time: ${seconds}`)
	return seconds
}

// The average block time barely moves, but the lookback block can fall out of the LCD's pruned history (or the call can
// be rate-limited). So it has its own cache: measured once a day, and a failed measurement reuses the last good one for
// up to a week. Only when none has ever succeeded does the APR fall back to the nominal figure.
const BLOCK_TIME_TTL = 24 * 60 * 60_000
const BLOCK_TIME_STALE = 7 * 24 * 60 * 60_000
const blockTime = () => cached('stake:blockTime', BLOCK_TIME_TTL, measureBlockTime, BLOCK_TIME_STALE).catch(() => null)

/** The ratio a / b of two base-unit integers (or LCD decimals), as a float. Display math only. */
const ratio = (a: string, b: string) => Number(a) / Number(b)

/** The network's staking figures (the explorer's economy reads them too). */
export const overview = () =>
	cached('stake:overview', TTL, async (): Promise<StakeOverview> => {
		const [inflation, provisions, mint, pool, distribution, staking, supply, measured] = await Promise.all([
			get<{ inflation: string }>('/cosmos/mint/v1beta1/inflation'),
			get<{ annual_provisions: string }>('/cosmos/mint/v1beta1/annual_provisions'),
			get<{ params: { blocks_per_year: string } }>('/cosmos/mint/v1beta1/params'),
			get<{ pool: { bonded_tokens: string } }>('/cosmos/staking/v1beta1/pool'),
			get<{ params: { community_tax: string } }>('/cosmos/distribution/v1beta1/params'),
			get<{ params: { unbonding_time: string; max_entries: number } }>('/cosmos/staking/v1beta1/params'),
			get<{ amount: { amount: string } }>('/cosmos/bank/v1beta1/supply/by_denom?denom=inj'),
			blockTime(),
		])
		const bonded = pool.pool.bonded_tokens
		const communityTax = Number(distribution.params.community_tax)
		const nominalBlockTime = SECONDS_PER_YEAR / Number(mint.params.blocks_per_year)

		// APR. The mint module computes annual_provisions = inflation × total supply (it matches: 4.4% × 124.07M INJ =
		// 5.459M INJ in Dec 2026) and mints annual_provisions / blocks_per_year *per block*. blocks_per_year is 63,072,000,
		// i.e. it assumes 0.5 s blocks, but Injective's blocks take ~0.6 s, so fewer blocks (and fewer INJ) arrive in a
		// real year than annual_provisions says. The nominal formula, annual_provisions × (1 − community_tax) / bonded,
		// gives ~9.4%, which overstates what delegators get. We trust the block-time-corrected figure:
		//   apr = annual_provisions × (1 − community_tax) / bonded × (nominal block time / measured block time)
		// which comes to ~7.8%. It's the same correction Injective's own Hub applies (injective-ui's param store scales
		// by on-chain vs actual block time) and agrees with cosmos.directory's calculated_apr for Injective (7.84%).
		// Fee rewards (tx fees paid to stakers) are not included; they are small next to inflation.
		const nominalApr = (ratio(provisions.annual_provisions, bonded) || 0) * (1 - communityTax)
		const apr = measured ? nominalApr * (nominalBlockTime / measured) : nominalApr

		return {
			apr,
			nominalApr,
			inflation: Number(inflation.inflation),
			bondedTokens: bonded,
			bondedRatio: ratio(bonded, supply.amount.amount),
			communityTax,
			unbondingDays: Math.round(parseInt(staking.params.unbonding_time) / 86_400),
			maxEntries: Number(staking.params.max_entries),
			totalSupply: supply.amount.amount,
			blockTime: measured,
			nominal: !measured,
			nominalBlockTime,
		}
	})

/** The address of the key a validator signs blocks with: the first 20 bytes of its SHA-256. */
const consensusOf = (key: LcdValidator['consensus_pubkey']) =>
	key?.['@type'].endsWith('ed25519.PubKey') ? createHash('sha256').update(Buffer.from(key.key, 'base64')).digest('hex').slice(0, 40).toUpperCase() : ''

const validators = () =>
	cached('stake:validators', TTL, async (): Promise<StakeValidator[]> => {
		const [{ apr }, { validators: list }] = await Promise.all([
			overview(),
			get<{ validators: LcdValidator[] }>('/cosmos/staking/v1beta1/validators?status=BOND_STATUS_BONDED&pagination.limit=300'),
		])
		const total = list.reduce((sum, v) => sum + BigInt(v.tokens), 0n)
		return list
			.map((v): StakeValidator => {
				const commission = Number(v.commission.commission_rates.rate)
				return {
					operatorAddress: v.operator_address,
					consensus: consensusOf(v.consensus_pubkey),
					moniker: v.description.moniker.trim() || v.operator_address,
					identity: v.description.identity,
					website: v.description.website,
					details: v.description.details,
					commission,
					maxCommission: Number(v.commission.commission_rates.max_rate),
					votingPower: v.tokens,
					votingPowerShare: total ? ratio(v.tokens, total.toString()) : 0,
					status: STATUS[v.status] ?? 'unbonded',
					jailed: v.jailed,
					apr: apr * (1 - commission),
				}
			})
			.sort((a, b) => (BigInt(b.votingPower) > BigInt(a.votingPower) ? 1 : BigInt(b.votingPower) < BigInt(a.votingPower) ? -1 : 0))
	})

router.get('/overview', async (c) => c.json(await overview()))
router.get('/validators', async (c) => c.json(await validators()))
