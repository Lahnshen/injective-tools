<script lang="ts" module>
	import type { Snippet } from 'svelte'
	import { INJ_DENOM, USDC_DENOM } from '$lib/injective/config'
	import type { Balance, Token } from '$lib/tokens/types'

	/** What a custom trigger spreads on its button: opening the list, its accessible name, the disabled state. */
	export interface TokenSelectTriggerProps {
		type: 'button'
		'aria-haspopup': 'dialog'
		'aria-label': string
		disabled: boolean
		onclick: () => void
	}

	export interface TokenSelectProps {
		/** The chosen token's denom. */
		value?: string
		/** Tokens to offer instead of the whole registry (tokens.list). */
		tokens?: Token[]
		/** What the wallet holds, instead of its mainnet balances: for another network's tokens, shown without USD values. */
		held?: Balance[]
		/** Keeps only the tokens it returns true for. */
		filter?: (t: Token) => boolean
		/** A denom to leave out, like the other side of a swap. */
		exclude?: string
		/** The dialog's title and the button's accessible name; default "Select a token". */
		label?: string
		disabled?: boolean
		/** In a form's grid: the box of a text field, as wide as its column, instead of the small button. */
		field?: boolean
		onchange?: (denom: string) => void
		/** The list is open. Bind it to open the list from elsewhere (with a `trigger` that renders nothing). */
		open?: boolean
		/** Replaces the button: render one with `props` spread on it; `selected` is the chosen token. */
		trigger?: Snippet<[{ props: TokenSelectTriggerProps; selected: Token | undefined }]>
	}

	// The registry can hold thousands of tokens: past this many rows, typing narrows the list instead.
	const MAX_ROWS = 200
	// Typing straight away suits a mouse and keyboard; on a phone the keyboard would cover the list.
	const typing = typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches

	/** The tokens people swap most here, offered as buttons above the list: INJ, USDC, USDT, hINJ, wETH, wBTC. */
	const POPULAR = [
		INJ_DENOM,
		USDC_DENOM,
		'peggy0xdAC17F958D2ee523a2206206994597C13D831ec7',
		'factory/inj14ejqjyq8um4p3xfqj74yld5waqljf88f9eneuk/inj18luqttqyckgpddndh8hvaq25d5nfwjc78m56lc',
		'peggy0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
		'peggy0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599',
	]

	/** The denom a pasted denom or contract address stands for, when the text is one. */
	function denomFrom(text: string): string | undefined {
		const s = text.trim()
		if (/^0x[0-9a-fA-F]{40}$/.test(s)) return `erc20:${s}`
		if (/^inj1[02-9ac-hj-np-z]{38}([02-9ac-hj-np-z]{20})?$/.test(s)) return `cw20:${s}`
		if (s === 'inj' || /^(peggy0x[0-9a-fA-F]{40}|ibc\/[0-9A-Fa-f]{64}|factory\/inj1[0-9a-z]+\/\S+|erc20:0x[0-9a-fA-F]{40}|cw20:inj1[0-9a-z]+)$/.test(s)) return s
	}
</script>

<script lang="ts">
	import CheckIcon from '$lib/icons/check-line.svelte'
	import ChevronDownIcon from '$lib/icons/arrow-down-s-line.svelte'
	import SearchIcon from '$lib/icons/search-line.svelte'
	import { Command, CommandEmpty, CommandGroup, CommandGroupLabel, CommandInput, CommandItem, CommandList } from '@ui-sdk/svelte/command'
	import { fmtPrice, fmtRaw, fmtUsd, short } from '$lib/format'
	import { copycat } from '$lib/tokens/copycat'
	import { dayChange, dayPrice, wantDay } from '$lib/tokens/day.svelte'
	import Change from './Change.svelte'
	import { balanceOf, balances } from '$lib/stores/balances.svelte'
	import { loadTokens, tokenOf, tokens as registry, usdValue } from '$lib/tokens/tokens.svelte'
	import { cn } from '$lib/utils'
	import LoadError from './LoadError.svelte'
	import Modal from './Modal.svelte'
	import TokenIcon from './TokenIcon.svelte'

	// A token picker: a button (icon, symbol, chevron) that opens a searchable list in a dialog.
	// Above the list, while nothing is typed, the tokens people swap most. The list shows the tokens you hold first (by USD
	// value, with the balance), then verified ones ("Popular"), launchpad coins, then the rest (marked unverified); a row
	// that isn't held shows its price and 24 h change, asked only once it's on screen. It opens at once, without waiting.
	// Search matches symbol, name, denom and CW20/ERC20 addresses; pasting a full denom or address picks it, listed or not.
	// Arrow keys and Enter pick from the keyboard; Escape clears the search, then closes.
	// Props: bind:value (denom), tokens?, held?, filter?, exclude?, label?, disabled?, field? (the box of a text field
	// instead of the small button), onchange?(denom), bind:open?, trigger? (snippet: your own button instead).
	let {
		value = $bindable(),
		tokens: offered,
		held: elsewhere,
		filter,
		exclude,
		label = 'Select a token',
		disabled = false,
		field = false,
		onchange,
		open = $bindable(false),
		trigger,
	}: TokenSelectProps = $props()

	let query = $state('')
	let retrying = $state(false)

	const selected = $derived(value ? (offered?.find((t) => t.denom === value) ?? tokenOf(value)) : undefined)
	const usable = (t: Token) => t.denom !== exclude && (!filter || filter(t))
	const pool = $derived((offered ?? registry.list).filter(usable))

	/** A listed token for a denom or address, matching CW20 and ERC20 addresses and Peggy denoms too. */
	function lookup(denom: string): Token {
		const lower = denom.toLowerCase()
		const address = lower.replace(/^(cw20|erc20):/, '')
		const all = offered ?? registry.list
		return (
			all.find((t) => t.denom.toLowerCase() === lower) ??
			all.find((t) => t.cw20?.toLowerCase() === address || t.erc20?.toLowerCase() === address || t.denom.toLowerCase() === `peggy${address}`) ??
			tokenOf(denom)
		)
	}

	// The search ranks within each group: symbol exact, symbol start, symbol or name, then denom or address.
	function rank(t: Token, q: string): number {
		const symbol = t.symbol.toLowerCase()
		if (!q) return 0
		if (symbol === q) return 1
		if (symbol.startsWith(q)) return 2
		if (symbol.includes(q) || t.name.toLowerCase().includes(q)) return 3
		// Short text would match every factory/inj1… denom.
		if (q.length >= 6 && [t.denom, t.cw20, t.erc20].some((s) => s?.toLowerCase().includes(q))) return 4
		return -1
	}

	const heldDenoms = $derived(new Set((elsewhere ?? [...balances.bank, ...balances.cw20, ...balances.evm]).filter((b) => b.amount !== '0').map((b) => b.denom)))
	const rawOf = (denom: string) => (elsewhere ? BigInt(elsewhere.find((b) => b.denom === denom)?.amount ?? 0) : balanceOf(denom))
	const usdOf = (denom: string, raw: bigint) => (elsewhere ? undefined : usdValue(denom, raw))

	const results = $derived.by(() => {
		if (!open) return { held: [], verified: [], memes: [], rest: [], more: 0, pasted: undefined }
		const q = query.trim().toLowerCase()
		const scored = pool.map((t) => ({ t, r: rank(t, q) })).filter((x) => x.r >= 0)
		const bySymbol = (a: { t: Token; r: number }, b: { t: Token; r: number }) => a.r - b.r || a.t.symbol.localeCompare(b.t.symbol)

		const held = scored
			.filter((x) => heldDenoms.has(x.t.denom))
			.map((x) => ({ ...x, usd: usdOf(x.t.denom, rawOf(x.t.denom)) }))
			.sort((a, b) => a.r - b.r || (b.usd ?? -1) - (a.usd ?? -1) || a.t.symbol.localeCompare(b.t.symbol))
		const others = scored.filter((x) => !heldDenoms.has(x.t.denom))
		const verified = others.filter((x) => x.t.verified).sort(bySymbol)
		// Coins launched on sprout.fun / runup.fun: unverified by nature, but what people come to swap for.
		const memes = others.filter((x) => !x.t.verified && x.t.launchpad).sort(bySymbol)
		const rest = others.filter((x) => !x.t.verified && !x.t.launchpad).sort(bySymbol)

		// A full denom or address that isn't in the list is still offered, built by tokenOf.
		const denom = denomFrom(query)
		const found = denom ? lookup(denom) : undefined
		const pasted = found && usable(found) && !scored.some((x) => x.t.denom === found.denom) ? found : undefined

		let room = MAX_ROWS - (pasted ? 1 : 0)
		const take = <T,>(list: T[]) => {
			const shown = list.slice(0, Math.max(0, room))
			room -= shown.length
			return shown
		}
		const shown = { held: take(held).map((x) => x.t), verified: take(verified).map((x) => x.t), memes: take(memes).map((x) => x.t), rest: take(rest).map((x) => x.t) }
		const total = held.length + verified.length + memes.length + rest.length
		return { ...shown, more: total - shown.held.length - shown.verified.length - shown.memes.length - shown.rest.length, pasted }
	})

	/** The popular tokens this picker offers, in their order. */
	const popular = $derived(POPULAR.map((denom) => pool.find((t) => t.denom === denom)).filter((t): t is Token => !!t))

	// Rows report when they come on screen; only then is their 24 h change asked (registry tokens only: another network's
	// tokens have no history here).
	let observer: IntersectionObserver | undefined
	function seen(node: HTMLElement, denom: string) {
		if (elsewhere || !registry.byDenom[denom] || typeof IntersectionObserver !== 'function') return
		observer ??= new IntersectionObserver((entries) => {
			for (const e of entries) if (e.isIntersecting && e.target instanceof HTMLElement && e.target.dataset.denom) wantDay(e.target.dataset.denom)
		})
		node.dataset.denom = denom
		observer.observe(node)
		return { destroy: () => observer?.unobserve(node) }
	}
	$effect(() => () => observer?.disconnect())

	function show() {
		query = ''
		open = true
	}

	function pick(denom: string) {
		value = denom
		onchange?.(denom)
		open = false
	}

	// The registry keeps its last error until a load succeeds: "Loading tokens…" shows while this one runs.
	async function retry() {
		retrying = true
		await loadTokens()
		retrying = false
	}

	const groupLabel = 'text-muted-foreground px-2.5 pt-2.5 pb-1 text-xs leading-4 font-normal'

	function onpaste(event: ClipboardEvent) {
		const denom = denomFrom(event.clipboardData?.getData('text') ?? '')
		if (!denom) return
		const t = lookup(denom)
		if (!usable(t)) return
		event.preventDefault()
		pick(t.denom)
	}
</script>

{#snippet row(t: Token, tag = !t.verified)}
	{@const raw = heldDenoms.has(t.denom) ? rawOf(t.denom) : 0n}
	{@const usd = raw ? usdOf(t.denom, raw) : undefined}
	<!-- Two 16px lines in a 40px row; the balance column lines up on the right, and the chosen token's check sits by
	     its symbol so it never pushes the balance aside. -->
	<CommandItem
		value={t.denom}
		class="data-highlighted:bg-foreground/[0.06] flex h-10 w-full items-center gap-2.5 rounded-md px-2.5 text-left outline-none"
		aria-label="{t.symbol}{t.verified ? '' : ' (unverified)'}"
	>
		<TokenIcon token={t} size="lg" class="size-6 text-[11px]" />
		<span class="min-w-0 flex-1">
			<span class="flex items-baseline gap-1.5 text-[13px] leading-4 font-medium">
				<span class="truncate">{t.symbol}</span>
				{#if t.denom === value}<CheckIcon class="text-muted-foreground size-3.5 shrink-0 self-center" aria-hidden="true" />{/if}
				<!-- A CW20 and its bank denom share symbol and name. -->
				{#if t.kind === 'cw20'}
					<span class="text-muted-foreground shrink-0 text-[11px] font-normal">CW20</span>
				{:else if t.kind === 'factory' && t.cw20}
					<span class="text-muted-foreground shrink-0 text-[11px] font-normal" title="The bank denom of this CW20 (CW20 adapter)">Bank</span>
				{/if}
				{#if copycat(t)}
					<span class="text-warning shrink-0 text-[11px] font-normal" title="Named like a listed token, but another one: check the denom">look-alike</span>
				{:else if tag}
					<span class="text-warning shrink-0 text-[11px] font-normal" title="Not on a verified token list: check the denom">unverified</span>
				{/if}
			</span>
			<!-- The name gives way first, so the address stays readable on a phone. -->
			<span class="text-muted-foreground flex min-w-0 items-center gap-1 text-[11px] leading-4">
				<span class="min-w-0 truncate">{t.name}</span>
				{#if t.denom !== t.symbol.toLowerCase() && t.denom.length > 12}
					<!-- The contract for a CW20, the 0x address for an EVM token (what explorers and wallets show), else the denom. -->
					<span class="min-w-0 shrink-[0.1] truncate">· {short(t.kind === 'cw20' ? (t.cw20 ?? t.denom) : t.kind === 'evm' ? (t.erc20 ?? t.denom) : t.denom, 10, 6)}</span>
				{/if}
			</span>
		</span>
		{#if raw}
			<span class="shrink-0 text-right tabular-nums">
				<span class="block text-[13px] leading-4">{fmtRaw(raw, t.decimals)}</span>
				{#if usd !== undefined}<span class="text-muted-foreground block text-[11px] leading-4">{fmtUsd(usd)}</span>{/if}
			</span>
		{:else}
			{@const price = elsewhere ? undefined : (registry.prices[t.denom] ?? dayPrice(t.denom))}
			{@const change = elsewhere ? undefined : dayChange(t.denom)}
			<span class="shrink-0 text-right tabular-nums" use:seen={t.denom}>
				{#if price !== undefined}<span class="block text-[13px] leading-4">${fmtPrice(price)}</span>{/if}
				{#if change !== undefined}<Change value={change} class="text-[11px] leading-4" />{/if}
			</span>
		{/if}
	</CommandItem>
{/snippet}

{#snippet group(title: string, list: Token[], tag?: boolean)}
	{#if list.length}
		<CommandGroup>
			<CommandGroupLabel class={groupLabel}>{title}</CommandGroupLabel>
			{#each list as t (t.denom)}{@render row(t, tag)}{/each}
		</CommandGroup>
	{/if}
{/snippet}

{#if trigger}
	{@render trigger({ props: { type: 'button', 'aria-haspopup': 'dialog', 'aria-label': selected ? `${label}: ${selected.symbol}` : label, disabled, onclick: show }, selected })}
{:else}
	<button
		type="button"
		class={cn(
			'focus-visible:ring-ring items-center text-[13px] focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-60',
			field
				? 'field hover:bg-foreground/[0.04] text-left'
				: ['raised hover:bg-[color-mix(in_oklch,var(--raised),var(--foreground)_7%)] inline-flex h-8 shrink-0 gap-1.5 rounded-md pr-1.5 pl-1.5 font-medium outline-none transition-colors duration-100', !selected && 'pl-3'],
		)}
		aria-haspopup="dialog"
		aria-label={selected ? `${label}: ${selected.symbol}` : label}
		{disabled}
		onclick={show}
	>
		{#if selected}
			<TokenIcon token={selected} />
			<span class={field ? 'truncate' : 'max-w-24 truncate'}>{selected.symbol}</span>
		{:else}
			Select token
		{/if}
		<ChevronDownIcon class={['text-muted-foreground size-4 shrink-0', field ? 'ml-auto' : '-ml-1']} aria-hidden="true" />
	</button>
{/if}

<Modal bind:open title={label} size="md" class="h-[min(100dvh-2rem,36rem)]" bodyClass="flex min-h-0 flex-col">
	<Command bind:query filter={false} autoHighlight onAction={(denom: string) => pick(denom)} class="flex min-h-0 w-full max-w-none flex-1 flex-col overflow-hidden rounded-none border-0 bg-transparent text-inherit">
		<label class="field mx-4 mb-3 w-auto shrink-0">
			<SearchIcon class="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
			<!-- svelte-ignore a11y_autofocus -->
			<CommandInput
				class="placeholder:text-muted-foreground min-w-0 flex-1 border-0 bg-transparent p-0 text-[13px] outline-none"
				placeholder="Search name or paste a denom or address"
				aria-label="Search tokens"
				autocomplete="off"
				spellcheck="false"
				autofocus={typing}
				{onpaste}
			/>
		</label>
		<CommandEmpty class="text-muted-foreground px-4 text-center text-xs data-empty:py-6">
			{#if !pool.length && !registry.loaded && !offered && registry.error && !retrying}
				<LoadError class="justify-center" what="the token list" error={registry.error} onretry={retry} />
			{:else if !pool.length && !registry.loaded && !offered}
				Loading tokens…
			{:else if denomFrom(query)}
				That token can't be used here.
			{:else}
				No token matches “{query.trim()}”. Try its denom or contract address.
			{/if}
		</CommandEmpty>
		{#if popular.length && !query.trim()}
			<!-- One line: on a narrow dialog it scrolls sideways rather than wrapping. A chip's line is just outside it: the
			     pixel of padding keeps the strip from cutting it off. -->
			<div class="fade-x mx-4 -mt-px mb-[11px] flex shrink-0 gap-1 overflow-x-auto p-px [scrollbar-width:none]" role="group" aria-label="Popular tokens">
				{#each popular as t (t.denom)}
					<button
						type="button"
						class={[
							'raised focus-visible:ring-ring inline-flex h-7 shrink-0 items-center gap-1 rounded-md pr-2 pl-1.5 text-xs font-medium outline-none transition-colors duration-100 hover:bg-[color-mix(in_oklch,var(--raised),var(--foreground)_7%)] focus-visible:ring-2',
							t.denom === value && 'text-muted-foreground',
						]}
						aria-pressed={t.denom === value}
						onclick={() => pick(t.denom)}
					>
						<TokenIcon token={t} size="sm" />
						{t.symbol}
					</button>
				{/each}
			</div>
		{/if}
		<CommandList class="max-h-none min-h-0 flex-1 overflow-y-auto overscroll-contain border-t px-1.5 pb-1.5">
			{#if results.pasted}
				<CommandGroup>
					<CommandGroupLabel class={groupLabel}>Not listed</CommandGroupLabel>
					{@render row(results.pasted)}
				</CommandGroup>
			{/if}
			{@render group('Your tokens', results.held)}
			{@render group('Popular', results.verified)}
			<!-- The heading says it for the whole group, so the rows don't. -->
			{@render group('Meme coins, unverified', results.memes, false)}
			{@render group('All, unverified', results.rest, false)}
		</CommandList>
		{#if results.more > 0}
			<p class="text-muted-foreground shrink-0 border-t px-4 py-2 text-center text-[11px]">{results.more.toLocaleString('en-US')} more: keep typing to narrow the list.</p>
		{/if}
	</Command>
</Modal>
