<script lang="ts">
	import '../app.css'
	import { afterNavigate } from '$app/navigation'
	import { page } from '$app/state'
	import InjectiveMark from '$lib/components/InjectiveMark.svelte'
	import ArrowUpRightIcon from '$lib/icons/arrow-right-up-line.svelte'
	import CloseIcon from '$lib/icons/close-line.svelte'
	import MenuIcon from '$lib/icons/menu-line.svelte'
	import SearchIcon from '$lib/icons/search-line.svelte'
	import Account from '$lib/wallet/Account.svelte'
	import WalletPicker from '$lib/wallet/WalletPicker.svelte'
	import Toasts from '$lib/components/Toasts.svelte'
	import ThemeToggle from '$lib/components/ThemeToggle.svelte'
	import { terms } from '$lib/features/terms/terms.svelte'
	import TermsDialog from '$lib/features/terms/TermsDialog.svelte'
	import { NAV, TOP, type NavItem } from '$lib/nav'
	import { pageBar, wide } from '$lib/page-bar.svelte'
	import { pageStands } from '$lib/tokens/tokens.svelte'
	import { onMount } from 'svelte'
	import type { LayoutProps } from './$types'

	let { children }: LayoutProps = $props()
	onMount(pageStands)

	/** Pages that fill the window, with a bar of their own in the place of the title's. */
	const FULL = ['/perps']
	const full = $derived(FULL.includes(page.url.pathname))

	// Nothing can be used before the terms are accepted, only read what they and the privacy policy say.
	const TO_READ = ['/terms', '/privacy']
	const asking = $derived(!terms.acceptedAt && !TO_READ.includes(page.route.id ?? ''))

	const current = (item: NavItem) => !item.external && (item.href === '/' ? page.url.pathname === '/' : page.url.pathname === item.href || page.url.pathname.startsWith(item.href + '/'))
	let menuOpen = $state(false)
	let menuButton = $state<HTMLButtonElement>()
	// The mobile menu closes on any navigation (a link in the page, back and forward), not only its own links.
	afterNavigate(() => (menuOpen = false))

	// The search opens with ⌘K (Ctrl K) from anywhere; it's loaded the first time.
	let searching = $state(false)
	let searched = $state(false)
	const palette = $derived(searched ? import('$lib/components/Palette.svelte') : undefined)
	const apple = /Mac|iP(hone|ad|od)/.test(navigator.platform)
	function search() {
		if (asking) return
		menuOpen = false
		searching = searched = true
	}

	// Escape closes the menu and gives focus back to its button, so the keyboard isn't left on a link that's gone.
	function onkeydown(e: KeyboardEvent) {
		if (e.key.toLowerCase() === 'k' && (apple ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey) {
			e.preventDefault()
			search()
			return
		}
		if (e.key !== 'Escape' || !menuOpen || e.defaultPrevented) return
		menuOpen = false
		menuButton?.focus()
	}

	// The page behind the open menu is inert (Tab stays in the header and menu); past md the menu is hidden, so it
	// closes there rather than leave the page inert.
	$effect(() => {
		if (wide.current) menuOpen = false
	})

	// The menu's rows are as tall as the window has room for, 28px at most: whole pixels, so all of them are the same.
	const ROWS = [TOP, ...NAV.map((group) => group.items)].flatMap((items, group) => items.map((item) => ({ item, group })))
	/** The menu's padding above and below, and a group's name with the space around it. */
	const [PAD_TOP, PAD_BOTTOM, NAME] = [4, 12, 35]
	let navHeight = $state(0)
	const row = $derived.by(() => {
		const room = navHeight - PAD_TOP - PAD_BOTTOM - NAV.length * NAME - (ROWS.length - 1)
		return navHeight ? Math.min(28, Math.max(20, Math.floor(room / ROWS.length))) : 28
	})
	// One highlight for the whole menu: it glides to the page you open.
	const spot = $derived.by(() => {
		const at = ROWS.findIndex(({ item }) => current(item))
		return at < 0 ? undefined : PAD_TOP + at * (row + 1) + ROWS[at]!.group * NAME
	})
</script>

<svelte:window {onkeydown} />

{#snippet mark()}
	<InjectiveMark class="size-4.5 shrink-0" />
	<span class="truncate font-mono text-[13px] font-medium tracking-[-0.03em]">Injective Tools</span>
{/snippet}

{#snippet link(item: NavItem)}
	<a
		href={item.href}
		class={[
			'relative flex h-(--row) shrink-0 items-center gap-2.5 rounded-md px-2 transition-colors duration-100 max-md:h-9 max-md:text-sm',
			current(item) ? 'text-foreground max-md:bg-foreground/[0.06]' : 'text-muted-foreground hover:text-foreground',
		]}
		aria-current={current(item) ? 'page' : undefined}
		target={item.external ? '_blank' : undefined}
		rel={item.external ? 'noopener noreferrer' : undefined}
		onclick={() => (menuOpen = false)}
	>
		<item.icon class="size-4 shrink-0" />
		<span class="truncate">{item.label}</span>
		{#if item.external}<ArrowUpRightIcon class="ml-auto size-3.5 opacity-50" aria-hidden="true" /><span class="sr-only">(opens in a new tab)</span>{/if}
	</a>
{/snippet}

{#snippet links()}
	{#each TOP as item (item.href)}
		{@render link(item)}
	{/each}
	{#each NAV as group (group.label)}
		<p class="text-muted-foreground/70 mt-3 mb-0.5 px-2 text-[11px] leading-5">{group.label}</p>
		{#each group.items as item (item.href)}
			{@render link(item)}
		{/each}
	{/each}
{/snippet}

<div class="flex min-h-svh">
	<aside class="bg-sidebar text-sidebar-foreground border-sidebar-border sticky top-0 hidden h-svh w-52 shrink-0 flex-col border-r md:flex">
		<!-- As tall as the page's bar beside it: their lines are one. -->
		<div class="border-sidebar-border flex h-11 shrink-0 items-center justify-between border-b pr-2 pl-4">
			<a href="/" class="flex items-center gap-2">{@render mark()}</a>
			<ThemeToggle />
		</div>
		<div class="px-2 pt-2 pb-1">
			<button
				type="button"
				class="text-muted-foreground hover:border-input hover:text-foreground focus-visible:ring-ring flex h-7 w-full items-center gap-2 rounded-md border px-2 text-xs transition-colors duration-100 outline-none focus-visible:ring-2"
				aria-keyshortcuts={apple ? 'Meta+K' : 'Control+K'}
				onclick={search}
			>
				<SearchIcon class="size-3.5" aria-hidden="true" />Search<kbd class="ml-auto border-0 bg-transparent p-0 font-mono text-[10px] opacity-60 shadow-none">{apple ? '⌘K' : 'Ctrl K'}</kbd>
			</button>
		</div>
		<nav bind:clientHeight={navHeight} class="relative flex min-h-0 flex-1 flex-col gap-px overflow-y-auto px-2 pt-1 pb-3" style="--row: {row}px">
			{#if spot !== undefined}
				<!-- A new one when the rows change with the window: it's in its place at once. -->
				{#key row}
					<span class="bg-foreground/[0.06] pointer-events-none absolute inset-x-2 top-0 h-(--row) rounded-md transition-[translate] duration-200 ease-out" style="translate: 0 {spot}px" aria-hidden="true"></span>
				{/key}
			{/if}
			{@render links()}
		</nav>
		<div class="border-sidebar-border border-t p-2">
			<Account />
			<div class="text-muted-foreground/70 mt-1.5 flex gap-3 px-2 text-[11px] leading-4 [&>a]:transition-colors [&>a]:duration-100 [&>a]:hover:text-foreground">
				<a href="/terms">Terms of use</a>
				<a href="/privacy">Privacy policy</a>
			</div>
		</div>
	</aside>

	<div class="flex min-w-0 flex-1 flex-col">
		{#if !wide.current}
			<header class="bg-background sticky top-0 z-20 flex h-11 items-center justify-between gap-3 border-b pr-3 pl-0.5">
				<div class="flex min-w-0 items-center gap-1">
					<button
						bind:this={menuButton}
						class="text-muted-foreground hover:text-foreground flex size-9 shrink-0 items-center justify-center rounded-md"
						onclick={() => (menuOpen = !menuOpen)}
						aria-expanded={menuOpen}
						aria-controls="mobile-menu"
						aria-label={menuOpen ? 'Close menu' : 'Open menu'}
					>
						{#if menuOpen}<CloseIcon class="size-5" aria-hidden="true" />{:else}<MenuIcon class="size-5" aria-hidden="true" />{/if}
					</button>
					<a href="/" class="flex min-w-0 items-center gap-2">{@render mark()}</a>
				</div>
				<div class="flex shrink-0 items-center gap-1.5">
					<button class="text-muted-foreground hover:text-foreground flex size-8 items-center justify-center rounded-md" aria-label="Search" onclick={search}><SearchIcon class="size-4" aria-hidden="true" /></button>
					<Account compact />
				</div>
			</header>
			{#if menuOpen}
				<!-- Under the header (its border-b is the edge), so no border of its own. -->
				<div id="mobile-menu" class="appear bg-background fixed inset-x-0 top-11 bottom-0 z-30 overflow-y-auto pt-2 pb-6">
					<nav class="flex flex-col gap-px px-2">{@render links()}</nav>
					<div class="text-muted-foreground mx-4 mt-4 flex h-12 items-center justify-between border-t text-sm">
						Theme
						<ThemeToggle />
					</div>
					<div class="text-muted-foreground mx-4 flex gap-6 border-t text-sm [&>a]:flex [&>a]:h-12 [&>a]:items-center">
						<a href="/terms" onclick={() => (menuOpen = false)}>Terms of use</a>
						<a href="/privacy" onclick={() => (menuOpen = false)}>Privacy policy</a>
					</div>
				</div>
			{/if}
		{:else if !full}
			{@const bar = pageBar.current}
			<header class="bg-background sticky top-0 z-20 flex h-11 shrink-0 items-center gap-3 border-b px-4">
				{#if bar}
					<div class="flex min-w-0 flex-1 items-center gap-2">
						{#if bar.back}
							<a href={bar.back.href} class="text-muted-foreground hover:text-foreground shrink-0 transition-colors duration-100">{bar.back.label}</a>
							<span class="text-muted-foreground/50" aria-hidden="true">/</span>
						{/if}
						{@render bar.lead?.()}
						<h1 class="truncate font-medium" title={bar.title}>{bar.title}</h1>
						{#if typeof bar.subtitle === 'string'}<p class="text-muted-foreground truncate text-xs">{bar.subtitle}</p>{:else}{@render bar.subtitle?.()}{/if}
					</div>
					{#if bar.actions}<div class="flex shrink-0 items-center gap-2">{@render bar.actions()}</div>{/if}
				{/if}
			</header>
		{/if}

		<main class={['flex flex-1 flex-col', !full && 'px-3 pt-3 pb-10 md:px-4 md:pt-4 [&>div]:rise']} inert={menuOpen}>
			{@render children()}
		</main>
	</div>
</div>

{#await palette then module}
	{#if module}<module.default bind:open={searching} />{/if}
{/await}
<WalletPicker />
<TermsDialog open={asking} />
<Toasts />
