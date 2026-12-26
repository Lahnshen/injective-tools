<script lang="ts" module>
	import ArrowDownUpIcon from '$lib/icons/arrow-up-down-line.svelte'
	import ArrowLeftRightIcon from '$lib/icons/arrow-left-right-line.svelte'
	import InfoIcon from '$lib/icons/information-line.svelte'
	import PackageIcon from '$lib/icons/inbox-archive-line.svelte'
	import PackageOpenIcon from '$lib/icons/inbox-unarchive-line.svelte'
	import RepeatIcon from '$lib/icons/swap-line.svelte'
	import SendIcon from '$lib/icons/send-plane-line.svelte'
	import type { ActionKind } from '../actions'

	const ACTIONS: Record<ActionKind, { label: string; icon: typeof SendIcon }> = {
		send: { label: 'Send', icon: SendIcon },
		wrap: { label: 'Wrap to wINJ', icon: PackageIcon },
		unwrap: { label: 'Unwrap to INJ', icon: PackageOpenIcon },
		toBank: { label: 'Convert to bank', icon: ArrowDownUpIcon },
		toCw20: { label: 'Convert to CW20', icon: ArrowDownUpIcon },
		erc20: { label: 'ERC-20 info', icon: InfoIcon },
	}
</script>

<script lang="ts">
	import EllipsisIcon from '$lib/icons/more-fill.svelte'
	import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@ui-sdk/svelte/menu'
	import { TooltipTrigger, type TooltipController } from '@ui-sdk/svelte/tooltip'
	import { USDC_DENOM } from '$lib/features/rfq/config'
	import { accountUrl, INJ_DENOM } from '$lib/injective/config'
	import CompassIcon from '$lib/icons/compass-3-line.svelte'
	import { tokenOf } from '$lib/tokens/tokens.svelte'
	import { cn } from '$lib/utils'
	import { actionsFor } from '../actions'
	import { ICON_BUTTON as iconButton } from './actionStyles'

	// A wallet token's actions. Wider than a phone: three fixed slots, Swap, Send, then a "More" menu with the rest (Bridge,
	// Wrap/Unwrap, CW20 ⇄ bank, ERC-20 info: actionsFor; the token's contract in the explorer); a missing action keeps its slot,
	// so icons line up row to row. A phone: one "⋯" menu with everything.
	// Props: denom, symbol (for accessible names), tooltip (one shared tooltip for the table), onaction(kind).
	interface Props {
		denom: string
		symbol: string
		tooltip: TooltipController<string>
		onaction: (kind: ActionKind) => void
	}
	let { denom, symbol, tooltip, onaction }: Props = $props()

	const kinds = $derived(actionsFor(denom))
	const send = $derived(kinds.includes('send'))
	const rest = $derived(kinds.filter((k) => k !== 'send'))
	/** The bridge's fromToken for this token: INJ, USDC (Injective's native USDC), else its ERC-20 address; none without one. */
	const bridgeToken = $derived(
		denom === INJ_DENOM ? 'INJ'
		: denom.toLowerCase() === USDC_DENOM.toLowerCase() ? 'USDC'
		: tokenOf(denom).erc20,
	)
	const swap = $derived({ label: 'Swap', href: `/swap?from=${encodeURIComponent(denom)}`, icon: RepeatIcon })
	const bridge = $derived(bridgeToken ? { label: 'Bridge', href: `/bridge?from=injective&fromToken=${bridgeToken}`, icon: ArrowLeftRightIcon } : undefined)
	/** A token that is a contract (CW20, ERC-20) has a page in the explorer. */
	const contract = $derived(tokenOf(denom).cw20 ?? tokenOf(denom).erc20)
	const explorer = $derived(contract ? { label: 'View in explorer', href: accountUrl(contract), icon: CompassIcon } : undefined)

	const menu = 'overlay w-48 p-1'
	const item = 'h-8 min-h-0 gap-2 rounded-md px-2 text-[13px] data-highlighted:bg-muted'
</script>

{#snippet actionButton(kind: ActionKind)}
	{@const a = ACTIONS[kind]}
	<TooltipTrigger controller={tooltip} payload={a.label} aria-label="{a.label}: {symbol}" class={iconButton} onclick={() => onaction(kind)}>
		<a.icon class="size-3.5" aria-hidden="true" />
	</TooltipTrigger>
{/snippet}

{#snippet linkButton(l: { label: string; href: string; icon: typeof SendIcon })}
	<TooltipTrigger controller={tooltip} payload={l.label} aria-label="{l.label}: {symbol}">
		{#snippet render({ props })}
			<a {...props} href={l.href} class={cn(props.class as string, iconButton)}><l.icon class="size-3.5" aria-hidden="true" /></a>
		{/snippet}
	</TooltipTrigger>
{/snippet}

{#snippet slot()}<span class="invisible size-7 shrink-0" aria-hidden="true"></span>{/snippet}

{#snippet menuItems(kinds: ActionKind[])}
	{#each kinds as kind (kind)}
		{@const a = ACTIONS[kind]}
		<MenuItem class={item} onSelect={() => onaction(kind)}><a.icon class="size-3.5" aria-hidden="true" />{a.label}</MenuItem>
	{/each}
{/snippet}

{#snippet menuLink(l: { label: string; href: string; icon: typeof SendIcon })}
	<MenuItem class={item}>
		{#snippet render({ props })}
			<a {...props} href={l.href} class={cn(props.class as string, 'text-foreground no-underline')}><l.icon class="size-3.5" aria-hidden="true" />{l.label}</a>
		{/snippet}
	</MenuItem>
{/snippet}

<!-- Wider than a phone: Swap, Send, More (Bridge and the rest). -mr-1.5: the last icon ends where the row does, not its button. -->
<div class="-mr-1.5 hidden items-center justify-end gap-0.5 sm:flex">
	{@render linkButton(swap)}
	{#if send}{@render actionButton('send')}{:else}{@render slot()}{/if}
	{#if bridge || rest.length || explorer}
		<Menu>
			<TooltipTrigger controller={tooltip} payload="More" aria-label="More actions: {symbol}">
				{#snippet render({ props })}
					<MenuTrigger {...props} class={cn(props.class as string, iconButton)}><EllipsisIcon class="size-3.5" aria-hidden="true" /></MenuTrigger>
				{/snippet}
			</TooltipTrigger>
			<MenuContent side="bottom" align="end" sideOffset={4} class={menu}>
				{#if bridge}{@render menuLink(bridge)}{/if}
				{@render menuItems(rest)}
				{#if explorer}{@render menuLink(explorer)}{/if}
			</MenuContent>
		</Menu>
	{:else}
		{@render slot()}
	{/if}
</div>

<!-- A phone: one menu. -->
<div class="-mr-1.5 flex justify-end sm:hidden">
	<Menu>
		<MenuTrigger aria-label="Actions for {symbol}" class={iconButton}>
			<EllipsisIcon class="size-4" aria-hidden="true" />
		</MenuTrigger>
		<MenuContent side="bottom" align="end" sideOffset={4} class={menu}>
			{@render menuLink(swap)}
			{#if send}{@render menuItems(['send'])}{/if}
			{#if bridge}{@render menuLink(bridge)}{/if}
			{#if rest.length || explorer}<MenuSeparator class="bg-border mx-1 my-1 h-px" />{/if}
			{@render menuItems(rest)}
			{#if explorer}{@render menuLink(explorer)}{/if}
		</MenuContent>
	</Menu>
</div>
