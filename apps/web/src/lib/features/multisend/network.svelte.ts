// Where the multisend goes, and the tokens and balances there. On mainnet those are the app's own stores; on testnet
// ("Try on testnet") they're INJ and whatever the wallet holds, read straight from the testnet node. Everything in the
// multisend reads tokens and balances from here.
import { MAINNET, INJ_DECIMALS, INJ_DENOM, TESTNET, type Net } from '$lib/injective/config'
import { lcd } from '$lib/injective/rpc'
import { balances } from '$lib/stores/balances.svelte'
import * as registry from '$lib/tokens/tokens.svelte'
import type { Balance, Token } from '$lib/tokens/types'
import { connected, wallet } from '$lib/wallet/wallet.svelte'

export const FAUCET = 'https://testnet.faucet.injective.network'

const INJ: Token = { denom: INJ_DENOM, symbol: 'INJ', name: 'Injective', decimals: INJ_DECIMALS, kind: 'native', verified: true, sources: [] }

type Metadata = { symbol?: string; name?: string; display?: string; decimals?: number; denom_units?: { denom: string; exponent: number }[] }

class Network {
	net = $state.raw<Net>(MAINNET)
	/** The testnet's INJ, then the tokens the wallet holds there. */
	#tokens = $state.raw<Token[]>([INJ])
	#balances = $state.raw<Balance[]>([])
	/** Whose testnet balances those are ('' while none are in). */
	#of = $state('')
	/** Why the testnet balances couldn't be read, '' when they could. */
	error = $state('')

	testnet = $derived(this.net.id === 'testnet')
	/** Tokens can be read: their decimals are known. */
	loaded = $derived(this.testnet || registry.tokens.loaded)
	/** The connected wallet's balances are in. */
	known = $derived(connected() && (this.testnet ? this.#of === wallet.injectiveAddress : balances.updatedAt > 0 && !balances.partial))
	list = $derived(this.testnet ? this.#tokens : registry.tokens.list)
	/** What the wallet holds. */
	held = $derived(this.testnet ? (this.known ? this.#balances : []) : [...balances.bank, ...balances.cw20, ...balances.evm])
	#heldBy = $derived(new Map(this.held.map((b) => [b.denom, BigInt(b.amount)])))

	tokenOf = (denom: string): Token => (this.testnet && this.#tokens.find((t) => t.denom === denom)) || registry.tokenOf(denom)
	balanceOf = (denom: string): bigint => this.#heldBy.get(denom) ?? 0n
	/** Testnet tokens are worth nothing. */
	usdValue = (denom: string, raw: bigint): number | undefined => (this.testnet ? undefined : registry.usdValue(denom, raw))

	/** Reads the wallet's testnet balances again (mainnet's refresh on their own). */
	async refresh(): Promise<void> {
		const address = wallet.injectiveAddress
		if (!this.testnet || !address) return
		try {
			const res = await lcd<{ balances: { denom: string; amount: string }[] }>(`/cosmos/bank/v1beta1/balances/${address}?pagination.limit=200`, undefined, TESTNET.lcd)
			const missing = res.balances.filter((b) => !this.#tokens.some((t) => t.denom === b.denom))
			const found = await Promise.all(missing.map((b) => testnetToken(b.denom)))
			if (wallet.injectiveAddress !== address) return
			this.#tokens = [...this.#tokens, ...found]
			this.#balances = res.balances
			this.#of = address
			this.error = ''
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err)
		}
	}
}

/** A testnet bank token from its metadata. Without any, it has no decimals: amounts are then in its base units. */
async function testnetToken(denom: string): Promise<Token> {
	const { metadata } = await lcd<{ metadata?: Metadata }>(`/cosmos/bank/v1beta1/denoms_metadata_by_query_string?denom=${encodeURIComponent(denom)}`, undefined, TESTNET.lcd).catch(() => ({ metadata: undefined }))
	const symbol = metadata?.symbol || metadata?.display || denom.split('/').pop() || denom
	const decimals = metadata?.decimals || Math.max(0, ...(metadata?.denom_units ?? []).map((u) => u.exponent))
	return { denom, symbol: symbol.slice(0, 16), name: metadata?.name || denom, decimals, kind: 'other', verified: false, sources: ['testnet'] }
}

export const network = new Network()
