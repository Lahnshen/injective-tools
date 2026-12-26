<script lang="ts">
	import { typedAmount } from '$lib/amount-field'
	import { fmtAmount, fmtRaw, fmtUsd, toBase, toHuman } from '$lib/format'
	import { tokenOf, tokens } from '$lib/tokens/tokens.svelte'
	import { cn } from '$lib/utils'
	import InfoTip from './InfoTip.svelte'
	import TokenIcon from './TokenIcon.svelte'
	import TokenSelect, { type TokenSelectProps } from './TokenSelect.svelte'

	// The amount tile of every form ("You pay", "You stake"): a label, a big number with the token beside it, then what it's
	// worth and what the wallet has, with Max. Typing accepts only decimals, cut to the token's decimals.
	// Props: label, bind:amount (human decimal string), bind:denom, decimals, balance? (bigint base units), max? (what
	// Max uses when it's less than the balance, e.g. a gas reserve; the line then reads "Available"), note? (why it's less,
	// one short sentence, behind an info icon), readonly?, usd? (USD value of the amount), loading? (shimmer instead of the
	// number, for quotes), stale? (the number is the last one, a newer is on its way: faded), tokenSelect? (default true; false shows the token without a picker), tokenProps? (passed to
	// TokenSelect), presets? (offered beside the label: shares of the balance, '25%' or 'Max', or an amount, '100' shown
	// with the token's symbol), disabled?, class?.
	interface Props {
		label: string
		amount: string
		denom: string | undefined
		decimals: number
		balance?: bigint
		max?: bigint
		note?: string
		readonly?: boolean
		usd?: number
		loading?: boolean
		stale?: boolean
		tokenSelect?: boolean
		tokenProps?: Omit<TokenSelectProps, 'value'>
		presets?: string[]
		disabled?: boolean
		class?: string
	}
	let {
		label,
		amount = $bindable(''),
		denom = $bindable(),
		decimals,
		balance,
		max,
		note,
		readonly = false,
		usd,
		loading = false,
		stale = false,
		tokenSelect = true,
		tokenProps,
		presets,
		disabled = false,
		class: className = '',
	}: Props = $props()

	/** Its name is still loading, with the token list. */
	const unnamed = $derived(!!denom && !tokens.byDenom[denom] && !tokens.loaded && !tokens.error)
	const quick = $derived(readonly ? [] : (presets ?? []))
	/** The spendable amount behind Max and the % presets; never negative. */
	const cap = $derived.by(() => {
		const v = max ?? balance
		return v === undefined ? undefined : v < 0n ? 0n : v
	})
	/** The form can't spend all of it. */
	const less = $derived(max !== undefined && (balance === undefined || (cap ?? 0n) < balance))
	// A Max preset up top makes the Max link on the balance line a duplicate.
	const maxLink = $derived(!readonly && cap !== undefined && cap > 0n && !quick.includes('Max'))

	const isShare = (preset: string) => preset === 'Max' || preset.endsWith('%')
	/** A preset's amount, as a human string; undefined when it needs a balance there isn't. */
	function presetAmount(preset: string): string | undefined {
		if (isShare(preset)) {
			if (cap === undefined) return
			const bps = preset === 'Max' ? 10_000 : Math.round(Number(preset.slice(0, -1)) * 100)
			return toHuman((cap * BigInt(bps)) / 10_000n, decimals)
		}
		return preset
	}

	// Compared in base units, so "1.50" and "1.5" are the same amount.
	const amountBase = $derived(toBase(amount, decimals))
	const isPreset = (preset: string) => {
		const value = presetAmount(preset)
		return value !== undefined && amountBase !== undefined && toBase(value, decimals) === amountBase
	}

	/** What it's worth: nothing typed is worth nothing, for a token with a price. */
	const worth = $derived(usd ?? (!amount && denom && tokens.prices[denom] !== undefined ? 0 : undefined))
	/** The last line stands empty only until its token's price is in: a token without one, and no balance, has no such line. */
	const lastLine = $derived(loading || worth !== undefined || balance !== undefined || cap !== undefined || (!!denom && (unnamed || tokens.prices[denom] !== undefined)))

	const quiet = 'text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-sm outline-none transition-colors focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50'
</script>

<!-- Its edge shows the focus. -->
<div class={cn('tile has-[input:focus]:inset-ring-ring/70 p-3 inset-ring inset-ring-transparent transition-shadow duration-100', className)}>
	<div class="flex h-4 items-center justify-between gap-3 text-xs">
		<span class="text-muted-foreground">{label}</span>
		{#if quick.length}
			<div class="flex shrink-0 gap-3">
				{#each quick as preset (preset)}
					<button type="button" class={[quiet, isPreset(preset) && 'text-foreground']} disabled={disabled || presetAmount(preset) === undefined} onclick={() => (amount = presetAmount(preset) ?? amount)}>
						{isShare(preset) || !denom ? preset : `${fmtAmount(preset)} ${tokenOf(denom).symbol}`}
					</button>
				{/each}
			</div>
		{/if}
	</div>

	<div class="mt-1.5 flex h-8 items-center gap-3">
		{#if loading}
			<span class="flex min-w-0 flex-1 items-center" aria-label="Loading"><span class="skeleton h-6 w-28 rounded-md"></span></span>
		{:else if readonly}
			{#key amount}
				<output class={['settle block h-8 min-w-0 flex-1 truncate text-2xl leading-8 tracking-[-0.02em] tabular-nums transition-opacity duration-150', !amount && 'text-muted-foreground/50', stale && 'opacity-50']} aria-label={label}>
					{amount || '0'}
				</output>
			{/key}
		{:else}
			<!-- data-autofocus: in a dialog, this is where typing starts. -->
			<input
				data-autofocus
				class="placeholder:text-muted-foreground/50 h-8 w-full min-w-0 flex-1 bg-transparent text-2xl tracking-[-0.02em] tabular-nums outline-none disabled:opacity-60"
				inputmode="decimal"
				autocomplete="off"
				placeholder="0"
				aria-label={label}
				value={amount}
				oninput={(event) => (amount = typedAmount(event, decimals, amount))}
				{disabled}
			/>
		{/if}
		{#if tokenSelect}
			<TokenSelect bind:value={denom} {disabled} {...tokenProps} />
		{:else if denom}
			<span class="flex h-8 shrink-0 items-center gap-2 font-medium">
				<TokenIcon token={denom} />
				{#if unnamed}<span class="skeleton h-4 w-10 rounded"></span>{:else}{tokenOf(denom).symbol}{/if}
			</span>
		{/if}
	</div>

	{#if lastLine}
		<div class="text-muted-foreground mt-1.5 flex min-h-4 items-center justify-between gap-3 text-xs leading-4 tabular-nums">
			<span class="min-w-0 truncate">
				{#if loading}
					<span class="skeleton block h-3 w-12 rounded"></span>
				{:else if worth !== undefined}
					{#key worth}<span class="settle">{fmtUsd(worth)}</span>{/key}
				{/if}
			</span>
			{#if balance !== undefined || cap !== undefined}
				<!-- "Available" when the form can't spend the whole balance, with the reason behind the icon. -->
				<span class="flex shrink-0 items-center gap-1.5">
					{less ? 'Available' : 'Balance'}
					{#if less && note}<InfoTip text={note} />{/if}
					<span class="settle">{fmtRaw((max !== undefined ? cap : balance) ?? 0n, decimals)}</span>
					{#if maxLink && cap !== undefined}
						<button type="button" class={[quiet, 'text-foreground/80 font-medium']} {disabled} onclick={() => (amount = toHuman(cap, decimals))}>Max</button>
					{/if}
				</span>
			{/if}
		</div>
	{/if}
</div>
