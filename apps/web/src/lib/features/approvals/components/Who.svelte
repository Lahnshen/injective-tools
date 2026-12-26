<script lang="ts">
	import { short } from '$lib/format'
	import { accountUrl } from '$lib/injective/config'
	import { ownName } from '../grants'
	import type { Risk } from '../risk'

	// Who holds a grant or a fee allowance: this app's own trading by name, anyone else by address (to the explorer). Under
	// it, why it's risky (high and medium only), else the address when the name stands above it.
	// Props: address, own (this app's one-click trading), risk?.
	let { address, own, risk }: { address: string; own: boolean; risk?: Risk } = $props()
</script>

<p class="truncate">
	<a href={accountUrl(address)} class="hover:underline underline-offset-2" title={address}>
		{#if own}{ownName(address)}{:else}<span class="font-mono text-xs">{short(address, 10, 6)}</span>{/if}
	</a>
</p>
{#if risk && risk.level !== 'low'}
	<p class={['truncate text-xs', risk.level === 'high' ? 'text-destructive' : 'text-warning']} title={risk.why}>{risk.why}</p>
{:else if own}
	<p class="text-muted-foreground truncate font-mono text-xs">{short(address, 10, 6)}</p>
{/if}
