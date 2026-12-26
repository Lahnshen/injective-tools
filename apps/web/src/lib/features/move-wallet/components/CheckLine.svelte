<script lang="ts">
	import type { Snippet } from 'svelte'
	import AlertIcon from '$lib/icons/alert-line.svelte'
	import CheckIcon from '$lib/icons/check-line.svelte'
	import CloseIcon from '$lib/icons/close-line.svelte'
	import { Spinner } from '$lib/components/ui/spinner'

	// One check of the new address, a line: passed, a warning, refused, or still being checked.
	let { tone, children }: { tone: 'ok' | 'warn' | 'bad' | 'busy'; children: Snippet } = $props()
</script>

<li class="flex min-h-5 items-start gap-2 text-xs leading-5">
	<span class={['flex h-5 w-4 shrink-0 items-center justify-center', tone === 'ok' ? 'text-success' : tone === 'warn' ? 'text-warning' : tone === 'bad' ? 'text-destructive' : 'text-muted-foreground']} aria-hidden="true">
		{#if tone === 'ok'}<CheckIcon class="size-3.5" />{:else if tone === 'warn'}<AlertIcon class="size-3.5" />{:else if tone === 'bad'}<CloseIcon class="size-3.5" />{:else}<Spinner class="size-3" />{/if}
	</span>
	<span class={['min-w-0', tone === 'busy' && 'text-muted-foreground']}>{@render children()}</span>
</li>
