<script lang="ts">
	import { createTooltipController, Tooltip, TooltipContent, TooltipTrigger, type TooltipContentState } from '@ui-sdk/svelte/tooltip'
	import LoadError from '$lib/components/LoadError.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import More from '$lib/components/More.svelte'
	import Section from '$lib/components/Section.svelte'
	import ChevronRightIcon from '$lib/icons/arrow-right-s-line.svelte'
	import { fmtUsd } from '$lib/format'
	import { tick } from 'svelte'
	import { Button } from '$lib/components/ui/button'
	import type { NftPicker } from '$lib/features/nfts/picker.svelte'
	import { whyNotSendable } from '$lib/features/nfts/transfer'
	import type { OwnedNft } from '$lib/features/nfts/types'
	import WithdrawFunds from '$lib/features/trade/components/WithdrawFunds.svelte'
	import { canSendEvm } from '$lib/injective/tx'
	import { cn } from '$lib/utils'
	import type { SectionSlot } from '../sections.svelte'
	import { ICON_BUTTON } from './actionStyles'
	import HoldingRow from './HoldingRow.svelte'
	import NftGrid from './NftGrid.svelte'
	import StakingBody from './StakingBody.svelte'

	// One kind of position in the portfolio's right column: its name, what it's worth and a link to manage it in the title
	// bar, then its holdings, one 36px line each. Staking adds its rewards and rate, Lending a health bar, Trading accounts
	// a button that brings the money back to the wallet, NFTs a grid of pictures. A skeleton while it loads, LoadError when
	// it fails. Another account's positions link nowhere: the feature pages show the connected wallet.
	// NFTs can be chosen to send several together: "Select" in the title bar, when at least two can go from this wallet.
	// Props: slot (from PortfolioSections), own (the connected account's), onretry, onwithdrawn (money left the trading
	// accounts), ontransfer? (an NFT: opens its dialog), picker? and onsend?(nfts) (the connected account's NFTs: choosing
	// several, and sending them).
	interface Props {
		slot: SectionSlot
		own: boolean
		onretry: () => void
		onwithdrawn: () => void
		ontransfer?: (nft: OwnedNft) => void
		picker?: NftPicker
		onsend?: (nfts: OwnedNft[]) => void
	}
	let { slot, own, onretry, onwithdrawn, ontransfer, picker: anyPicker, onsend }: Props = $props()
	/** Choosing is the NFT box's alone. */
	const picker = $derived(slot.key === 'nfts' ? anyPicker : undefined)

	const NAMES: Record<string, string> = {
		staking: 'Staking',
		'liquid-staking': 'Liquid staking',
		trading: 'Perps',
		orders: 'Limit orders',
		accounts: 'Trading accounts',
		lending: 'Lending',
		memes: 'Meme coins',
		buyback: 'BuyBack',
		nfts: 'NFTs',
	}
	const ROWS = 5

	const section = $derived(slot.section)
	const name = $derived(NAMES[slot.key] ?? slot.title)
	const manage = $derived(own ? section?.href : undefined)

	let expanded = $state(false)
	const rows = $derived(section?.holdings ?? [])
	const visible = $derived(expanded ? rows : rows.slice(0, ROWS))

	/** Lending's health factor (the contract's), from the line a loan carries: above 1 is safe, at 1 the loan is liquidated. */
	const health = $derived.by(() => {
		const text = rows.find((h) => h.detail?.startsWith('Health '))?.detail?.slice(7)
		if (!text) return undefined
		const value = text.startsWith('>') ? Infinity : Number(text)
		return Number.isFinite(value) || value === Infinity ? { text, used: value === Infinity ? 0 : Math.min(1, 1 / value) } : undefined
	})
	const healthTone = (used: number) => (used >= 0.9 ? 'bg-destructive' : used >= 0.75 ? 'bg-warning' : 'bg-foreground/70')

	const tooltip = createTooltipController<string>()

	// The NFTs this wallet can send: what "Select all" chooses.
	const sendable = $derived(picker ? rows.filter((h) => h.nft && !whyNotSendable(h.nft, canSendEvm())).map((h) => h.id) : [])
	const allChosen = $derived(sendable.length > 0 && sendable.every((id) => picker?.chosen.has(id)))
	let box = $state<HTMLElement>()

	// Focus goes where the buttons went: to the first tile once choosing starts, back to "Select" once it ends.
	async function start() {
		picker?.start()
		await tick()
		box?.querySelector<HTMLElement>('[data-nft-pick]:not(:disabled)')?.focus()
	}
	async function cancel() {
		picker?.cancel()
		await tick()
		box?.querySelector<HTMLElement>('[data-nft-select]')?.focus()
	}
	function keydown(e: KeyboardEvent) {
		// Escape stops choosing; a dialog's own Escape closes the dialog, not the choosing under it.
		if (e.key === 'Escape' && picker?.active && !e.defaultPrevented && !document.querySelector('[role="dialog"]')) void cancel()
	}
</script>

<svelte:window onkeydown={keydown} />

<div class="contents" bind:this={box}>
<Section
	title={name}
	count={slot.key === 'nfts' ? section?.holdings.length : undefined}
	info={slot.key === 'accounts' ? 'Money kept on Injective’s exchange in trading accounts of its own (Helix’s “Trading account 1, 2…”), apart from the wallet. Orders placed from them use it.' : undefined}
>
	{#snippet actions()}
		{#if picker?.active}
			<Button variant="ghost" size="xs" onclick={() => picker.set(sendable, !allChosen)}>{allChosen ? 'Select none' : 'Select all'}</Button>
			<Button variant="ghost" size="xs" class="-mr-1.5" onclick={cancel}>Cancel</Button>
		{:else if picker && sendable.length >= 2 && slot.status === 'ready'}
			<Button variant="ghost" size="xs" class="-mr-1.5" data-nft-select onclick={start}>Select</Button>
		{/if}
		{#if own && section && slot.key === 'accounts'}<WithdrawFunds holdings={section.holdings} ondone={onwithdrawn} class="mr-1" />{/if}
		{#if section?.usd !== undefined}<span class="tabular-nums">{fmtUsd(section.usd)}</span>{/if}
		{#if manage}
			<TooltipTrigger controller={tooltip} payload="Manage" aria-label="Manage {name}">
				{#snippet render({ props })}
					<a {...props} href={manage} class={cn(props.class as string, ICON_BUTTON, '-mr-1.5 size-6')}><ChevronRightIcon class="size-4" aria-hidden="true" /></a>
				{/snippet}
			</TooltipTrigger>
		{/if}
	{/snippet}

	{#if slot.status === 'loading'}
		<div aria-busy="true" aria-label="Loading">
			{#each { length: 2 }, i (i)}
				<div class="flex h-9 items-center gap-2.5 border-b px-3 last:border-b-0">
					<span class="skeleton size-5 shrink-0 rounded-full"></span>
					<span class="skeleton h-3 w-24 rounded-sm"></span>
					<span class="skeleton ml-auto h-3 w-14 rounded-sm"></span>
				</div>
			{/each}
		</div>
	{:else if slot.status === 'error'}
		<LoadError what={slot.key === 'nfts' ? name : name.toLowerCase()} error={slot.error} {onretry} />
	{:else if section && slot.key === 'staking'}
		<StakingBody {section} {own} />
	{:else if section && slot.key === 'nfts'}
		<NftGrid {section} {ontransfer} {picker} {onsend} />
	{:else if section}
		{#each visible as h (h.id)}
			{#if slot.key === 'lending'}
				<HoldingRow holding={h} {own} secondary={h.usd !== undefined && h.usd < 0 ? 'Borrowed' : 'Supplied'} />
			{:else}
				<HoldingRow holding={h} {own} />
			{/if}
		{/each}
		{#if rows.length > ROWS}<More label={expanded ? 'Show less' : `Show all ${rows.length}`} onclick={() => (expanded = !expanded)} />{/if}
		{#if health}
			<div class="flex h-9 items-center gap-3 border-t px-3">
				<span class="text-muted-foreground text-xs">Health</span>
				<Meter class="flex-1" value={health.used} tone={healthTone(health.used)} label="Borrowed, of what can be borrowed before liquidation" />
				<span class="tabular-nums">{health.text}</span>
			</div>
		{/if}
	{/if}
</Section>
</div>

{#if manage}
	<Tooltip controller={tooltip}>
		<TooltipContent class="tooltip">
			{#snippet children(state: TooltipContentState<string>)}{state.payload ?? ''}{/snippet}
		</TooltipContent>
	</Tooltip>
{/if}
