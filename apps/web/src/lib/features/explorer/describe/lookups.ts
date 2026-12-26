// What describers and the parts they produce need to know beyond a message: tokens, exchange markets (live or long
// gone), validator monikers, contract labels and the names of well-known addresses. Every lookup is cached for the
// page's life and shared, so a transaction with fifty orders on one market asks once. Reads go to the indexer, the LCD
// and Blockscout straight from the browser, not through the app's API.
import { decodeFunctionResult, erc20Abi, sha256, type Hex } from 'viem'
import { bech32Encode } from '$lib/bridge/bech32'
import { deadline } from '$lib/deadline'
import { ENDPOINTS } from '$lib/injective/config'
import { evmCall, lcd } from '$lib/injective/rpc'
import { resolveTokens, tokenOf } from '$lib/tokens/tokens.svelte'
import type { Token } from '$lib/tokens/types'
import { blockscoutAddress, contractName, EVM_NAMES } from '../evm'
import { parseAddress } from '../links'
import { KNOWN_CONTRACTS } from './contracts'

const INDEXER = ENDPOINTS.indexer.replace(/\/$/, '')

/**
 * One promise per key: the first caller starts the request (with what it knows of it, `hint`), the rest share it. A
 * failure is forgotten (retried).
 */
export function memo<T, H = undefined>(load: (key: string, hint?: H) => Promise<T>): (key: string, hint?: H) => Promise<T> {
	const cache = new Map<string, Promise<T>>()
	return (key, hint) => {
		let p = cache.get(key)
		if (!p) {
			p = load(key, hint)
			cache.set(key, p)
			p.catch(() => cache.delete(key))
		}
		return p
	}
}

/** At most `n` loads at once; the rest wait their turn (an airdrop's transfers name a thousand addresses). */
function limited<T>(n: number, load: (key: string) => Promise<T>): (key: string) => Promise<T> {
	let active = 0
	const waiting: (() => void)[] = []
	return async (key) => {
		if (active < n) active++
		else await new Promise<void>((resolve) => waiting.push(resolve)) // a finishing load hands its slot over
		try {
			return await load(key)
		} finally {
			const next = waiting.shift()
			if (next) next()
			else active--
		}
	}
}

async function getJson<T>(url: string): Promise<T | undefined> {
	const res = await fetch(url, { signal: deadline(20_000) })
	if (!res.ok) return undefined
	return (await res.json()) as T
}

// --- Tokens ----------------------------------------------------------------------------------------------------------

/** A token by denom, looked up when the registry doesn't know it yet (factory, CW20, IBC…); a placeholder at worst. */
export const tokenInfo = memo(async (denom: string): Promise<Token> => (await resolveTokens([denom]))[0] ?? tokenOf(denom))

// --- Exchange markets ------------------------------------------------------------------------------------------------

export type MarketKind = 'spot' | 'perp' | 'futures' | 'binary'

export type MarketInfo = {
	id: string
	kind: MarketKind
	/** 'INJ/USDT', 'BTC/USDC PERP', a binary option's own ticker. */
	ticker: string
	/** 'active', 'paused', 'demolished', 'expired'. */
	status: string
	/** Spot only. */
	baseDenom?: string
	quoteDenom: string
	/** Spot: the base token's decimals. Derivatives and binary options: 0 (their quantities are whole units). */
	baseDecimals: number
	quoteDecimals: number
	/** Binary options: prices on chain are scaled by 10^oracleScaleFactor. 0 otherwise. */
	oracleScaleFactor: number
}

/** 'AAPL/USDC PERP' → 'AAPL'; '' for a ticker without a base (binary options). */
export const baseSymbol = (ticker: string) => (ticker.includes('/') ? ticker.split('/')[0].trim() : '')

type IndexerTokenMeta = { decimals?: number } | null | undefined
type IndexerMarket = {
	marketId: string
	marketStatus: string
	ticker: string
	baseDenom?: string
	quoteDenom: string
	baseTokenMeta?: IndexerTokenMeta
	quoteTokenMeta?: IndexerTokenMeta
	isPerpetual?: boolean
	oracleScaleFactor?: number
}

const decimalsOf = async (meta: IndexerTokenMeta, denom: string) => meta?.decimals ?? (await tokenInfo(denom)).decimals

const marketAt = async (path: string, id: string): Promise<IndexerMarket | undefined> => {
	const market = (await getJson<{ market?: IndexerMarket }>(`${INDEXER}/api/exchange/${path}/${id}`))?.market
	return market?.ticker ? market : undefined
}

async function spotMarket(id: string): Promise<MarketInfo | undefined> {
	const m = await marketAt('spot/v1/markets', id)
	if (!m?.baseDenom) return
	return {
		id,
		kind: 'spot',
		ticker: m.ticker,
		status: m.marketStatus,
		baseDenom: m.baseDenom,
		quoteDenom: m.quoteDenom,
		baseDecimals: await decimalsOf(m.baseTokenMeta, m.baseDenom),
		quoteDecimals: await decimalsOf(m.quoteTokenMeta, m.quoteDenom),
		oracleScaleFactor: 0,
	}
}

async function derivativeMarket(id: string, binary = false): Promise<MarketInfo | undefined> {
	const m = await marketAt(binary ? 'derivative/v1/binaryOptionsMarkets' : 'derivative/v1/markets', id)
	if (!m) return
	return {
		id,
		kind: binary ? 'binary' : m.isPerpetual ? 'perp' : 'futures',
		ticker: m.ticker,
		status: m.marketStatus,
		quoteDenom: m.quoteDenom,
		baseDecimals: 0,
		quoteDecimals: await decimalsOf(m.quoteTokenMeta, m.quoteDenom),
		oracleScaleFactor: binary ? (m.oracleScaleFactor ?? 0) : 0,
	}
}

/**
 * An exchange market by id, whatever its status; undefined when the indexer doesn't know it. The indexer has no request
 * for a market of any kind, and takes half a second to say no: say when it's a spot market. Else it's asked for as a
 * derivative first, which most of what's traded is.
 */
export const marketInfo = memo(async (id: string, hint?: 'spot'): Promise<MarketInfo | undefined> => {
	const known = hint === 'spot' ? ((await spotMarket(id)) ?? (await derivativeMarket(id))) : ((await derivativeMarket(id)) ?? (await spotMarket(id)))
	return known ?? derivativeMarket(id, true)
})

// --- Validators --------------------------------------------------------------------------------------------------------

type LcdValidator = { operator_address: string; description?: { moniker?: string } }

let validators: Promise<Map<string, string>> | undefined
function allValidators(): Promise<Map<string, string>> {
	validators ??= lcd<{ validators?: LcdValidator[] }>('/cosmos/staking/v1beta1/validators?pagination.limit=1000').then(
		(b) => new Map((b.validators ?? []).map((v) => [v.operator_address, v.description?.moniker?.trim() || v.operator_address])),
	)
	validators.catch(() => (validators = undefined))
	return validators
}

/** A validator's moniker by its injvaloper… address (bonded or not). */
const validatorName = async (operator: string): Promise<string | undefined> => (await allValidators()).get(operator)

// --- Contracts ----------------------------------------------------------------------------------------------------------

export type ContractInfo = { codeId: string; label: string; admin: string; creator: string }

type IndexerContract = { code_id?: number; label?: string; admin?: string; creator?: string }

/**
 * A CosmWasm contract's info by its inj1… address; undefined when the address isn't a contract. Read from the indexer
 * (it answers 404 for plain accounts), so naming every address on a page doesn't spend the shared LCD rate limit.
 */
const contractInfo = memo(
	limited(6, async (address: string): Promise<ContractInfo | undefined> => {
		const c = await getJson<IndexerContract>(`${INDEXER}/api/explorer/v1/wasm/contracts/${address}`)
		if (!c?.code_id) return undefined
		return { codeId: String(c.code_id), label: c.label ?? '', admin: c.admin ?? '', creator: c.creator ?? '' }
	}),
)

// --- Address names -------------------------------------------------------------------------------------------------------

// Module accounts: sha256(module name), first 20 bytes. Their names read better than their addresses in transfers.
const MODULES: Record<string, string> = {
	fee_collector: 'Fee collector',
	distribution: 'Distribution module',
	bonded_tokens_pool: 'Staking pool (bonded)',
	not_bonded_tokens_pool: 'Staking pool (unstaking)',
	gov: 'Governance module',
	mint: 'Mint module',
	exchange: 'Exchange module',
	auction: 'Burn auction',
	insurance: 'Insurance module',
	peggy: 'Peggy bridge',
	transfer: 'IBC transfer',
	tokenfactory: 'Token factory',
	wasm: 'Wasm module',
	evm: 'EVM module',
	erc20: 'ERC-20 module',
	permissions: 'Permissions module',
	txfees: 'Tx fees module',
	oracle: 'Oracle module',
	ocr: 'OCR module',
}
const moduleNames = new Map(
	Object.entries(MODULES).map(([module, name]) => [bech32Encode('inj', sha256(new TextEncoder().encode(module), 'bytes').slice(0, 20)), name]),
)

// IBC transfer escrow accounts, where tokens sent out over a channel wait: sha256('ics20-1' 0x00 'transfer/<channel>'),
// first 20 bytes. Worked out once, on first use, for every channel mainnet has (about 500 so far).
const ESCROW_CHANNELS = 600
let escrows: Map<string, string> | undefined
function escrowName(address: string): string | undefined {
	escrows ??= new Map(
		Array.from({ length: ESCROW_CHANNELS }, (_, n) => {
			const preimage = new TextEncoder().encode(`ics20-1\0transfer/channel-${n}`)
			return [bech32Encode('inj', sha256(preimage, 'bytes').slice(0, 20)), `IBC escrow (channel-${n})`]
		}),
	)
	return escrows.get(address)
}

/** The name an address is known by, without a network request; undefined when it needs one (or has none). */
export function knownName(address: string): string | undefined {
	const parsed = parseAddress(address)
	if (!parsed) return
	return moduleNames.get(parsed.injective) ?? KNOWN_CONTRACTS[parsed.injective] ?? EVM_NAMES[parsed.evm.toLowerCase()] ?? escrowName(parsed.injective)
}

/** What a token or an NFT collection calls itself: its name(). Undefined for an account, or a contract without one. */
async function ownName(address: string): Promise<string | undefined> {
	try {
		const name = decodeFunctionResult({ abi: erc20Abi, functionName: 'name', data: await evmCall(address as Hex, '0x06fdde03') })
		return name.replace(/\p{C}/gu, '').trim().slice(0, 60) || undefined
	} catch {
		return undefined
	}
}

/**
 * An EVM contract's name as Blockscout knows it (a token's own name first), or, when Blockscout can't say or doesn't know
 * it yet, as the contract itself says. Undefined for a plain account.
 */
const evmName = memo(
	limited(6, async (address: string): Promise<string | undefined> => {
		const info = await blockscoutAddress(address).catch(() => null)
		if (!info) return ownName(address)
		if (!info.is_contract) return undefined
		return info.token?.name || contractName(info)
	}),
)

/**
 * The name an address is known by: a module account, a validator's moniker (injvaloper…), a contract the app knows, a
 * CosmWasm contract's label (inj1…) or an EVM contract's Blockscout name (0x…). Undefined for a plain account.
 */
export const addressName = memo(async (address: string): Promise<string | undefined> => {
	const parsed = parseAddress(address)
	if (!parsed) return
	if (parsed.validator) return validatorName(parsed.validator)
	const known = knownName(address)
	if (known) return known
	// Messages and events name CosmWasm contracts as inj1…, EVM calls name their contracts as 0x….
	if (address.trim().startsWith('0x')) return evmName(parsed.evm)
	return (await contractInfo(parsed.injective).catch(() => undefined))?.label || undefined
})

// --- Subaccounts -----------------------------------------------------------------------------------------------------------

/** An exchange subaccount id's owner (inj1…) and index (the last 12 bytes as a number; 0 is the default subaccount). */
export function subaccountOwner(id: string): { owner: string; index: bigint } | undefined {
	const m = /^0x([0-9a-fA-F]{40})([0-9a-fA-F]{24})$/.exec(id.trim())
	if (!m) return
	const bytes = new Uint8Array(m[1].match(/../g)!.map((h) => parseInt(h, 16)))
	return { owner: bech32Encode('inj', bytes), index: BigInt(`0x${m[2]}`) }
}
