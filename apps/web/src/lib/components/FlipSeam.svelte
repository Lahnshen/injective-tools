<script lang="ts">
	import ArrowUpDownIcon from '$lib/icons/arrow-up-down-line.svelte'

	// The seam between a form's two tiles (pay and receive, from and to), with the button that turns the pair round cut into
	// them: its rim is the box's colour. Each press turns the arrows half a turn. Props: onclick, disabled?.
	let { onclick, disabled = false }: { onclick: () => void; disabled?: boolean } = $props()

	let turns = $state(0)
</script>

<div class="relative z-10 -my-0.5 h-0">
	<button
		type="button"
		class="bg-tile text-muted-foreground hover:bg-raised hover:text-foreground border-card focus-visible:ring-ring absolute top-1/2 left-1/2 flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-lg border-4 bg-clip-padding outline-none transition-[background-color,color,scale] duration-100 focus-visible:ring-2 focus-visible:ring-inset active:scale-95 disabled:pointer-events-none disabled:opacity-60"
		aria-label="Swap direction"
		{disabled}
		onclick={() => {
			turns++
			onclick()
		}}
	>
		<ArrowUpDownIcon class="size-4 transition-transform duration-300 ease-out" style="rotate: {turns * 180}deg" />
	</button>
</div>
