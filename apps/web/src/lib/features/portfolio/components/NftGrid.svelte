<script lang="ts">
	import { fly } from 'svelte/transition'
	import ArrowUpRightIcon from '$lib/icons/arrow-right-up-line.svelte'
	import SendIcon from '$lib/icons/send-plane-line.svelte'
	import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/svelte/menu'
	import More from '$lib/components/More.svelte'
	import { Button } from '$lib/components/ui/button'
	import NftThumb from '$lib/features/nfts/NftThumb.svelte'
	import type { NftPicker } from '$lib/features/nfts/picker.svelte'
	import { whyNotSendable } from '$lib/features/nfts/transfer'
	import type { OwnedNft } from '$lib/features/nfts/types'
	import { canSendEvm } from '$lib/injective/tx'
	import { ms } from '$lib/motion'
	import type { Holding, PortfolioSection } from '$lib/portfolio/types'
	import { cn } from '$lib/utils'
	import { safeLink } from './actionStyles'

	// The account's NFTs as a grid of square pictures, the name over the picture on hover. No prices (only Talis has floor
	// prices, and a recent sale isn't one). A picture opens a small menu: Transfer (the connected account's) and "View on
	// Talis"; one with neither is just a picture. Menus open with a click, a tap, Enter or Space.
	// While NFTs are being chosen (`picker`, started from the box's title bar) every one shows, a click chooses it or not,
	// those this wallet can't send are dimmed with why, and a bar at the bottom sends what's chosen.
	// Props: section (the NFTs provider's), ontransfer? (the connected account's: opens the dialog), picker? (the connected
	// account's), onsend?(nfts) (sends the chosen ones).
	interface Props {
		section: PortfolioSection
		ontransfer?: (nft: OwnedNft) => void
		picker?: NftPicker
		onsend?: (nfts: OwnedNft[]) => void
	}
	let { section, ontransfer, picker, onsend }: Props = $props()

	/** About as many pictures as a folded grid shows: two rows of the box beside the positions. */
	const TILES = 16

	let grid = $state<HTMLElement>()
	let width = $state(0)
	const columns = $derived(grid && width ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 8)
	/** Whole rows only: a last row with two pictures looks like something didn't load. */
	const folded = $derived(columns * Math.max(2, Math.round(TILES / columns)))

	let expanded = $state(false)
	const choosing = $derived(!!picker?.active)
	const items = $derived(expanded || choosing ? section.holdings : section.holdings.slice(0, folded))
	const more = $derived(section.holdings.length > folded)
	const evm = $derived(canSendEvm())
	const why = (h: Holding) => (h.nft ? whyNotSendable(h.nft, evm) : 'Can’t be sent')
	const chosen = $derived(section.holdings.filter((h) => h.nft && !why(h) && picker?.chosen.has(h.id)))

	const menu = 'overlay w-44 p-1'
	const item = 'h-8 min-h-0 gap-2 rounded-md px-2 text-[13px] data-highlighted:bg-muted'
</script>

{#snippet name(h: Holding)}{h.label}{#if h.detail}<span class="text-muted-foreground"> {h.detail}</span>{/if}{/snippet}

{#snippet tile(h: Holding, i: number, on?: boolean)}
	<NftThumb image={h.image} name={h.detail ? `${h.label} ${h.detail}` : h.label} eager={i < folded} chosen={on}>
		{#if h.image && on === undefined}
			<span
				class="bg-background/85 pointer-events-none absolute inset-x-0 bottom-0 truncate rounded-b-sm px-1.5 py-0.5 text-left text-[11px] leading-4 opacity-0 transition-opacity duration-100 group-hover:opacity-100 group-focus-visible:opacity-100"
				>{@render name(h)}</span
			>
		{/if}
	</NftThumb>
{/snippet}

<ul bind:this={grid} bind:clientWidth={width} class="grid grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] gap-2 p-3" aria-label="NFTs">
	{#each items as h, i (h.id)}
		{@const talis = safeLink(h.external?.href) ? h.external : undefined}
		{@const nft = ontransfer && h.nft?.transferable ? h.nft : undefined}
		{@const title = h.sublabel ? `${h.label}, ${h.sublabel}` : h.label}
		{#if picker?.active}
			{@const blocked = why(h)}
			<li class="min-w-0">
				<button
					type="button"
					data-nft-pick
					class="group focus-visible:ring-ring relative block w-full rounded-sm outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50"
					aria-label={h.label}
					aria-pressed={!blocked && picker.chosen.has(h.id)}
					disabled={!!blocked}
					title={blocked ?? title}
					onclick={() => picker.toggle(h.id)}
				>
					{@render tile(h, i, !blocked && picker.chosen.has(h.id))}
				</button>
			</li>
		{:else}
			<li class="min-w-0" {title}>
				{#if talis || nft}
					<Menu>
						<MenuTrigger
							aria-label={h.label}
							class="group focus-visible:ring-ring relative block h-auto w-full rounded-sm border-0 bg-transparent p-0 outline-none hover:bg-transparent focus-visible:ring-2"
						>
							{@render tile(h, i)}
						</MenuTrigger>
						<MenuContent side="bottom" align="start" sideOffset={4} class={menu}>
							{#if nft}
								<MenuItem class={item} onSelect={() => ontransfer?.(nft)}><SendIcon class="size-3.5" aria-hidden="true" />Transfer</MenuItem>
							{/if}
							{#if talis}
								<MenuItem class={item}>
									{#snippet render({ props })}
										<a {...props} href={talis.href} target="_blank" rel="noopener noreferrer" class={cn(props.class as string, 'text-foreground no-underline')}>
											{talis.label}<ArrowUpRightIcon class="ml-auto size-3.5" aria-hidden="true" />
										</a>
									{/snippet}
								</MenuItem>
							{/if}
						</MenuContent>
					</Menu>
				{:else}
					<div class="group relative">{@render tile(h, i)}</div>
				{/if}
			</li>
		{/if}
	{/each}
</ul>
{#if picker?.active}
	<!-- Sticky: on a phone the button stays in reach under a long grid. The band is see-through: the card's colour under it. -->
	<div transition:fly={{ y: 8, duration: ms(150) }} class="bg-card sticky bottom-0 z-10 border-t">
		<div class="bg-band flex h-11 items-center justify-between gap-3 px-3">
			<span class="tabular-nums" aria-live="polite">{chosen.length} selected</span>
			<Button size="sm" disabled={!chosen.length} onclick={() => onsend?.(chosen.map((h) => h.nft!))}>Send</Button>
		</div>
	</div>
{:else if more}
	<More aria-expanded={expanded} label={expanded ? 'Show less' : `Show all ${section.holdings.length}`} onclick={() => (expanded = !expanded)} />
{/if}
