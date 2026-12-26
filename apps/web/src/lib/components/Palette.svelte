<script lang="ts">
	import { goto } from '$app/navigation'
	import { page } from '$app/state'
	import ArrowUpRightIcon from '$lib/icons/arrow-right-up-line.svelte'
	import CompassIcon from '$lib/icons/compass-3-line.svelte'
	import GovernmentIcon from '$lib/icons/government-line.svelte'
	import SearchIcon from '$lib/icons/search-line.svelte'
	import { searchPath, txHash } from '$lib/features/explorer/links'
	import { NAV, TOP, type NavItem } from '$lib/nav'
	import { loadTokens, tokens } from '$lib/tokens/tokens.svelte'
	import type { Token } from '$lib/tokens/types'
	import { Command, CommandEmpty, CommandGroup, CommandGroupLabel, CommandInput, CommandItem, CommandList } from '@ui-sdk/svelte/command'
	import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from '@ui-sdk/svelte/dialog'
	import TokenIcon from './TokenIcon.svelte'

	// The search that jumps anywhere (⌘K): the app's pages by name or by what people call them, a transaction, block or
	// address in the explorer, a proposal by its number, a token to swap. Props: bind:open.
	let { open = $bindable(false) }: { open: boolean } = $props()

	const PAGES: NavItem[] = [...TOP, ...NAV.flatMap((g) => g.items)]
	const MAX_TOKENS = 6

	let query = $state('')
	$effect(() => {
		if (!open) return
		query = ''
		if (!tokens.loaded) void loadTokens()
	})

	const q = $derived(query.trim().toLowerCase())
	/** Best first: its name starts with it, has it, or it's another word for it. */
	const pages = $derived(
		PAGES.map((item) => {
			const name = item.label.toLowerCase()
			return { item, rank: !q ? 1 : name.startsWith(q) ? 1 : name.includes(q) ? 2 : item.about?.split(' ').some((word) => word.startsWith(q)) ? 3 : 0 }
		})
			.filter((p) => p.rank)
			.sort((a, b) => a.rank - b.rank)
			.map((p) => p.item),
	)
	const found = $derived.by(() => {
		const path = searchPath(query)
		if (!path) return
		const what = txHash(query) ? 'transaction' : /^\d+$/.test(q) ? 'block' : 'address'
		return { path, label: `Open this ${what}` }
	})
	const proposal = $derived(/^#?\d{1,4}$/.test(q) ? Number(q.replace('#', '')) : undefined)
	const coins = $derived.by((): Token[] => {
		if (q.length < 2) return []
		const rank = (t: Token) => (t.symbol.toLowerCase() === q ? 0 : t.symbol.toLowerCase().startsWith(q) ? 1 : t.verified && t.name.toLowerCase().includes(q) ? 2 : 9)
		return tokens.list
			.map((t) => ({ t, r: rank(t) + (t.verified ? 0 : 3) }))
			.filter((x) => x.r < 5)
			.sort((a, b) => a.r - b.r)
			.slice(0, MAX_TOKENS)
			.map((x) => x.t)
	})

	function go(href: string) {
		open = false
		if (/^https:/.test(href)) window.open(href, '_blank', 'noopener,noreferrer')
		else if (href !== page.url.pathname) void goto(href)
	}

	const label = 'text-muted-foreground px-2.5 pt-2 pb-1 text-[11px] leading-4 font-normal'
	const row = 'data-highlighted:bg-foreground/[0.06] flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left outline-none'
</script>

<Dialog bind:open container={document.body}>
	<DialogBackdrop class="bg-black/40 transition-opacity duration-100 ease-out data-ending-style:opacity-0 data-starting-style:opacity-0" />
	<DialogContent
		class="overlay shadow-modal top-[14vh] bottom-auto my-0 flex max-h-[60vh] w-[min(100%-1.5rem,32rem)] flex-col gap-0 overflow-hidden p-0 transition-[opacity,scale] duration-100 ease-out data-ending-style:scale-[0.99] data-ending-style:opacity-0 data-starting-style:scale-[0.99] data-starting-style:opacity-0"
	>
		<DialogTitle class="sr-only">Search</DialogTitle>
		<Command bind:query filter={false} autoHighlight onAction={go} class="flex min-h-0 w-full max-w-none flex-1 flex-col overflow-hidden rounded-none border-0 bg-transparent text-inherit">
			<label class="flex h-10 shrink-0 items-center gap-2.5 border-b px-4">
				<SearchIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
				<!-- svelte-ignore a11y_autofocus -->
				<CommandInput
					class="placeholder:text-muted-foreground h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-[13px] outline-none"
					placeholder="Page, token, address, transaction or block"
					aria-label="Search"
					autocomplete="off"
					spellcheck="false"
					autofocus
				/>
			</label>
			<CommandEmpty class="text-muted-foreground px-4 text-center text-xs data-empty:py-6">Nothing found</CommandEmpty>
			<CommandList class="max-h-none min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5 pt-0">
				{#if found || proposal}
					<CommandGroup>
						<CommandGroupLabel class={label}>Explorer</CommandGroupLabel>
						{#if found}<CommandItem value={found.path} class={row}><CompassIcon class="text-muted-foreground size-4" />{found.label}</CommandItem>{/if}
						{#if proposal}<CommandItem value="/governance/{proposal}" class={row}><GovernmentIcon class="text-muted-foreground size-4" />Proposal #{proposal}</CommandItem>{/if}
					</CommandGroup>
				{/if}
				{#if pages.length}
					<CommandGroup>
						<CommandGroupLabel class={label}>Go to</CommandGroupLabel>
						{#each pages as item (item.href)}
							<CommandItem value={item.href} class={row}>
								<item.icon class="text-muted-foreground size-4" />{item.label}
								{#if item.external}<ArrowUpRightIcon class="text-muted-foreground ml-auto size-3.5" aria-hidden="true" />{/if}
							</CommandItem>
						{/each}
					</CommandGroup>
				{/if}
				{#if coins.length}
					<CommandGroup>
						<CommandGroupLabel class={label}>Swap to</CommandGroupLabel>
						{#each coins as t (t.denom)}
							<CommandItem value="/swap?to={encodeURIComponent(t.denom)}" class={row}>
								<TokenIcon token={t} class="size-4" />{t.symbol}
								<span class="text-muted-foreground min-w-0 truncate text-xs">{t.name}</span>
								{#if !t.verified}<span class="text-warning ml-auto shrink-0 text-[11px]">unverified</span>{/if}
							</CommandItem>
						{/each}
					</CommandGroup>
				{/if}
			</CommandList>
		</Command>
	</DialogContent>
</Dialog>
