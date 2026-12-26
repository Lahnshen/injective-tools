<script module lang="ts">
	import { apiGet } from '$lib/api'
	import type { Validator } from '$lib/features/stake/types'

	/** The validators, asked once for the page's life; a failure is forgotten, so the next search asks again. */
	let validators: Promise<Validator[]> | undefined
	function validatorList(): Promise<Validator[]> {
		const p = (validators ??= apiGet<Validator[]>('/stake/validators'))
		p.catch(() => validators === p && (validators = undefined))
		return p
	}
</script>

<script lang="ts">
	import ContractIcon from '$lib/icons/contract-line.svelte'
	import SearchIcon from '$lib/icons/search-line.svelte'
	import StackIcon from '$lib/icons/stack-line.svelte'
	import UserIcon from '$lib/icons/user-line.svelte'
	import { useAsyncOptions } from '@ui-sdk/svelte/async-options'
	import { Autocomplete, AutocompleteContent, AutocompleteInput, AutocompleteItem, AutocompleteList, AutocompleteStatus } from '@ui-sdk/svelte/autocomplete'
	import { goto } from '$app/navigation'
	import IconTile from '$lib/components/IconTile.svelte'
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import { Spinner } from '$lib/components/ui/spinner'
	import { short } from '$lib/format'
	import { cn } from '$lib/utils'
	import { copycat } from '$lib/tokens/copycat'
	import { tokens } from '$lib/tokens/tokens.svelte'
	import { KNOWN_CONTRACTS } from '../describe/contracts'
	import { EVM_NAMES } from '../evm'
	import { localResults, merged, searchNames, type SearchResult } from '../evm-tx/search'
	import { tokenView } from '../evm-token'
	import { addressPath, searchPath } from '../links'

	// The explorer's search, small, in the page's bar (a line of its own on a phone): a transaction hash, an address (inj1…,
	// 0x…, injvaloper…) or a block height opens its page. Other text (2 characters or more) lists what has that name: the
	// app's tokens with a contract, the contracts it names and the validators at once, then what Blockscout's search adds
	// when it answers (evm-tx/search.ts); arrows move through them, Enter or a click opens one, and Enter alone opens the
	// first. "/" anywhere on the page puts the cursor in it.
	// Props: class? (its width in the bar).
	let { class: className = '' }: { class?: string } = $props()

	const MIN_LENGTH = 2

	let text = $state('')
	let invalid = $state(false)
	let box = $state<HTMLElement>()

	/** "/" outside a field: to the search, as on most explorers. */
	function onkeydown(e: KeyboardEvent) {
		if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
		const target = e.target as HTMLElement | null
		if (target?.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return
		e.preventDefault()
		box?.querySelector('input')?.focus()
	}

	const NAMES = { ...EVM_NAMES, ...KNOWN_CONTRACTS }
	/** What the app knows by this name: its tokens, the contracts it names, the validators (asked once, when first needed). */
	const find = async (query: string) => localResults(query, { tokens: tokens.list, names: NAMES, validators: await validatorList().catch(() => []) })

	/** Names only: text that routes directly (a hash, a height, an address) isn't searched. */
	const search = useAsyncOptions<SearchResult>((query) => (searchPath(query) ? Promise.resolve([]) : find(query)), {
		debounce: 250,
		minLength: MIN_LENGTH,
	})
	// Blockscout's results for the same text, added under the app's own when it answers; nothing when it doesn't.
	let extra = $state.raw<{ query: string; items: SearchResult[] }>()
	$effect(() => {
		const query = search.state.query
		if (query.trim().length < MIN_LENGTH || searchPath(query)) return
		const controller = new AbortController()
		searchNames(query, controller.signal).then(
			(items) => (extra = { query, items }),
			() => {},
		)
		return () => controller.abort()
	})
	const items = $derived(merged(search.state.items, extra?.query === search.state.query ? extra.items : []))
	const named = $derived(text.trim().length >= MIN_LENGTH && !searchPath(text))
	const open = $derived(named && (items.length > 0 || search.state.status !== 'idle' || search.state.query === text))

	async function submit(event: SubmitEvent) {
		event.preventDefault()
		const query = text.trim()
		if (!query) return
		const path = searchPath(query)
		if (path) return void goto(path)
		if (query.length >= MIN_LENGTH) {
			// The results on screen when they are this text's, else this text searched now (Enter can beat the debounce).
			const current = search.state.query === query && search.state.status === 'idle' ? items : await find(query)
			if (text.trim() !== query) return
			if (current.length) return void goto(addressPath(current[0].address))
		}
		invalid = true
	}

	const tokenOf = (r: SearchResult) =>
		r.token ?? (r.kind === 'token' ? tokenView({ address_hash: r.address as `0x${string}`, name: r.name, symbol: r.symbol ?? null, type: r.tokenType ?? '', decimals: null, icon_url: r.icon }) : undefined)
	const KINDS = { contract: 'Contract', validator: 'Validator', address: 'Address' }
</script>

<svelte:window {onkeydown} />

<form class={cn('relative w-full min-w-0 md:w-80', className)} onsubmit={submit}>
	<Autocomplete
		bind:value={text}
		filter={false}
		status={search.state.status}
		onValueChange={(value) => {
			invalid = false
			search.setQuery(value)
		}}
	>
		<label bind:this={box} class="field h-7 gap-1.5 px-2 text-xs">
			<SearchIcon class="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
			<AutocompleteInput
				class="border-0 p-0 font-mono text-xs placeholder:font-sans"
				placeholder="Search hash, address, block or name"
				aria-label="Search hash, address, block or name"
				aria-invalid={invalid}
				aria-describedby={invalid ? 'explorer-search-error' : undefined}
				enterkeyhint="search"
				spellcheck="false"
			/>
			{#if !text}<kbd class="text-muted-foreground flex h-4 min-w-4 shrink-0 items-center justify-center rounded-sm border px-1 font-mono text-[10px] leading-none" aria-hidden="true">/</kbd>{/if}
		</label>
		{#if open}
			<AutocompleteContent
				anchor={box}
				sideOffset={6}
				align="start"
				class="overlay flex max-h-[min(var(--available-height),26rem)] w-(--anchor-width) flex-col overflow-hidden p-0"
			>
				<AutocompleteStatus class="sr-only">
					{#snippet children(state)}{state.loading ? 'Searching' : `${state.count} ${state.count === 1 ? 'result' : 'results'}`}{/snippet}
				</AutocompleteStatus>
				<AutocompleteList class="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1 empty:hidden">
					{#each items as r (r.address)}
						<AutocompleteItem value={r.address} label={r.name}>
							{#snippet render({ props })}
								{@const token = tokenOf(r)}
								<a
									{...props}
									href={addressPath(r.address)}
									class="data-highlighted:bg-muted flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] leading-4 outline-none"
								>
									<!-- A token's picture; a contract or an address without one has its kind's icon, so the names line up. -->
									{#if token}
										<TokenIcon {token} class="size-6" />
									{:else if r.icon}
										<img src={r.icon} alt="" loading="lazy" class="bg-muted size-6 shrink-0 rounded-full object-cover" />
									{:else}
										<IconTile icon={r.kind === 'contract' ? ContractIcon : r.kind === 'validator' ? StackIcon : UserIcon} size="sm" />
									{/if}
									<span class="flex min-w-0 flex-1 flex-col">
										<span class="truncate font-medium">{r.name}</span>
										<span class="text-muted-foreground truncate text-xs">
											{#if token && copycat(token)}<span class="text-warning">Not the listed {r.symbol}</span> · {:else if r.symbol}{`${r.symbol} · `}{/if}<span class="font-mono text-[11px]">{short(r.address)}</span>
										</span>
									</span>
									<span class="text-muted-foreground shrink-0 text-xs">{r.kind === 'token' ? (r.tokenType ?? 'Token') : KINDS[r.kind]}</span>
								</a>
							{/snippet}
						</AutocompleteItem>
					{/each}
				</AutocompleteList>
				{#if !items.length}
					<p class="text-muted-foreground flex h-9 items-center justify-center gap-2 text-xs">
						{#if search.state.status === 'loading'}<Spinner class="size-3.5" /> Searching
						{:else}No names match{/if}
					</p>
				{/if}
			</AutocompleteContent>
		{/if}
	</Autocomplete>
	<!-- Under the field, over the page: the bar has no room for a line of its own. -->
	{#if invalid}<p id="explorer-search-error" class="overlay text-destructive absolute top-full left-0 z-30 mt-1 px-2 py-1 text-xs">Not a transaction, address or block</p>{/if}
</form>
