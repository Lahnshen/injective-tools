<script lang="ts">
	import { Button } from '$lib/components/ui/button'
	import { cn } from '$lib/utils'

	// What stands in for something that didn't load: "Couldn’t load your orders." and Retry, on one line. The reason is its
	// tooltip.
	// Props: what ("your orders", "the markets"), error? (why), busy? (a retry is running), onretry, class?.
	interface Props {
		what: string
		error?: string
		busy?: boolean
		onretry: () => void
		class?: string
	}
	let { what, error, busy = false, onretry, class: className = '' }: Props = $props()
</script>

<div class={cn('text-muted-foreground flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5', className)} role="status">
	<span class="min-w-0" title={error || undefined}>Couldn’t load {what}.</span>
	<Button variant="outline" size="xs" disabled={busy} onclick={onretry}>Retry</Button>
</div>
