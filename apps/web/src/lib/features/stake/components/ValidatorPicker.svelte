<script lang="ts">
	import CheckIcon from '$lib/icons/check-line.svelte'
	import SearchIcon from '$lib/icons/search-line.svelte'
	import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@ui-sdk/svelte/command'
	import { fmtCommission } from '../math'
	import { fmtApr, stake } from '../state.svelte'

	// Choosing a validator in a dialog, as a tile: what's chosen on top, a search under it, then the active set (jailed ones
	// left out) with each one's APR. Arrow keys and Enter choose too.
	// Props: bind:value (operator address), label ("Stake with", "To"), exclude? (operator addresses not to offer),
	// onpick?(address).
	interface Props {
		value: string | undefined
		label: string
		exclude?: string[]
		onpick?: (address: string) => void
	}
	let { value = $bindable(), label, exclude, onpick }: Props = $props()

	let query = $state('')
	const chosen = $derived(stake.validators.find((v) => v.operatorAddress === value))
	const candidates = $derived.by(() => {
		const q = query.trim().toLowerCase()
		return stake.validators.filter((v) => !exclude?.includes(v.operatorAddress) && !v.jailed && (!q || v.moniker.toLowerCase().includes(q)))
	})
</script>

<Command
	bind:query
	filter={false}
	onAction={(address: string) => {
		value = address
		onpick?.(address)
	}}
	class="tile w-full max-w-none gap-0 overflow-hidden border-0 p-0 text-inherit"
>
	<p class="text-muted-foreground truncate px-3 pt-3 text-xs leading-4">
		{label}
		{#if chosen}<span class="text-foreground font-medium">{chosen.moniker}</span>{:else}a validator{/if}
	</p>
	<div class="px-3 pt-2">
		<label class="field">
			<SearchIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
			<CommandInput
				data-autofocus
				class="placeholder:text-muted-foreground h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-[13px] outline-none"
				placeholder="Search validators"
				aria-label="Search validators"
				autocomplete="off"
				spellcheck="false"
			/>
		</label>
	</div>
	<CommandEmpty class="text-muted-foreground px-3 text-center text-xs data-empty:py-4">No validator matches</CommandEmpty>
	<CommandList class="max-h-46 overflow-y-auto overscroll-contain p-1.5">
		{#each candidates as v (v.operatorAddress)}
			<CommandItem
				value={v.operatorAddress}
				aria-label={v.moniker}
				class={['data-highlighted:bg-raised/60 flex h-8 w-full items-center gap-2.5 rounded-md px-1.5 text-left outline-none', v.operatorAddress === value && 'bg-foreground/[0.06]']}
			>
				<span class="flex min-w-0 flex-1 items-center gap-1.5 text-[13px]">
					<span class="truncate">{v.moniker}</span>
					{#if v.operatorAddress === value}<CheckIcon class="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />{/if}
				</span>
				<span class={['shrink-0 text-xs tabular-nums', v.commission >= 1 ? 'text-warning' : 'text-muted-foreground']} title="{fmtCommission(v.commission)} commission">{fmtApr(v.apr)} APR</span>
			</CommandItem>
		{/each}
	</CommandList>
</Command>
