<script lang="ts">
	import { untrack } from 'svelte'
	import { goto } from '$app/navigation'
	import { page } from '$app/state'
	import AmountInput from '$lib/components/AmountInput.svelte'
	import Check from '$lib/components/Check.svelte'
	import FlipSeam from '$lib/components/FlipSeam.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import SlippageSetting from '$lib/components/SlippageSetting.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import Widget from '$lib/components/Widget.svelte'
	import { fmtRaw, short, toBase, toHuman } from '$lib/format'
	import { INJ_DENOM, txUrl, USDC_DENOM } from '$lib/injective/config'
	import { GAS_NOTE, spendable } from '$lib/injective/gas'
	import { canSendEvm, type TxResult } from '$lib/injective/tx'
	import { balanceOf, balances, knownBalance } from '$lib/stores/balances.svelte'
	import { copycat } from '$lib/tokens/copycat'
	import { resolveTokens, tokenOf, tokens, usdValue } from '$lib/tokens/tokens.svelte'
	import type { Token } from '$lib/tokens/types'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { erc20Balance } from '../evm'
	import { erc20Of, NATIVE, normalizeDenom } from '../forms'
	import { holds, quoteAll, quoteVenue, rank, toSign, type QuoteSet } from '../quotes'
	import type { Account, Approval, Quote, SwapRequest, VenueId } from '../types'
	import QuoteRing from './QuoteRing.svelte'
	import RouteDetails from './RouteDetails.svelte'
	import type LimitFormComponent from './LimitForm.svelte'

	// Swap any token on Injective for any other. Every venue that applies is quoted in parallel (Choice, Helix, a
	// launch's curve, or a wrap for INJ ⇄ wINJ); the best output is picked, the others can be chosen. Quotes refresh
	// 400 ms after typing stops, then every 15 s while the tab is visible and someone used the page in the last two
	// minutes; a quote older than 10 s is asked again right before signing, and stops there if the price no longer pays the
	// minimum that was shown.
	// The pair and amount live in the URL: /swap?from=<denom>&to=<denom>&amount=<human>, and the Limit tab adds &tab=limit
	// (a limit order on the pair's Helix spot market, LimitForm, loaded with import(): it brings sdk-ts). One Widget holds
	// either tab: its first line has Market | Limit, the quote's age (a ring; a click asks again) and the slippage.
	// Props: bind:fromDenom, bind:toDenom, bind:tab (the page lays out the chart, cards and orders around them), bind:signing
	// (a transaction is in the wallet), bind:ordersReload (bumped after a spot transaction: the page's orders reload).
	interface Props {
		fromDenom: string
		toDenom: string
		tab: 'market' | 'limit'
		signing: boolean
		ordersReload: number
	}
	let { fromDenom = $bindable('inj'), toDenom = $bindable(USDC_DENOM), tab = $bindable('market'), signing = $bindable(false), ordersReload = $bindable(0) }: Props = $props()

	const DEBOUNCE_MS = 400
	const REFRESH_MS = 15_000
	const STALE_MS = 10_000
	/** Without a pointer, key or focus event for this long, quotes stop refreshing (each refresh asks Choice's API). */
	const IDLE_MS = 2 * 60_000
	/** Above this price impact the page says so before the button, and the swap waits for a tick in "I accept". */
	const IMPACT_BLOCK = 0.1
	/** A spot order that spends less than this share (%) of the amount says so (it always keeps a little back). */
	const USES_MOST = 99n
	/** How long the form says what the last swap did. */
	const SWAPPED_MS = 6_000

	// --- Tokens: the registry, which lists every sprout.fun and runup.fun coin too (Token.launchpad) ---

	const tokenFor = (denom: string): Token => tokens.byDenom[denom] ?? tokenOf(denom)
	const known = (denom: string) => !!tokens.byDenom[denom]

	/** ERC-20 address (lowercase) → token, to name the hops venues report by address. */
	const byErc20 = $derived.by(() => {
		const map = new Map<string, Token>()
		for (const t of tokens.list) {
			const address = erc20Of(t)
			if (address) map.set(address.toLowerCase(), t)
		}
		return map
	})
	function symbolOf(form: string): string {
		if (form === 'inj' || form === NATIVE) return 'INJ'
		if (form.startsWith('0x')) return byErc20.get(form.toLowerCase())?.symbol ?? short(form)
		if (form.startsWith('inj1')) return tokens.byDenom[`cw20:${form}`]?.symbol ?? short(form)
		return tokenFor(normalizeDenom(form)).symbol
	}

	// --- Form state, from and to the URL ---

	let amount = $state('')
	let slippageBps = $state(50)
	let chosen = $state<VenueId>()
	let understood = $state(false)

	/** The query string this page last wrote, so its own URL updates aren't read back as navigation. */
	let written = ''
	function applyUrl(params: Pick<URLSearchParams, 'get'>) {
		const from = normalizeDenom(params.get('from') || fromDenom)
		let to = normalizeDenom(params.get('to') || toDenom)
		if (to === from) to = from === USDC_DENOM ? 'inj' : USDC_DENOM
		fromDenom = from
		toDenom = to
		const text = params.get('amount') ?? ''
		amount = /^\d*\.?\d*$/.test(text) ? text : ''
		tab = params.get('tab') === 'limit' ? 'limit' : 'market'
		chosen = undefined
	}
	// Links from other pages (?from= / ?to=) land here, on first load or while the page is open.
	$effect(() => {
		const search = page.url.search
		untrack(() => {
			if (search !== written) applyUrl(page.url.searchParams)
		})
	})
	$effect(() => {
		const q = new URLSearchParams({ from: fromDenom, to: toDenom })
		if (amount) q.set('amount', amount)
		if (tab === 'limit') q.set('tab', 'limit')
		const search = `?${q}`
		const timer = setTimeout(() => {
			if (search === page.url.search) return
			written = search
			void goto(`${page.url.pathname}${search}`, { replace: true, shallow: true, reset: false })
		}, DEBOUNCE_MS)
		return () => clearTimeout(timer)
	})
	// A pasted address picks `erc20:0x…` as typed; the bank module spells it checksummed.
	$effect(() => {
		const from = normalizeDenom(fromDenom)
		const to = normalizeDenom(toDenom)
		if (from !== fromDenom) fromDenom = from
		if (to !== toDenom) toDenom = to
	})
	// Denoms the registry doesn't list (pasted, or from a link) are looked up for their symbol and decimals.
	$effect(() => {
		const unknown = [fromDenom, toDenom].filter((d) => !known(d))
		if (unknown.length) void resolveTokens(unknown).catch(() => {})
	})

	const from = $derived(tokenFor(fromDenom))
	const to = $derived(tokenFor(toDenom))
	const amountIn = $derived(toBase(amount, from.decimals) ?? 0n)
	const account = $derived<Account | undefined>(
		wallet.injectiveAddress && wallet.evmAddress ? { injective: wallet.injectiveAddress, evm: wallet.evmAddress, canEvm: canSendEvm() } : undefined,
	)

	function flip() {
		;[fromDenom, toDenom] = [toDenom, fromDenom]
		chosen = undefined
	}

	// --- Balances: bank and CW20 from the shared store; a plain ERC-20 (most meme coins) read on Injective EVM ---

	// balances.evm lists plain ERC-20s from Blockscout, which can lag behind a token just received (a curve buy, say):
	// one the store reports as 0 is read on chain too. Kept per owner, so another account never shows this one's.
	let evmBalances = $state.raw<{ owner?: string; amounts: Record<string, bigint> }>({ amounts: {} })
	const balanceFor = (t: Token) => {
		const stored = knownBalance(t.denom)
		if (stored || !account || !t.denom.startsWith('erc20:') || evmBalances.owner !== account.evm) return stored
		return evmBalances.amounts[t.denom] ?? stored
	}
	$effect(() => {
		const owner = account?.evm
		void balances.updatedAt
		const plain = [from, to].filter((t) => t.denom.startsWith('erc20:') && balanceOf(t.denom) === 0n)
		if (!owner || !plain.length) return
		let live = true
		Promise.all(plain.map(async (t) => [t.denom, await erc20Balance(erc20Of(t)!, owner)] as const)).then(
			(entries) => {
				if (!live) return
				const amounts = evmBalances.owner === owner ? evmBalances.amounts : {}
				evmBalances = { owner, amounts: { ...amounts, ...Object.fromEntries(entries) } }
			},
			() => {},
		)
		return () => {
			live = false
		}
	})
	const payBalance = $derived(balanceFor(from))
	// Max (and the quick shares) leave GAS_RESERVE for gas when paying in INJ.
	const payMax = $derived(spendable(from.denom, payBalance))
	const receiveBalance = $derived(balanceFor(to))
	const insufficient = $derived(payBalance !== undefined && amountIn > payBalance)

	// --- USD values (registry prices; a meme token's own price otherwise) ---

	function usd(t: Token, raw: bigint): number | undefined {
		const value = usdValue(t.denom, raw)
		if (value !== undefined) return value
		return t.priceUsd === undefined ? undefined : Number(toHuman(raw, t.decimals)) * t.priceUsd
	}

	// --- Quotes ---

	type Quotes = QuoteSet & { key: string; pairKey: string; at: number }
	let set = $state.raw<Quotes>()
	let quoting = $state(false)
	let latest = 0

	const ready = $derived(amountIn > 0n && fromDenom !== toDenom && known(fromDenom) && known(toDenom))
	/** The token list (the app's API) couldn't be loaded: nothing can be quoted until it is. */
	const tokensDown = $derived(!tokens.loaded && !!tokens.error)
	// Everything a quote depends on; quotes for another key are never shown.
	const pairKey = $derived(ready && tab === 'market' ? [fromDenom, toDenom, from.decimals, amountIn, account?.injective, account?.canEvm].join('|') : '')
	const key = $derived(pairKey && `${pairKey}|${slippageBps}`)
	const current = $derived(set && set.key === key ? set : undefined)
	const quotes = $derived(current?.quotes ?? [])
	const usable = (q: Quote) => !q.needsEvm || !account || account.canEvm
	const pick = (list: Quote[]) => list.find((q) => q.venue === chosen && usable(q)) ?? list.find(usable) ?? list[0]
	const selected = $derived(pick(quotes))
	/**
	 * What the rows under the button show: the current answer or, while another slippage is being quoted, the last one for
	 * the same pair and amount (dimmed), so the rows and the slippage setting in them don't vanish. Only `selected` is signed.
	 */
	const shown = $derived(current ?? (set && pairKey && set.pairKey === pairKey ? set : undefined))
	const shownSelected = $derived(shown === current ? selected : shown && pick(shown.quotes))
	const loading = $derived(ready && !current)

	function request(): SwapRequest | undefined {
		return ready ? { from, to, amountIn, slippageBps, account } : undefined
	}

	async function refresh() {
		const id = ++latest
		const req = request()
		const k = key
		const pk = pairKey
		if (!req) {
			quoting = false
			return
		}
		quoting = true
		try {
			const result = await quoteAll(req)
			if (id === latest) set = { ...result, key: k, pairKey: pk, at: Date.now() }
		} finally {
			if (id === latest) quoting = false
		}
	}

	$effect(() => {
		if (!key) return
		const timer = setTimeout(() => void refresh(), DEBOUNCE_MS)
		return () => clearTimeout(timer)
	})
	// When someone last used the page (not reactive: read by the refresh timer only).
	let activeAt = Date.now()
	$effect(() => {
		const active = () => (activeAt = Date.now())
		const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'focus'] as const
		for (const e of events) window.addEventListener(e, active, { passive: true })
		document.addEventListener('visibilitychange', active)
		const timer = setInterval(() => {
			const now = Date.now()
			const idle = now - activeAt >= IDLE_MS
			if (!signing && !quoting && !idle && set && set.key === key && document.visibilityState === 'visible' && now - set.at >= REFRESH_MS) void refresh()
		}, 1000)
		return () => {
			clearInterval(timer)
			for (const e of events) window.removeEventListener(e, active)
			document.removeEventListener('visibilitychange', active)
		}
	})
	/** The ring's click: a new quote now, unless one is being asked or signed. */
	function refreshNow() {
		if (!quoting && !signing && key) void refresh()
	}
	// A new pair or amount needs its own acknowledgement of a high price impact.
	$effect(() => {
		void key
		understood = false
	})

	/** Puts a fresh quote in place of the same venue's old one. */
	function replaceQuote(fresh: Quote) {
		if (!set) return
		set = { ...set, quotes: rank([...set.quotes.filter((q) => q.venue !== fresh.venue), fresh]) }
	}

	const usdIn = $derived(selected ? usd(from, selected.amountIn) : undefined)
	const usdOut = $derived(selected ? usd(to, selected.amountOut) : undefined)
	const impact = $derived(usdIn && usdOut !== undefined && usdIn > 0 ? Math.max(0, 1 - usdOut / usdIn) : undefined)

	// --- Approval (ERC-20 allowance) for the chosen route, read again whenever its quote changes ---

	let approval = $state.raw<Approval | null>(null)
	let approvalChecked = $state(false)
	let approvalFor = ''
	let recheck = $state(0)
	$effect(() => {
		const q = selected
		void recheck
		const forKey = `${key}|${q?.venue}`
		// Only a different route or amount clears what is known: a refreshed quote keeps it while it's read again.
		if (forKey !== approvalFor) {
			approvalFor = forKey
			approval = null
			approvalChecked = false
		}
		if (!q?.approval || !q.signable) {
			approvalChecked = true
			return
		}
		let live = true
		q.approval().then(
			(a) => {
				if (!live) return
				approval = a
				approvalChecked = true
			},
			() => {
				if (live) approvalChecked = true
			},
		)
		return () => {
			live = false
		}
	})

	// --- Sending ---

	let action: 'approve' | 'swap' = 'swap'
	/** The venue of the swap last sent (onSuccess reloads the orders card after a spot market order). */
	let sentVenue: VenueId | undefined
	/** The approval being sent: which transaction of how many (for the button while it's busy). */
	let approving = $state<{ step: number; of: number }>()

	async function run(): Promise<TxResult> {
		signing = true
		try {
			if (approval) {
				action = 'approve'
				try {
					return await approval.run((step, of) => (approving = { step, of }))
				} finally {
					// Whatever happened (done, rejected at the second step, reverted), read the allowances again, so the
					// button offers only what is still missing.
					approving = undefined
					recheck++
				}
			}
			action = 'swap'
			let q = selected
			if (!q) throw new Error('No route to swap with.')
			// A quote older than 10 s (or asked before the wallet connected) is asked again. Nothing is signed for less than
			// the minimum shown: when the price no longer pays it, the fresh quote is shown instead, for another look.
			if (!q.signable || Date.now() - q.at > STALE_MS) {
				const fresh = await quoteVenue(q.venue, { ...q.request, account })
				if (!fresh) throw new Error(`${q.name} no longer has a route for this swap. Pick another one.`)
				let signs = toSign(q, fresh)
				// Choice goes back and forth between routes that need an approval and routes that don't, when they pay the
				// same: one that would need it now doesn't replace one that can be signed.
				if (signs === fresh && holds(q, fresh) && (await fresh.approval?.())) signs = q
				if (signs !== q) replaceQuote(fresh)
				if (!signs) {
					const unit = q.request.to
					throw new Error(
						fresh.worstPrice && q.worstPrice
							? `The book moved: the worst price is now ${fresh.worstPrice} (it was ${q.worstPrice}). Check the new quote, then swap again.`
							: `The price moved: the minimum received is now ${fmtRaw(fresh.minOut, unit.decimals, 6)} ${unit.symbol} (it was ${fmtRaw(q.minOut, unit.decimals, 6)}). Check the new quote, then swap again.`,
					)
				}
				if (!signs.signable) throw new Error('This route can’t be signed with this wallet. Pick another one.')
				q = signs
			}
			// The allowance may have changed since it was read.
			const needed = q.approval ? await q.approval() : null
			if (needed) {
				approval = needed
				throw new Error(`Approve ${needed.symbol} first.`)
			}
			sentVenue = q.venue
			return await q.execute()
		} finally {
			signing = false
		}
	}

	/** What the last swap did, said in the form for a few seconds (the toast says it too, in the corner). */
	let swapped = $state<{ text: string; hash: string }>()
	let swappedTimer: ReturnType<typeof setTimeout> | undefined
	$effect(() => () => clearTimeout(swappedTimer))

	function onSuccess(result: TxResult) {
		if (action === 'approve') {
			approval = null
			approvalChecked = false
			recheck++
			return
		}
		// A market order on a Helix spot market shows up in the orders card's history.
		if (sentVenue === 'spot') ordersReload++
		const q = selected
		if (q) {
			swapped = { text: `Swapped ${fmtRaw(q.amountIn, from.decimals, 6)} ${from.symbol} for ${fmtRaw(q.amountOut, to.decimals, 6)} ${to.symbol}`, hash: result.txHash }
			clearTimeout(swappedTimer)
			swappedTimer = setTimeout(() => (swapped = undefined), SWAPPED_MS)
		}
		amount = ''
		chosen = undefined
		evmBalances = { amounts: {} }
	}

	const buttonLabel = $derived(approval ? `Approve ${approval.symbol}` : selected?.venue === 'wrap' ? selected.name : 'Swap')
	const blocked = $derived.by((): string | undefined => {
		if (!amount || amountIn === 0n) return 'Enter an amount'
		if (fromDenom === toDenom) return 'Pick two different tokens'
		if (insufficient) return `Not enough ${from.symbol}`
		// A token the page doesn't know yet (the list is loading, or a pasted denom is being looked up) can't be quoted.
		if (!ready) return tokensDown ? 'Token list unavailable' : 'Loading tokens…'
		if (loading) return 'Finding the best route…'
		if (!selected) return 'No route found'
		if (!usable(selected)) return 'Needs an EVM wallet'
		if (impact !== undefined && impact > IMPACT_BLOCK && !understood && selected.slippage) return 'Confirm the price impact first'
		if (!approvalChecked) return 'Checking allowance…'
	})

	// --- The Limit tab and the orders card, loaded on first use ---

	const PRESETS = ['25%', '50%', '75%', 'Max']
	const TABS = [
		{ value: 'market', label: 'Market' },
		{ value: 'limit', label: 'Limit' },
	]
	let LimitForm = $state.raw<typeof LimitFormComponent>()
	let loadFailed = $state(false)
	$effect(() => {
		if (tab === 'limit' && !LimitForm)
			import('./LimitForm.svelte').then(
				(m) => (LimitForm = m.default),
				() => (loadFailed = true),
			)
	})
	// --- What you receive: the quote's amount; while the next one is asked, the last one for the same pair, faded ---

	let lastOut = $state<{ pair: string; text: string }>()
	const pairNow = $derived(`${fromDenom}|${toDenom}`)
	$effect(() => {
		if (selected) lastOut = { pair: pairNow, text: fmtRaw(selected.amountOut, to.decimals, 6) }
	})
	const outText = $derived(selected ? fmtRaw(selected.amountOut, to.decimals, 6) : loading && lastOut?.pair === pairNow ? lastOut.text : '')
	const outFaded = $derived(!selected && !!outText)

	// --- The details under the button: open or not, as last chosen ---

	const DETAILS_KEY = 'swap:details'
	let detailsOpen = $state(readFlag(DETAILS_KEY))
	function readFlag(name: string): boolean {
		try {
			return localStorage.getItem(name) === '1'
		} catch {
			return false
		}
	}
	$effect(() => {
		const value = detailsOpen ? '1' : '0'
		try {
			localStorage.setItem(DETAILS_KEY, value)
		} catch {
			// Storage can be off (a private window): the choice holds until the page closes.
		}
	})

	// --- The one line to read before signing, the most important first ---

	type Note = { tone: 'info' | 'warning' | 'destructive'; text: string; accept?: boolean }
	const copied = $derived([from, to].find((t) => known(t.denom) && copycat(t)))
	const unverified = $derived([from, to].find((t) => known(t.denom) && !t.verified && !t.launchpad))
	/** What the chosen route spends, when that's noticeably less than the amount: the last buy of a curve, a thin book. */
	const uses = $derived.by(() => {
		if (!selected) return
		const [used, asked] = [selected.amountIn, selected.request.amountIn]
		const text = fmtRaw(used, from.decimals)
		return (selected.venue === 'curve' ? text !== fmtRaw(asked, from.decimals) : used * 100n < asked * USES_MOST) ? `${text} ${from.symbol}` : undefined
	})
	const note = $derived.by((): Note | undefined => {
		if (loadFailed) return { tone: 'destructive', text: 'Part of this page couldn’t be loaded. Reload to try again.' }
		if (tab === 'limit') return
		if (tokensDown && !ready) return { tone: 'destructive', text: 'Couldn’t load the token list. It retries every minute.' }
		if (current && !quotes.length) {
			if (current.failed.length) return { tone: 'warning', text: `Couldn’t reach ${current.failed.join(' and ')}, and no other venue has a route. Retrying shortly.` }
			const r = current.refused[0]
			if (r) return { tone: 'warning', text: `${r.name}’s route was refused: ${r.reason}` }
			return { tone: 'info', text: 'No venue has a route for this pair and amount.' }
		}
		if (!selected) return
		if (impact !== undefined && impact > IMPACT_BLOCK && selected.slippage)
			return { tone: 'destructive', text: `Price impact is ${(impact * 100).toFixed(1)}%. Try a smaller amount.`, accept: true }
		if (copied) return { tone: 'warning', text: `This isn’t the listed ${copied.symbol} but another token with its name. Check it’s the one you want.` }
		if (uses) return { tone: 'info', text: selected.venue === 'curve' ? `This fills the curve: it uses ${uses}.` : `This route uses ${uses}; the rest stays in your wallet.` }
		if (unverified) return { tone: 'warning', text: `${unverified.symbol} isn’t a verified token. Check it’s the one you want.` }
		if (approval && blocked === undefined)
			return { tone: 'info', text: `${approval.count + 1} signatures: ${approval.count > 1 ? `${approval.count} approvals` : 'an approval'} of ${approval.symbol}, then the swap.` }
	})
</script>

<Widget>
	<!-- What kind of order, then (Market) how old the quote is and the slippage it carries. -->
	{#snippet header()}
		<!-- Locked while signing: the form under the wallet stays the one being signed. -->
		<SegmentedTabs size="text" label="Order type" options={TABS} value={tab} disabled={signing} onchange={(v) => (tab = v === 'limit' ? 'limit' : 'market')} />
	{/snippet}
	{#snippet actions()}
		{#if tab === 'market'}
			{#if ready}<QuoteRing at={current?.at} period={REFRESH_MS} busy={quoting} disabled={signing} onrefresh={refreshNow} />{/if}
			<SlippageSetting bind:bps={slippageBps} disabled={signing} class="-mr-1.5" />
		{/if}
	{/snippet}

	{#if tab === 'limit'}
		{#if LimitForm}
			<LimitForm bind:fromDenom bind:toDenom bind:amount bind:signing onplaced={() => ordersReload++} />
		{:else if loadFailed}
			<Notice tone="destructive">Part of this page couldn’t be loaded. Reload to try again.</Notice>
		{:else}
			<!-- The Limit tab's tiles, disabled, while its code loads: same height, nothing jumps. -->
			<AmountInput label="You sell" {amount} denom={fromDenom} decimals={from.decimals} balance={payBalance} max={payMax} presets={PRESETS} disabled />
			<FlipSeam onclick={() => {}} disabled />
			<AmountInput label="You receive" readonly amount="" denom={toDenom} decimals={to.decimals} balance={receiveBalance} loading disabled />
		{/if}
	{:else}
		<AmountInput
			label="You sell"
			bind:amount
			bind:denom={fromDenom}
			decimals={from.decimals}
			balance={payBalance}
			max={payMax}
			note={from.denom === INJ_DENOM ? GAS_NOTE : undefined}
			usd={amountIn > 0n ? usd(from, amountIn) : undefined}
			presets={PRESETS}
			disabled={signing}
			tokenProps={{ exclude: toDenom, label: 'Select the token to sell', onchange: () => (chosen = undefined) }}
		/>
		<FlipSeam onclick={flip} disabled={signing} />
		<!-- The last amount stays, faded, while the next quote is asked. -->
		<AmountInput
			label="You receive"
			readonly
			amount={outText}
			bind:denom={toDenom}
			decimals={to.decimals}
			balance={receiveBalance}
			usd={selected ? usdOut : undefined}
			loading={loading && !outText}
			disabled={signing}
			stale={outFaded}
			tokenProps={{ exclude: fromDenom, label: 'Select the token to receive', onchange: () => (chosen = undefined) }}
		/>

		{#if swapped}
			<Notice tone="info">
				{swapped.text}.
				<a href={txUrl(swapped.hash)} class="text-foreground font-medium underline-offset-2 hover:underline">View</a>
			</Notice>
		{:else if note}
			<Notice tone={note.tone}>
				{note.text}
				{#if note.accept}
					<Check bind:checked={understood} disabled={signing} class="text-foreground mt-1.5">I accept the price impact</Check>
				{/if}
			</Notice>
		{/if}

		<TxButton
			label={buttonLabel}
			{run}
			disabled={blocked !== undefined}
			disabledReason={blocked}
			busyLabel={approving && approving.of > 1 ? `Approving ${approving.step} of ${approving.of}…` : approval ? 'Approving…' : selected?.venue === 'wrap' ? 'Confirming…' : 'Swapping…'}
			successTitle={approval ? `${approval.symbol} approved` : selected?.venue === 'wrap' ? `${selected.name} confirmed` : 'Swap confirmed'}
			{onSuccess}
		/>

		{#if shown && shownSelected}
			<RouteDetails
				quotes={shown.quotes}
				selected={shownSelected}
				stale={shown !== current}
				{from}
				{to}
				canEvm={!account || account.canEvm}
				impact={shown === current ? impact : undefined}
				refused={shown.refused}
				failed={shown.failed}
				bind:open={detailsOpen}
				{symbolOf}
				{tokenFor}
				onselect={(venue) => (chosen = venue)}
			/>
		{/if}
	{/if}
</Widget>
