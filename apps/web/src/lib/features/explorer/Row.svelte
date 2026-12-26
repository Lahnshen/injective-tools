<script lang="ts">
	import type { Snippet } from 'svelte'

	// One row of a Details list. Props: label, children (the value).
	let { label, children }: { label: string; children: Snippet } = $props()
</script>

<dt class="text-muted-foreground truncate">{label}</dt>
<dd class="min-w-0">{@render children()}</dd>
