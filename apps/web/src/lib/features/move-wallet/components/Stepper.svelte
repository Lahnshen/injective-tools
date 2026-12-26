<script lang="ts">
	// The three steps of the move, as the box's title bar: the one you're on is underlined, and the line glides to the next.
	// A step can be opened once the ones before it are done; going back is always possible.
	// Props: steps (labels), step (0-based, the one shown), reach (the furthest one that may be opened), onpick(i).
	let { steps, step, reach, onpick }: { steps: string[]; step: number; reach: number; onpick: (i: number) => void } = $props()
</script>

<nav class="relative grid h-9 border-b" style:grid-template-columns="repeat({steps.length}, minmax(0, 1fr))" aria-label="Steps">
	{#each steps as label, i (label)}
		<button
			type="button"
			class={[
				'focus-visible:ring-ring flex min-w-0 items-center gap-2 px-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset',
				i === step ? 'font-medium' : i <= reach ? 'text-muted-foreground hover:text-foreground' : 'text-muted-foreground/50 cursor-default',
			]}
			disabled={i > reach}
			aria-current={i === step ? 'step' : undefined}
			onclick={() => onpick(i)}
		>
			<span class={['flex size-4.5 shrink-0 items-center justify-center rounded-full text-[11px] tabular-nums transition-colors duration-150', i < step ? 'bg-foreground/15 text-foreground' : i === step ? 'bg-foreground text-background' : 'inset-ring inset-ring-input']}>{i + 1}</span>
			<span class="truncate">{label}</span>
		</button>
	{/each}
	<span
		class="bg-foreground absolute bottom-[-1px] left-0 h-[1.5px] transition-transform duration-200 ease-out motion-reduce:transition-none"
		style:width="{100 / steps.length}%"
		style:transform="translateX({step * 100}%)"
		aria-hidden="true"
	></span>
</nav>
