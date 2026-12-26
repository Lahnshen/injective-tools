// The token registry: every source merged by denom, official list first, meme launchpad coins last. Kept fresh in the
// background (10 min). Each source's last good copy is kept on disk (DATA_DIR/tokens-<source>.json): a restart builds
// from those at once and refreshes them in the background, and an upstream that fails (GitHub's 403 rate limit, a 5xx,
// a timeout) never takes its tokens or logos out of the registry.
import type { Token } from '../../types'
import { readData, writeData } from '../store'
import { allDenomMetadata, erc20TokenPairs, tokenFromMetadata } from './chain'
import { choiceListTokens, type ChoiceToken } from './choice-list'
import { CW20_ADAPTER, erc20Of as erc20OfDenom } from './denoms'
import { injectiveListTokens } from './injective-list'
import { swr } from './util'

const REGISTRY_TTL_MS = 10 * 60_000
// Shorter than the registry's TTL so each rebuild reads fresh sources.
const SOURCE_TTL_MS = REGISTRY_TTL_MS / 2

export type Registry = { tokens: Token[]; byDenom: Map<string, Token> }

/** A source's last good value and when it was fetched (ms), in memory and on disk. */
type Copy<T> = { value: T; at: number }
const copies = new Map<string, Copy<unknown[]>>()
const refreshing = new Map<string, Promise<unknown[]>>()
/** Sources whose last fetch failed: logged once, until one works again. */
const failing = new Set<string>()
/** Set when a source brought new data (or its first, which a build may not have waited for): the next registry read rebuilds. */
let sourcesChanged = false

/**
 * One source with its last good copy. A copy younger than `ttlMs` is used as is; an older one (the disk copy, after a
 * restart) is used at once while a refresh runs in the background; with no copy at all (a first run), the build waits
 * for the fetch. A failed fetch keeps the copy and logs once. So does an answer less than half the size of the copy:
 * a list emptied upstream must not empty the registry.
 */
async function source<T extends unknown[]>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
	const file = `tokens-${key}.json`
	let copy = copies.get(key) as Copy<T> | undefined
	if (!copy) {
		const disk = await readData<Copy<T>>(file)
		if (disk && Array.isArray(disk.value) && typeof disk.at === 'number' && !copies.has(key)) copies.set(key, (copy = disk))
		copy ??= copies.get(key) as Copy<T> | undefined
	}
	if (copy && Date.now() - copy.at < ttlMs) return copy.value
	let refresh = refreshing.get(key) as Promise<T> | undefined
	if (!refresh) {
		refresh = load()
			.then((value) => {
				const last = copies.get(key) as Copy<T> | undefined
				if (last && value.length < last.value.length / 2) throw new Error(`it answered ${value.length} entries, against ${last.value.length} last time`)
				const fresh: Copy<T> = { value, at: Date.now() }
				copies.set(key, fresh)
				void writeData(file, fresh)
				if (failing.delete(key)) console.info(`token source ${key} works again`)
				if (!last || JSON.stringify(last.value) !== JSON.stringify(value)) sourcesChanged = true
				return value
			})
			.catch((err) => {
				if (!failing.has(key)) {
					failing.add(key)
					const kept = copies.get(key)
					console.warn(`token source ${key} failed${kept ? `, keeping its copy from ${new Date(kept.at).toISOString()}` : ''}:`, err instanceof Error ? err.message : err)
				}
				throw err
			})
			.finally(() => refreshing.delete(key))
		refreshing.set(key, refresh)
	}
	if (copy) {
		refresh.catch(() => {}) // handled above; the copy answers this build
		return copy.value
	}
	return refresh
}

const HINJ = 'inj18luqttqyckgpddndh8hvaq25d5nfwjc78m56lc'
const FHINJ = 'inj1mgvmfup2878hdvt7gvxnpwwehh8rta4shnltkc'
/** Hydro's INJ liquid staking tokens (docs/research/hydro.md §1); prices.ts values them in INJ. */
export const HYDRO_DENOMS = {
	/** hINJ, minted and redeemed 1:1 with INJ: its CW20 and its CW20-adapter bank form. */
	hinj: `cw20:${HINJ}`,
	hinjBank: `factory/${CW20_ADAPTER}/${HINJ}`,
	/** yINJ, yield-bearing: worth total_bonded / supply INJ. */
	yinj: 'factory/inj1etz0laas6h7vemg3qtd67jpr6lh8v7xz7gfzqw/yINJ',
	/** fhINJ, a tokenized hINJ farm position. */
	fhinj: `cw20:${FHINJ}`,
} as const
const HYDRO_ICONS = 'https://assets.hydroprotocol.finance/new-icons' // where Hydro's own app loads its token icons

/**
 * The app's corrections, applied after every source: tokens the lists name wrongly, or lack (the Hydro ones are in
 * docs/research/hydro.md §1). Given fields replace the merged ones, except `logo`, which only fills a missing one.
 * Peggy and erc20 denoms match without case.
 */
const CORRECTIONS: (Partial<Token> & { denom: string })[] = [
	// hINJ's CW20 form, the one Hydro's LSD and lending take: Choice verifies both forms, InjectiveLabs only the bank one.
	{ denom: HYDRO_DENOMS.hinj, verified: true, logo: `${HYDRO_ICONS}/hINJ/vector.svg` },
	// yINJ, Hydro's yield-bearing INJ: InjectiveLabs lists it unverified and without a logo.
	{ denom: HYDRO_DENOMS.yinj, verified: true, logo: `${HYDRO_ICONS}/yINJ/vector.svg` },
	// fhINJ, Hydro's tokenized hINJ farm position (collateral in its lending): in no list, so ADDED below.
	{ denom: HYDRO_DENOMS.fhinj, verified: true, logo: `${HYDRO_ICONS}/fhINJ/vector.svg` },
	// INJ bridged in from Ethereum: listed as a verified "INJ / Injective", so pickers showed two INJ.
	{ denom: 'peggy0xe28b3b32b6c345a34ff64674606124dd5aceca30', symbol: 'INJ.peggy', name: 'INJ (Peggy)', verified: false },
	// The wINJ contract the app wraps with (lib/features/wrap): the UI and Injective's docs write wINJ.
	{ denom: 'erc20:0x0000000088827d2d103ee2d9A6b781773AE03FfB', symbol: 'wINJ' },
]

/** Tokens no source lists (yet): added when missing, then corrected like the rest. */
const ADDED: Token[] = [{ denom: HYDRO_DENOMS.fhinj, kind: 'cw20', cw20: FHINJ, symbol: 'fhINJ', name: 'Hydro Farm hINJ', decimals: 18, verified: false, sources: ['hydro'] }]

function correct(byDenom: Map<string, Token>) {
	for (const t of ADDED) if (!byDenom.has(t.denom)) byDenom.set(t.denom, { ...t, sources: [...t.sources] })
	const byLower = new Map([...byDenom.values()].filter((t) => /^(peggy0x|erc20:)/.test(t.denom)).map((t) => [t.denom.toLowerCase(), t]))
	for (const { denom, logo, ...fields } of CORRECTIONS) {
		const known = byDenom.get(denom) ?? byLower.get(denom.toLowerCase())
		if (!known) continue
		Object.assign(known, fields)
		known.logo ??= logo
	}
}

/** How long a build with no copy of the meme coins yet waits for them; a slower load is in the next build. */
const MEMES_WAIT_MS = 10_000

/**
 * sprout.fun and runup.fun coins (lib/memes/tokens.ts), best effort: the registry builds without them when they fail or
 * are slow. Imported when first needed: the memes modules read the price list, which reads this registry.
 */
async function memeSource(): Promise<Token[]> {
	const load = source('memes', SOURCE_TTL_MS, async () => (await import('../memes/tokens')).memeTokens())
	const timeout = new Promise<Token[]>((resolve) => setTimeout(() => resolve([]), MEMES_WAIT_MS))
	return Promise.race([load.catch(() => [] as Token[]), timeout])
}

/**
 * Merges a token into the registry. A new denom is added (when its decimals are known); a known one keeps the earlier
 * (more official) source's decimals and, unless only the newer source verifies it, its symbol and name; it gains the
 * fields it lacks and records the source. Choice's verified tier marks a token verified; its flagged tier marks it
 * unverified whatever the other sources say (applied after the merge).
 */
function merge(byDenom: Map<string, Token>, t: Token | ChoiceToken) {
	const known = byDenom.get(t.denom)
	if (!known) {
		if (t.decimals === undefined) return
		byDenom.set(t.denom, { ...t, decimals: t.decimals, sources: [...t.sources] })
		return
	}
	for (const s of t.sources) if (!known.sources.includes(s)) known.sources.push(s)
	// A curated (verified) entry names the token better than an unverified one, which for launchpad tokens is often
	// just the subdenom (SHROOM_13_F9AC… vs Choice's SKIBI).
	if (t.verified && !known.verified) {
		known.symbol = t.symbol
		known.name = t.name
		if (t.logo) known.logo = t.logo
	}
	known.logo ??= t.logo
	known.cw20 ??= t.cw20
	known.erc20 ??= t.erc20 // chainErc20s() decides the final value
	if (t.verified) known.verified = true
}

/** '<denom> <list's ERC-20>' pairs already logged as disagreeing with the chain: once each. */
const disagreements = new Set<string>()

/**
 * Which ERC-20 shares a token's balance is the chain's call, never a list's (a wrong one would decide what a swap spends
 * and approves): an 'erc20:0x…' denom is its own address; any other bank denom has the erc20 module's token pair, or no
 * ERC-20 form at all. A list (InjectiveLabs', Choice's, a launchpad's) that names another ERC-20 is logged once.
 * Without the chain's pairs (no copy at all yet) bank denoms get no ERC-20 form. A CW20 ('cw20:') has none either: the
 * ERC-20 a list names for it (Choice does) belongs to its CW20-adapter bank denom, which has its own entry.
 */
function chainErc20s(byDenom: Map<string, Token>, pairs: Map<string, `0x${string}`> | undefined) {
	for (const t of byDenom.values()) {
		if (t.denom.startsWith('cw20:')) {
			delete t.erc20
			continue
		}
		const listed = t.erc20
		const chain = t.denom.startsWith('erc20:') ? erc20OfDenom(t.denom) : pairs?.get(t.denom)
		if (chain) t.erc20 = chain
		else delete t.erc20
		const key = `${t.denom} ${listed}`
		if (pairs && listed && listed.toLowerCase() !== chain?.toLowerCase() && !disagreements.has(key)) {
			disagreements.add(key)
			console.warn(`token registry: a list names ERC-20 ${listed} for ${t.denom}, the chain ${chain ?? 'none'}: using the chain's`)
		}
	}
}

async function build(): Promise<Registry> {
	sourcesChanged = false
	// A failed source is logged by source(); without even a saved copy it is left out of this build.
	const [official, choice, metadata, pairs, memes] = await Promise.allSettled([
		source('injective-lists', SOURCE_TTL_MS, injectiveListTokens),
		source('choice', 60 * 60_000, choiceListTokens), // reviewed by hand, changes rarely
		source('metadata', SOURCE_TTL_MS, allDenomMetadata),
		source('erc20-pairs', SOURCE_TTL_MS, async () => [...(await erc20TokenPairs())]), // [denom, erc20] pairs: a Map isn't JSON
		memeSource(),
	])
	if (official.status === 'rejected' && metadata.status === 'rejected') throw official.reason

	const byDenom = new Map<string, Token>()
	if (official.status === 'fulfilled') for (const t of official.value) merge(byDenom, t)
	const flagged: ChoiceToken[] = []
	if (choice.status === 'fulfilled')
		for (const t of choice.value) {
			merge(byDenom, t)
			if (t.sources.includes('choice-flagged')) flagged.push(t)
		}
	if (metadata.status === 'fulfilled') for (const m of metadata.value) merge(byDenom, tokenFromMetadata(m))
	// A flag outranks any other source's verification; like Choice's own apps, show none of a flagged token's art.
	for (const f of flagged) {
		const t = byDenom.get(f.denom)
		if (!t) continue
		t.verified = false
		delete t.logo
	}
	// Meme coins: the ones no other source knows are added, unverified. One already listed (InjectiveLabs' list has
	// sprout's coins, without logos) keeps its name, symbol, decimals and verification, and gains the launchpad tag, the
	// source and the coin's logo when it has none (unless Choice flagged it). erc20 denoms match without case.
	if (memes.status === 'fulfilled') {
		const byLower = new Map([...byDenom.values()].filter((t) => t.denom.startsWith('erc20:')).map((t) => [t.denom.toLowerCase(), t]))
		const flaggedDenoms = new Set(flagged.map((f) => f.denom))
		for (const m of memes.value) {
			const known = byDenom.get(m.denom) ?? byLower.get(m.denom.toLowerCase())
			if (!known) {
				byDenom.set(m.denom, { ...m, sources: [...m.sources] })
				continue
			}
			known.launchpad ??= m.launchpad
			for (const s of m.sources) if (!known.sources.includes(s)) known.sources.push(s)
			if (!known.logo && m.logo && !flaggedDenoms.has(known.denom)) known.logo = m.logo
		}
	}
	correct(byDenom)
	chainErc20s(byDenom, pairs.status === 'fulfilled' ? new Map(pairs.value) : undefined)
	const tokens = [...byDenom.values()].sort((a, b) => Number(b.verified) - Number(a.verified) || a.symbol.localeCompare(b.symbol))
	return { tokens, byDenom }
}

/**
 * The registry; the first call waits for it, later calls get it at once while it refreshes in the background (every
 * 10 min, or right away once a source's background refresh brought new data).
 */
export const getRegistry = () => swr('tokens:registry', sourcesChanged ? 0 : REGISTRY_TTL_MS, build)

/** Starts loading the registry (at server start) so the first request doesn't wait. */
export function warmRegistry() {
	getRegistry().catch((err) => console.warn('token registry warm-up failed:', err instanceof Error ? err.message : err))
}
