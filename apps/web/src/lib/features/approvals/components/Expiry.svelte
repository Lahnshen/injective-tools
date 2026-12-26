<script lang="ts">
	import Badge from '$lib/components/Badge.svelte'
	import { fmtExactTime, fmtLeft } from '$lib/dates'

	// When a grant or a fee allowance ends: "in 6d 4h", "Expired", or "Never" (a warning: it stays until revoked).
	// Props: at? (ms; none: never), now.
	let { at, now }: { at?: number; now: number } = $props()
</script>

{#if at === undefined}
	<Badge tone="warning">Never</Badge>
{:else if at <= now}
	<span title={fmtExactTime(at)}>Expired</span>
{:else}
	<span title={fmtExactTime(at)}>in {fmtLeft(at - now)}</span>
{/if}
