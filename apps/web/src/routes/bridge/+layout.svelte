<script lang="ts">
	import BridgeShell from '$lib/bridge/components/BridgeShell.svelte'
	import type { LayoutProps } from './$types'

	// The Bridge pages share one shell, which keeps the bridge form, Track and Get INJ mounted while you switch between them.
	// What each brings itself is its title.
	let { children }: LayoutProps = $props()
</script>

<BridgeShell />
{@render children()}
