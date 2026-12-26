<script lang="ts">
	import InfoTip from '$lib/components/InfoTip.svelte'
	import type { Row } from '../forms'
	import CopyButton from './CopyButton.svelte'

	// Forms of one thing, a line each: the label, the value (mono unless it's words), and its copy button. A long value
	// wraps rather than cut off, so all of it can be read and checked.
	let { rows }: { rows: Row[] } = $props()
</script>

{#each rows as row (row.label)}
	<div class="flex min-h-9 items-start gap-3 border-b py-1 pr-1.5 pl-3 last:border-b-0">
		<span class="text-muted-foreground flex w-36 shrink-0 items-center gap-1 py-1 text-xs leading-5 max-sm:w-24">
			<span class="truncate">{row.label}</span>
			{#if row.info}<InfoTip text={row.info} />{/if}
		</span>
		<span class={['min-w-0 flex-1 py-1 leading-5 [overflow-wrap:anywhere]', row.plain ? 'text-[13px]' : 'font-mono text-xs', row.label === 'JSON' && 'whitespace-pre-wrap']}>{row.value}</span>
		<CopyButton text={row.value} label={row.label} />
	</div>
{/each}
