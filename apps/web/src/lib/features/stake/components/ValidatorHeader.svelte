<script lang="ts">
	import type { Snippet } from 'svelte'
	import StackIcon from '$lib/icons/stack-line.svelte'
	import IconTile from '$lib/components/IconTile.svelte'
	import { isEarning, fmtCommission } from '../math'
	import { fmtApr } from '../state.svelte'
	import type { Validator } from '../types'
	import ValidatorBadge from './ValidatorBadge.svelte'

	// The validator a staking dialog acts on, as a tile: its name, its state when it isn't active, its commission, its APR,
	// and an action at the right (Change).
	// Props: validator, label? (muted, before the name: "From"), action? (snippet).
	let { validator, label, action }: { validator: Validator; label?: string; action?: Snippet } = $props()
</script>

<div class="tile flex min-w-0 items-center gap-3 px-3 py-2.5">
	<IconTile icon={StackIcon} />
	<div class="min-w-0 flex-1">
		<p class="flex items-center gap-1.5 leading-5">
			{#if label}<span class="text-muted-foreground shrink-0">{label}</span>{/if}
			<span class="truncate font-medium" title={validator.moniker}>{validator.moniker}</span>
			<ValidatorBadge {validator} />
		</p>
		<p class="text-muted-foreground truncate text-xs leading-4 tabular-nums">
			{#if isEarning(validator) && validator.apr !== undefined}{fmtApr(validator.apr)} APR{', '}{/if}{fmtCommission(validator.commission)} commission
		</p>
	</div>
	{@render action?.()}
</div>
