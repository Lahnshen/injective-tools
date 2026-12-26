import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { isAccountAddress } from '../lib/address'
import { isRestricted, restrictedCountries } from '../lib/buyback/screening'
import { getTicket, parseTicketRequest, startSignIn, TicketError } from '../lib/buyback/ticket'
import { cached } from '../lib/cache'
import { grpcWeb, message, pb, type Proto } from '../lib/grpcweb'
import { getJson, lcd, postJson, UpstreamError, wasmQuery } from '../lib/http'
import { getPrices } from '../lib/tokens/prices'
import { lookupTokens } from '../lib/tokens/resolve'
import { mapLimit } from '../lib/tokens/util'

// /api/buyback: Injective's Community BuyBack (docs/research/buyback.md). Users commit INJ to the CBB contract during a
// round's commit window; the contract bids it all in the chain's burn auction (the INJ is burned) and each participant
// can then claim a pro-rata share of the revenue basket it won.
//   GET /round                  the current round: window, caps, committed, revenue basket with USD, all-time burn (30 s)
//   GET /account/:address       eligibility for the current round, deposit, past rounds and claims, next-round stake check (20 s)
//   GET /history                the last 12 finished rounds (5 min)
//   POST /auth/start {address}  the text to sign to get a commit ticket (lib/buyback/ticket.ts)
//   POST /ticket {address, message, signature, amount}  that signature → a one-time tx_id for join_pool
//   GET /restricted-countries   where the BuyBack isn't offered (1 h)
// Chain reads go through the public LCD, which answers bursts with 429: everything is cached and at most 4 LCD calls
// run at once per request. Phases and verdicts are worked out per request from the cached data, so a window that opens
// or closes shows at once instead of after the caches expire.
export const router = new Hono()

export const CONTRACT = 'inj10n78w79xhxmytnuhjcck633nj4e7hrqaglgnfz'
const AUCTION_INDEXER = 'https://k8s.global.mainnet.auction.grpc-web.injective.network'
const AUCTION_RPC = 'injective_auction_rpc.InjectiveAuctionRPC'
const ARCHIVER = 'https://archiver.grpc-web.mainnet.ovh.injective.network'
const ARCHIVER_RPC = 'injective_archiver_rpc.InjectiveArchiverRPC'
const BFF = 'https://bff-api.injective.network'
const STAKING_API = 'https://staking.mainnet.ovh.injective.network'
const INJ_DECIMALS = 18
const DAY_MS = 86_400_000
const LCD_PARALLEL = 4
// The next-round stake check comes from three outside services: the account answer doesn't wait longer than this for
// them (the check keeps running and is cached for the next request).
const STAKE_CHECK_WAIT_MS = 6_000

// ---------- response types (apps/web/src/lib/features/buyback/types.ts mirrors them) ----------

export type Coin = { denom: string; amount: string }
/** A coin with its USD value, when a price is known. */
export type PricedCoin = Coin & { usd?: number }

/** upcoming: commits not open yet · open: commit window · closed: commits closed, auction running · settled: auction over, rewards claimable. */
export type Phase = 'upcoming' | 'open' | 'closed' | 'settled'

export type BuybackRound = {
	contractRoundId: number
	/** The chain burn-auction round the contract bids in. */
	chainRoundId: number
	phase: Phase
	/** ISO times. */
	commitStart: string
	commitEnd: string
	auctionEnd: string
	/** INJ base units. */
	totalCommitted: string
	roundCap: string
	walletCap: string
	minCommit: string
	/** First-come seats for addresses not on the whitelist. */
	slots: { used: number; total: number }
	/** INJ the contract bid in the chain auction ('0' until it bids). */
	bidAmount: string
	/** The revenue basket (raw base units per denom). */
	basket: PricedCoin[]
	/** Sum of the priced basket entries; null when no price is available. */
	basketUsd: number | null
	injPriceUsd: number | null
	/** INJ burned by every burn auction so far (base units) and its USD value at the time. */
	totalBurnedAllTime: { amount: string; usd: number | null } | null
}

export type JoinBlock = 'not_started' | 'round_closed' | 'already_joined' | 'blacklisted' | 'not_whitelisted' | 'round_full'

export type AccountRound = {
	contractRoundId: number
	chainRound: number
	/** INJ committed, base units ('0' when the commit was refunded). */
	deposited: string
	/** The contract sent the commit back (the address was excluded from the round): nothing was burned or earned. */
	refunded: boolean
	/** Rewards waiting to be claimed (the contract confirmed it, and the round's auction is over). */
	claimable: boolean
	/** What the claim paid out, with its USD value at the auction. */
	claimed: PricedCoin[]
	/** The reward share: what was claimed, or for claimable rounds the share the contract will pay (computed its way). */
	earned: PricedCoin[]
}

export type Campaign = {
	id: string
	title: string
	/** ISO; the end of the stake window. */
	deadline: string
	active: boolean
	stakeWindowDays: number
	/** INJ (human units) to keep staked over the whole window: wallets older than the window, and newer ones. */
	requiredStakeOld: string
	requiredStakeNew: string
}

export type StakeCheck = {
	/** 'existing' (seen on chain before the window) needs requiredStakeOld, 'new' requiredStakeNew, 'too_new' can't qualify. */
	walletClass: 'existing' | 'new' | 'too_new'
	/** When the archiver first saw the wallet (ISO); null when it has no record (then treated as existing). */
	firstSeen: string | null
	/** INJ (human units) checked. */
	required: string
	from: string
	to: string
	/**
	 * passed: staked ≥ required for the whole window; failed: not (or 'too_new'); unknown: the staking index doesn't
	 * cover the window completely, or gave an answer this code doesn't know.
	 */
	result: 'passed' | 'failed' | 'unknown'
	/** Lowest stake seen in the window (INJ, human units), when reported. */
	minimumStaked?: string
	/** First time the stake was below the requirement (ISO). */
	firstViolation?: string
}

export type BuybackAccount = {
	address: string
	contractRoundId: number
	chainRoundId: number
	roundPhase: Phase
	/** The indexer's AuctionAccountStatus for the chain round: 'whitelisted' | 'not_listed' | 'blacklisted' | 'unknown' (indexer down). */
	status: string
	/** On the contract's whitelist for the current round (the contract keeps a record for every whitelisted address). */
	whitelisted: boolean
	joined: boolean
	/** INJ committed this round, base units. */
	deposit: string
	canJoin: boolean
	reason?: { code: JoinBlock; message: string }
	/** min(walletCap, roundCap − totalCommitted), base units ('0' when it can't join). */
	maxCommit: string
	/** Rounds this address took part in, newest first (includes the current one). Empty when historyError is set. */
	history: AccountRound[]
	/** Why the past rounds couldn't be loaded; the current round's verdict doesn't depend on them. */
	historyError?: string
	nextRound: {
		campaign: Campaign | null
		stakeCheck: StakeCheck | null
		/** Why the stake check is missing, when it failed or took too long (then: "couldn't check", never "not met"). */
		stakeCheckError?: string
	}
}

export type HistoryRound = {
	chainRound: number
	contractRoundId: number | null
	/** ISO end of the chain auction. */
	endTime: string
	/** USD value of the basket at the auction; null when the indexer has no prices. */
	basketUsd: number | null
	/** INJ bid by the winner (burned), base units. */
	winningBid: string
	winningBidUsd: number | null
	winner: string
}

// ---------- upstream errors ----------

/** Which outside service a failure came from, for messages the page can show as they are. */
const SERVICES: [RegExp, string][] = [
	[/lcd\.injective\.network/, 'The Injective node'],
	[/auction\.grpc-web/, 'Injective’s auction indexer'],
	[/archiver/, 'Injective’s archiver'],
	[/staking\.mainnet/, 'Injective’s staking service'],
	[/bff-api/, 'Injective’s campaign service'],
	[/cloudfront/, 'Injective’s screening list'],
	[/asset/, 'The price service'],
]

/** An upstream failure as one short sentence: which service, and what happened. */
function readableUpstream(err: unknown): string {
	const raw = err instanceof Error ? err.message : String(err)
	const who = SERVICES.find(([re]) => re.test(raw))?.[1] ?? 'An Injective service'
	if (/timed out/i.test(raw)) return `${who} didn’t answer in time. Try again in a moment.`
	if (/busy|answered 429/i.test(raw)) return `${who} is busy. Try again in a few seconds.`
	if (/could not be reached/i.test(raw)) return `${who} couldn’t be reached. Try again in a moment.`
	const status = /answered (\d{3})/.exec(raw)?.[1]
	return `${who} answered with an error${status ? ` (${status})` : ''}. Try again in a moment.`
}

/**
 * A gRPC-web call whose failures (timeouts and dropped connections included) are UpstreamErrors naming the host.
 * These services answer in well under a second; 8 s (not the default 15) keeps a hung one from holding a page past
 * the web client's own 30 s limit.
 */
async function rpc(host: string, method: string, request: Uint8Array, timeoutMs = 8_000): Promise<Proto> {
	try {
		return await grpcWeb(host, method, request, timeoutMs)
	} catch (err) {
		const why = err instanceof UpstreamError ? err.message : err instanceof Error && err.name === 'TimeoutError' ? 'timed out' : 'could not be reached'
		throw new UpstreamError(`${new URL(host).host} ${method.split('/').pop()}: ${why}`, err instanceof UpstreamError ? 502 : 504)
	}
}

/** Rejects after `ms`; the work itself goes on (its cache entry fills for the next request). */
function within<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined
	const timeout = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new UpstreamError(`${what} timed out`, 504)), ms)
	})
	return Promise.race([work, timeout]).finally(() => clearTimeout(timer))
}

// Failures from the chain and Injective's services say which service and what happened; anything else is a bug.
router.onError((err, c) => {
	if (!(err instanceof UpstreamError)) {
		console.error(c.req.method, c.req.path, err)
		return c.json({ error: 'Internal error' }, 500)
	}
	console.warn(c.req.method, c.req.path, err.message)
	return c.json({ error: readableUpstream(err) }, (err.status >= 500 ? err.status : 502) as 502)
})

// ---------- contract and chain reads ----------

type ContractRound = {
	id: number
	slots: number
	used_slots: number
	round_cap: string
	bid_ratio: number
	start_date: number
	end_date: number
	total_deposit: string
	wallet_cap: string
	bid_amount: string
	chain_round: number
	basket: Coin[]
}

type UserRound = { wallet: string; round_id: number; deposit: string; has_withdrawn: boolean; earn_basket: Coin[] }

// The contract's own "doesn't exist" answers. Matched exactly: a gateway's generic 404 must not read as "no record"
// (that would tell a whitelisted user they aren't on the whitelist).
const isUserNotFound = (err: unknown) => err instanceof UpstreamError && /User \S+ not found in round/i.test(err.message)
const isRoundNotFound = (err: unknown) => err instanceof UpstreamError && /Round \d+ not found/i.test(err.message)

const getRoundInfo = (id: number) => wasmQuery<ContractRound>(CONTRACT, { get_round_info: { round_id: id } })

/** A finished round's state doesn't change after its auction: cached longer. */
const pastRoundInfo = (id: number) => cached(`buyback:round-info:${id}`, 10 * 60_000, () => getRoundInfo(id))

/** The user's record for a round; undefined when the contract has none (never whitelisted or joined, or refunded). */
async function userRound(address: string, id: number): Promise<UserRound | undefined> {
	try {
		return await wasmQuery<UserRound>(CONTRACT, { get_user_round_info: { user_addr: address, round_id: id } })
	} catch (err) {
		if (isUserNotFound(err)) return undefined
		throw err
	}
}

const contractConfig = () =>
	cached('buyback:config', 10 * 60_000, () => wasmQuery<{ min_user_allocation: string }>(CONTRACT, { config: {} }))

type ModuleState = { state: { auction_round: string; auction_ending_timestamp: string; params: { auction_period: string } } }
const auctionModule = () => cached('buyback:module-state', 60_000, () => lcd<ModuleState>('/injective/auction/v1beta1/module_state'))

const auctionRpc = (method: string, request: Uint8Array, timeoutMs?: number) => rpc(AUCTION_INDEXER, `${AUCTION_RPC}/${method}`, request, timeoutMs)

// The latest contract round: the indexer knows it; the contract may already have a newer one the indexer hasn't picked
// up, so the next ids are probed too. Without the indexer, the last id seen (or round 16, live when this was written).
let lastRoundId = 16
const currentRoundId = () =>
	cached('buyback:round-id', 60_000, async () => {
		let id = lastRoundId
		try {
			// Only a shortcut past the probe below: not worth a long wait.
			const history = await auctionRpc('AuctionsHistoryV2', message(pb.sint(1, 3)), 4_000)
			for (const auction of history.messages(1)) id = Math.max(id, Number(auction.message(7)?.uint(1) ?? 0))
		} catch (err) {
			console.warn('buyback: indexer round id unavailable:', err instanceof Error ? err.message : err)
		}
		// "Round N not found" ends the probe; any other failure (a 429…) keeps the id found so far.
		for (let next = id + 1; next <= id + 3; next++) {
			try {
				await getRoundInfo(next)
				id = next
			} catch (err) {
				if (!isRoundNotFound(err)) console.warn('buyback: round probe failed:', err instanceof Error ? err.message : err)
				break
			}
		}
		lastRoundId = id
		return id
	})

// ---------- amounts and prices ----------

/** A decimal string ('7316414', '0.5') to base units. */
function decimalToBase(value: string, decimals: number): string {
	const [whole = '0', frac = ''] = value.trim().split('.')
	if (!/^\d*$/.test(whole) || !/^\d*$/.test(frac)) return '0'
	return (BigInt(whole || '0') * 10n ** BigInt(decimals) + BigInt((frac + '0'.repeat(decimals)).slice(0, decimals) || '0')).toString()
}

const finite = (n: number) => (Number.isFinite(n) ? n : null)
const minBig = (a: bigint, b: bigint) => (a < b ? a : b)

/**
 * USD values (display only) for coins from the tokens' decimals and the price service. usd is left out where the price
 * or the decimals aren't known right now: one token the chain can't describe doesn't fail the round or the account.
 */
async function priceCoins(coins: Coin[]): Promise<{ coins: PricedCoin[]; total: number | null; injPrice: number | null }> {
	const [tokens, prices] = await Promise.all([
		lookupTokens(coins.map((c) => c.denom)).catch((err) => {
			console.warn('buyback: token lookup failed:', err instanceof Error ? err.message : err)
			return coins.map(() => undefined)
		}),
		getPrices().catch((err) => {
			console.warn('buyback: prices unavailable:', err instanceof Error ? err.message : err)
			return {} as Record<string, number>
		}),
	])
	let total: number | null = null
	const priced = coins.map((coin, i) => {
		const price = prices[coin.denom]
		const decimals = tokens[i]?.decimals
		if (price === undefined || decimals === undefined) return { ...coin }
		const usd = (Number(coin.amount) / 10 ** decimals) * price
		if (!Number.isFinite(usd)) return { ...coin }
		total = (total ?? 0) + usd
		return { ...coin, usd }
	})
	return { coins: priced, total, injPrice: prices.inj ?? null }
}

/** An indexer CoinPrices { 1 denom, 2 amount, 3 prices } with the USD value the indexer recorded at the auction. */
function indexerCoin(entry: Proto): PricedCoin {
	const coin: PricedCoin = { denom: entry.string(1), amount: entry.string(2) || '0' }
	const usd = entry.stringMap(3).auction_result_total_usd
	if (usd !== undefined && Number.isFinite(Number(usd))) coin.usd = Number(usd)
	return coin
}

// ---------- GET /round ----------

function phaseAt(round: Pick<BuybackRound, 'commitStart' | 'commitEnd' | 'auctionEnd'>, now = Date.now()): Phase {
	if (now < Date.parse(round.commitStart)) return 'upcoming'
	if (now < Date.parse(round.commitEnd)) return 'open'
	if (now < Date.parse(round.auctionEnd)) return 'closed'
	return 'settled'
}

/** The chain auction's end for a chain round: the module's current end, ± whole auction periods. */
function auctionEndMs(chainRound: number, module: ModuleState): number {
	const { auction_round, auction_ending_timestamp, params } = module.state
	return (Number(auction_ending_timestamp) + (chainRound - Number(auction_round)) * Number(params.auction_period)) * 1000
}

const burnStats = () =>
	cached('buyback:stats', 5 * 60_000, async () => {
		const stats = await auctionRpc('AuctionsStats', message())
		const usd = Number(stats.string(2))
		return { amount: decimalToBase(stats.string(1) || '0', INJ_DECIMALS), usd: stats.string(2) ? finite(usd) : null }
	})

async function loadRound(): Promise<BuybackRound> {
	const id = await currentRoundId()
	const [round, config, module, burned] = await Promise.all([
		getRoundInfo(id),
		contractConfig(),
		auctionModule(),
		// Decoration: the round doesn't wait long for it (the lookup goes on and is cached for the next load).
		within(burnStats(), 3_000, 'auction.grpc-web AuctionsStats').catch((err) => {
			console.warn('buyback: AuctionsStats unavailable:', err instanceof Error ? err.message : err)
			return null
		}),
	])
	const times = {
		commitStart: new Date(round.start_date * 1000).toISOString(),
		commitEnd: new Date(round.end_date * 1000).toISOString(),
		auctionEnd: new Date(auctionEndMs(round.chain_round, module)).toISOString(),
	}
	const { coins, total, injPrice } = await priceCoins(round.basket)
	return {
		contractRoundId: round.id,
		chainRoundId: round.chain_round,
		phase: phaseAt(times),
		...times,
		totalCommitted: round.total_deposit,
		roundCap: round.round_cap,
		walletCap: round.wallet_cap,
		minCommit: config.min_user_allocation,
		slots: { used: round.used_slots, total: round.slots },
		bidAmount: round.bid_amount,
		basket: coins,
		basketUsd: total,
		injPriceUsd: injPrice,
		totalBurnedAllTime: burned,
	}
}

/** The current round (cached 30 s) with its phase as of now. */
async function getRound(): Promise<BuybackRound> {
	const round = await cached('buyback:round', 30_000, loadRound)
	return { ...round, phase: phaseAt(round) }
}

router.get('/round', async (c) => c.json(await getRound()))

// ---------- GET /account/:address ----------

const BLOCK_MESSAGES: Record<JoinBlock, string> = {
	not_started: 'The commit window hasn’t opened yet.',
	round_closed: 'Commits for this round are closed.',
	already_joined: 'You already committed this round (one commit per address per round).',
	blacklisted: 'This address is excluded from this round.',
	not_whitelisted: 'This address isn’t on this round’s whitelist.',
	round_full: 'The round is full: the round cap has been reached.',
}

async function accountStatus(chainRound: number, address: string): Promise<string> {
	const res = await auctionRpc('AuctionAccountStatus', message(pb.sint(1, chainRound), pb.string(2, address)))
	return res.string(1)
}

/**
 * Rounds the address took part in (indexer), settled with the contract. The indexer's claimed assets are final; every
 * other row is checked with the contract, which is the authority: a missing record means the commit was refunded
 * (blacklisted addresses get their INJ back and their record removed); has_withdrawn means claimed (its earn_basket
 * is what was paid); otherwise the round is claimable once its chain auction is over, and the share is computed the way
 * the contract pays it, floor(basket × deposit / total_deposit) per denom (earn_basket is only filled at claim).
 */
async function accountHistory(
	address: string,
	current: { id: number; user: Promise<UserRound | undefined> },
	chainRoundNow: Promise<number>,
): Promise<AccountRound[]> {
	const [res, auctionRound] = await Promise.all([auctionRpc('AccountAuctionsV2', message(pb.string(1, address), pb.sint(2, 50))), chainRoundNow])
	const rows = res.messages(1).map((row): AccountRound => {
		const claimed = row.messages(5).map(indexerCoin)
		return {
			contractRoundId: Number(row.uint(1)),
			chainRound: Number(row.uint(2)),
			deposited: row.string(3) || '0',
			refunded: false,
			claimable: false,
			claimed,
			earned: claimed,
		}
	})
	rows.sort((a, b) => b.contractRoundId - a.contractRoundId)

	const toPrice: AccountRound[] = []
	await mapLimit(
		rows.filter((r) => !r.claimed.length && r.contractRoundId > 0),
		LCD_PARALLEL,
		async (row) => {
			const user = await (row.contractRoundId === current.id ? current.user : userRound(address, row.contractRoundId))
			const deposit = BigInt(user?.deposit ?? '0')
			if (!user || deposit === 0n) {
				row.refunded = BigInt(row.deposited) > 0n
				row.deposited = '0'
				return
			}
			row.deposited = user.deposit
			if (user.has_withdrawn) {
				// Claimed moments ago, before the indexer recorded it.
				row.claimed = row.earned = user.earn_basket.filter((c) => c.amount !== '0')
			} else if (row.chainRound < auctionRound) {
				const round = await pastRoundInfo(row.contractRoundId)
				const total = BigInt(round.total_deposit)
				row.claimable = total > 0n
				row.earned = total > 0n ? round.basket.map((c) => ({ denom: c.denom, amount: ((BigInt(c.amount) * deposit) / total).toString() })).filter((c) => c.amount !== '0') : []
			} else return // its auction is still running
			toPrice.push(row)
		},
	)
	await Promise.all(
		toPrice.map(async (row) => {
			row.earned = (await priceCoins(row.earned)).coins
			if (!row.claimable) row.claimed = row.earned
		}),
	)
	return rows
}

// The social-task campaign of Injective One, whose stake requirement tracks who gets whitelisted (buyback.md §6).
const getCampaign = () =>
	cached('buyback:campaign', 10 * 60_000, async (): Promise<Campaign | null> => {
		type Raw = {
			id: string
			title: string
			isActive: boolean
			stake_time_window: number
			new_user_stake_amount: string
			old_user_stake_amount: string
			deadline: string
			createdAt: string
		}
		const { data } = await getJson<{ data?: Raw[] }>(`${BFF}/api/v1/cbb/campaign`)
		const list = [...(data ?? [])].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
		const raw = list.find((c) => c.isActive) ?? list[0]
		if (!raw) return null
		return {
			id: raw.id,
			title: raw.title,
			deadline: raw.deadline,
			active: raw.isActive && Date.parse(raw.deadline) > Date.now(),
			stakeWindowDays: raw.stake_time_window,
			requiredStakeOld: raw.old_user_stake_amount,
			requiredStakeNew: raw.new_user_stake_amount,
		}
	})

/** When the archiver first saw the address (it reports its own indexing floor for older wallets: exact=false). */
const firstSeen = (address: string) =>
	cached(`buyback:first-seen:${address}`, 60 * 60_000, async () => {
		const res = await rpc(ARCHIVER, `${ARCHIVER_RPC}/AccountFirstSeen`, message(pb.string(1, address)))
		return res.string(2) || null
	})

type StakeVerify = {
	status: string
	minimum?: string
	first_violation?: { time: string }
	coverage?: { complete: boolean }
}

/**
 * Injective One's stake rule: the window is the stake_time_window days before the deadline; a wallet first seen before
 * the window needs the old-user amount, one first seen inside it the new-user amount, one first seen after can't qualify.
 * Checked with the staking service: staked ≥ amount for the whole window ('all'), up to now if the deadline is ahead.
 * If the archiver can't say how old the wallet is, the check fails as a whole (the requirement depends on it).
 */
const stakeCheck = (address: string, campaign: Campaign) =>
	cached(`buyback:stake-check:${campaign.id}:${address}`, 10 * 60_000, async (): Promise<StakeCheck> => {
		const cutoff = Date.parse(campaign.deadline)
		const start = cutoff - campaign.stakeWindowDays * DAY_MS
		const seen = await firstSeen(address)
		const seenMs = seen ? Date.parse(seen) : Number.NaN
		const walletClass: StakeCheck['walletClass'] = !seen || seenMs <= start ? 'existing' : seenMs < cutoff ? 'new' : 'too_new'
		const required = walletClass === 'new' ? campaign.requiredStakeNew : campaign.requiredStakeOld
		const from = new Date(start).toISOString()
		const to = new Date(Math.min(Date.now(), cutoff)).toISOString()
		if (walletClass === 'too_new') return { walletClass, firstSeen: seen, required, from, to, result: 'failed' }
		const res = await postJson<StakeVerify>(`${STAKING_API}/staking/verify`, { account: address, from, to, amount: required, comparison: 'gte', mode: 'all' })
		// Only a complete answer is a verdict: 'unknown' (index lag, window before its snapshot) or anything new isn't.
		const complete = res.coverage?.complete === true
		const result = complete && res.status === 'passed' ? 'passed' : complete && res.status === 'failed' ? 'failed' : 'unknown'
		return { walletClass, firstSeen: seen, required, from, to, result, minimumStaked: res.minimum, firstViolation: res.first_violation?.time }
	})

async function nextRound(address: string): Promise<BuybackAccount['nextRound']> {
	const deadline = Date.now() + STAKE_CHECK_WAIT_MS
	const campaign = await within(getCampaign(), STAKE_CHECK_WAIT_MS, 'bff-api campaign').catch((err) => {
		console.warn('buyback: campaign unavailable:', err instanceof Error ? err.message : err)
		return null
	})
	if (!campaign) return { campaign: null, stakeCheck: null }
	try {
		return { campaign, stakeCheck: await within(stakeCheck(address, campaign), Math.max(0, deadline - Date.now()), 'staking.mainnet verify') }
	} catch (err) {
		console.warn('buyback: stake check failed:', err instanceof Error ? err.message : err)
		return { campaign, stakeCheck: null, stakeCheckError: readableUpstream(err) }
	}
}

/** What the account view needs about an address for the current round (cached 20 s; the verdict is worked out per request). */
type AccountData = {
	status: string
	user: UserRound | undefined
	history: AccountRound[]
	historyError?: string
	nextRound: BuybackAccount['nextRound']
}

async function loadAccountData(address: string, round: BuybackRound): Promise<AccountData> {
	// The contract's record decides the current round, so a failure there fails the request ("couldn't check");
	// the indexer's status (only needed to tell "blacklisted" apart) and the history may be missing. All in parallel.
	const user = userRound(address, round.contractRoundId)
	const chainRoundNow = auctionModule().then((m) => Number(m.state.auction_round))
	const [record, status, history, next] = await Promise.all([
		user,
		accountStatus(round.chainRoundId, address).catch((err) => {
			console.warn('buyback: AuctionAccountStatus unavailable:', err instanceof Error ? err.message : err)
			return ''
		}),
		accountHistory(address, { id: round.contractRoundId, user }, chainRoundNow).then(
			(rows) => ({ rows, error: undefined }),
			(err) => {
				console.warn('buyback: account history unavailable:', err instanceof Error ? err.message : err)
				return { rows: [], error: readableUpstream(err) }
			},
		),
		nextRound(address),
	])
	return { status, user: record, history: history.rows, ...(history.error ? { historyError: history.error } : {}), nextRound: next }
}

/** The verdict for the current round, from the round as of now and the address's (cached) data. */
function accountView(address: string, round: BuybackRound, data: AccountData): BuybackAccount {
	const { status, user } = data
	const deposit = BigInt(user?.deposit ?? '0')
	const joined = deposit > 0n
	// The contract keeps a record (deposit 0) for every whitelisted address and removes it when one is excluded: it
	// decides, whatever the indexer says.
	const whitelisted = !!user
	const seatsLeft = round.slots.total - round.slots.used
	const remaining = BigInt(round.roundCap) - BigInt(round.totalCommitted)
	const maxCommit = minBig(BigInt(round.walletCap), remaining > 0n ? remaining : 0n)

	let code: JoinBlock | undefined
	if (round.phase === 'upcoming') code = 'not_started'
	else if (round.phase !== 'open') code = 'round_closed'
	else if (joined) code = 'already_joined'
	else if (/black/i.test(status)) code = 'blacklisted'
	else if (!whitelisted && seatsLeft <= 0) code = 'not_whitelisted'
	else if (maxCommit < BigInt(round.minCommit)) code = 'round_full'

	return {
		address,
		contractRoundId: round.contractRoundId,
		chainRoundId: round.chainRoundId,
		roundPhase: round.phase,
		status: status || 'unknown',
		whitelisted,
		joined,
		deposit: deposit.toString(),
		canJoin: !code,
		...(code ? { reason: { code, message: BLOCK_MESSAGES[code] } } : {}),
		maxCommit: code ? '0' : maxCommit.toString(),
		history: data.history,
		...(data.historyError ? { historyError: data.historyError } : {}),
		nextRound: data.nextRound,
	}
}

router.get('/account/:address', async (c) => {
	const address = c.req.param('address')
	if (!isAccountAddress(address)) return c.json({ error: 'Not an Injective address (inj1…, 42 characters)' }, 400)
	const round = await getRound()
	const data = await cached(`buyback:account:${round.contractRoundId}:${address}`, 20_000, () => loadAccountData(address, round))
	return c.json(accountView(address, round, data))
})

// ---------- GET /history ----------

// One extra row: the newest is usually the round still running. Which rows have ended is decided per request.
async function loadHistory(): Promise<HistoryRound[]> {
	const res = await auctionRpc('AuctionsHistoryV2', message(pb.sint(1, 13)))
	return res
		.messages(1)
		.map((a) => {
			const contract = a.message(7)
			const basket = a.messages(2).map(indexerCoin)
			const priced = basket.filter((c) => c.usd !== undefined)
			const bidUsd = Number(a.string(8))
			return {
				chainRound: Number(a.uint(4)),
				contractRoundId: contract ? Number(contract.uint(1)) : null,
				endTime: new Date(Number(a.sint(5))).toISOString(),
				basketUsd: priced.length ? priced.reduce((sum, c) => sum + c.usd!, 0) : null,
				winningBid: a.string(3) || '0',
				winningBidUsd: a.string(8) ? finite(bidUsd) : null,
				winner: a.string(1),
			}
		})
}

router.get('/history', async (c) => {
	const rounds = await cached('buyback:history', 5 * 60_000, loadHistory)
	const now = Date.now()
	return c.json(rounds.filter((r) => Date.parse(r.endTime) <= now).slice(0, 12))
})

// ---------- commit tickets: POST /auth/start, POST /ticket (lib/buyback/ticket.ts) ----------

// Rate limits for both routes are with the others in index.ts (10 a minute per client).
// Both bodies are a few hundred bytes.
const smallBody = bodyLimit({ maxSize: 4096, onError: (c) => c.json({ error: 'Request too large.' }, 413) })

const RESTRICTED = 'This account can’t take part in the Community BuyBack.'

/** A 403 when the address is on Injective's restricted list; undefined when it may go on. Fails closed. */
async function screen(c: Context, address: string): Promise<Response | undefined> {
	try {
		return (await isRestricted(address)) ? c.json({ error: RESTRICTED }, 403) : undefined
	} catch {
		console.warn('buyback ticket: restricted list unavailable')
		return c.json({ error: 'Couldn’t check the restricted-accounts list. Try again in a minute.' }, 502)
	}
}

/**
 * The answer for a failed ticket step. Only TicketError messages reach the client; anything else is logged by name
 * alone, since these requests carry a signature.
 */
function ticketFailure(c: Context, err: unknown): Response {
	if (err instanceof TicketError) return c.json({ error: err.message }, err.status)
	console.error('buyback ticket: internal error', err instanceof Error ? err.name : typeof err)
	return c.json({ error: 'Internal error' }, 500)
}

router.post('/auth/start', smallBody, async (c) => {
	c.header('Cache-Control', 'no-store')
	const { address } = ((await c.req.json().catch(() => undefined)) ?? {}) as { address?: unknown }
	if (typeof address !== 'string' || !isAccountAddress(address)) return c.json({ error: 'Not an Injective address (inj1…, 42 characters).' }, 400)
	// Screened before the user is asked to sign anything; /ticket checks again.
	const blocked = await screen(c, address)
	if (blocked) return blocked
	try {
		return c.json(await startSignIn(address))
	} catch (err) {
		return ticketFailure(c, err)
	}
})

router.post('/ticket', smallBody, async (c) => {
	c.header('Cache-Control', 'no-store')
	const req = parseTicketRequest(await c.req.json().catch(() => undefined))
	if ('error' in req) return c.json({ error: req.error }, 400)
	const blocked = await screen(c, req.address)
	if (blocked) return blocked
	try {
		return c.json({ txId: await getTicket(req) })
	} catch (err) {
		return ticketFailure(c, err)
	}
})

router.get('/restricted-countries', async (c) => c.json(await restrictedCountries()))
