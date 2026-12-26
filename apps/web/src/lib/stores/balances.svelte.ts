// The connected account's balances, shared by every page (swap forms, max buttons, portfolio): bank, CW20 and plain
// ERC-20s on Injective EVM, as GET /api/tokens/balances answers them. Refreshed on connect, every 20 s while the tab is
// visible, and after each tx via refreshBalances(). Cleared on disconnect.
import { untrack } from 'svelte'
import { apiGet } from '$lib/api'
import { resolveTokens, tokens } from '$lib/tokens/tokens.svelte'
import type { Balance } from '$lib/tokens/types'
import { wallet } from '$lib/wallet/wallet.svelte'

const POLL_MS = 20_000

export const balances = $state({
	/** Bank balances (incl. tokenfactory, ibc, peggy, erc20: denoms), base units. */
	bank: [] as Balance[],
	/** CW20 balances as { denom: 'cw20:<addr>', amount }. */
	cw20: [] as Balance[],
	/** Plain ERC-20s on Injective EVM as { denom: 'erc20:<0x… EIP-55>', amount } (MultiVM ERC-20s are in bank). */
	evm: [] as Balance[],
	/** Parts the API couldn't read this time (served empty), or that aren't in yet: their balances are unknown, not zero. */
	missing: [] as ('cw20' | 'evm')[],
	/** Only the bank's are in: the CW20s and ERC-20s, read one by one, come a second or two later. */
	partial: false,
	loading: false,
	updatedAt: 0,
	/** The last refresh's error, '' when it worked. */
	error: '',
})

/** Raw balance (base units, bigint) of a token by Token.denom; 0n when none. */
export function balanceOf(denom: string): bigint {
	const all = [...balances.bank, ...balances.cw20, ...balances.evm]
	return BigInt(all.find((b) => b.denom === denom)?.amount ?? '0')
}

/**
 * The same, or undefined while it isn't known: no account, not loaded yet, or that part couldn't be read. What a form
 * shows and checks, so a balance that couldn't be read is never a 0.
 */
export function knownBalance(denom: string): bigint | undefined {
	if (!balances.updatedAt) return
	const amount = balanceOf(denom)
	const part = denom.startsWith('cw20:') ? 'cw20' : denom.startsWith('erc20:') ? 'evm' : undefined
	return amount === 0n && part && balances.missing.includes(part) ? undefined : amount
}

type BalancesResponse = { bank: Balance[]; cw20: Balance[]; evm?: Balance[]; missing?: ('cw20' | 'evm')[] }

/** Numbers each request; an answer that isn't the latest (or is for another address) is dropped. */
let latest = 0

function clear() {
	latest++
	Object.assign(balances, { bank: [], cw20: [], evm: [], missing: [], partial: false, loading: false, updatedAt: 0, error: '' })
}

/** An account's first balances: the bank's (INJ, USDC…) as soon as they're known, while load() waits for all of them. */
async function bankFirst(address: string, id: number): Promise<void> {
	const res = await apiGet<BalancesResponse>(`/tokens/balances/${address}?part=bank`).catch(() => undefined)
	if (!res || id !== latest || !balances.loading) return
	Object.assign(balances, { bank: res.bank, missing: ['cw20', 'evm'], partial: true, updatedAt: Date.now() })
}

async function load(address: string, fresh: boolean): Promise<void> {
	const id = ++latest
	balances.loading = true
	if (!balances.updatedAt) void bankFirst(address, id)
	try {
		const res = await apiGet<BalancesResponse>(`/tokens/balances/${address}${fresh ? '?fresh=1' : ''}`)
		if (id !== latest || wallet.injectiveAddress !== address) return
		// A part the API couldn't read keeps this account's last answer for it (more likely right than none).
		const missing = res.missing ?? []
		balances.bank = res.bank
		if (!missing.includes('cw20')) balances.cw20 = res.cw20
		// An API server older than `evm` (still running somewhere) doesn't send it.
		if (!missing.includes('evm')) balances.evm = res.evm ?? []
		balances.missing = missing
		balances.updatedAt = Date.now()
		balances.error = ''
		const unknown = [...res.bank, ...res.cw20, ...balances.evm].map((b) => b.denom).filter((d) => !tokens.byDenom[d])
		if (unknown.length) void resolveTokens(unknown)
	} catch (err) {
		if (id === latest) balances.error = err instanceof Error ? err.message : 'Could not load balances.'
	} finally {
		if (id === latest) balances.loading = balances.partial = false
	}
}

/** The node that answers first after a tx can be a block or two behind. (The API re-reads CW20s every 5 s at most.) */
const AGAIN_MS = [2_000, 6_000]
let again: ReturnType<typeof setTimeout>[] = []

/** Re-reads the connected account's balances now (the API skips its 15 s cache), then again 2 s and 6 s later. Call after a tx. */
export async function refreshBalances(): Promise<void> {
	const address = wallet.injectiveAddress
	again.forEach(clearTimeout)
	if (!address) return clear()
	again = AGAIN_MS.map((ms) => setTimeout(() => void (address === wallet.injectiveAddress && load(address, true)), ms))
	await load(address, true)
}

// Load on connect and on account change; clear on disconnect. (Browser only, like the whole app: ssr = false.)
const stop = $effect.root(() => {
	$effect(() => {
		const address = wallet.injectiveAddress
		untrack(() => {
			clear()
			if (address) void load(address, false)
		})
	})
})
const tick = () => {
	const address = wallet.injectiveAddress
	if (address && document.visibilityState === 'visible' && !balances.loading && Date.now() - balances.updatedAt >= POLL_MS - 1_000)
		void load(address, false)
}
const timer = setInterval(tick, POLL_MS)
document.addEventListener('visibilitychange', tick)
import.meta.hot?.dispose(() => {
	stop()
	clearInterval(timer)
	again.forEach(clearTimeout)
	document.removeEventListener('visibilitychange', tick)
})
