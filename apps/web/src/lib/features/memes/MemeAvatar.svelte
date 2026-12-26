<script lang="ts">
	import RocketIcon from '$lib/icons/rocket-line.svelte'
	import { cn } from '$lib/utils'
	import { safeUrl } from './text'

	// A meme coin's picture in a fixed box: loaded lazily, it fades in on the muted ground once it's there; a rocket when the
	// coin has none or it doesn't load. Nothing moves when it arrives.
	// Props: image?, class? (the box: size and corners; default 'size-7 rounded-md'), imgClass? (on the picture, e.g. a
	// hover zoom), eager? (load at once: the picture at the top of a page).
	let { image, class: className = 'size-7 rounded-md', imgClass = '', eager = false }: { image?: string; class?: string; imgClass?: string; eager?: boolean } = $props()

	const src = $derived(safeUrl(image))

	// Which source loaded or failed: a new image starts unseen, without an effect that could undo a load already done.
	let loadedSrc = $state<string>()
	let failedSrc = $state<string>()
	const loaded = $derived(!!src && loadedSrc === src)
	const failed = $derived(!!src && failedSrc === src)
	// A picture from the browser's cache can be done (loaded or broken) before its handlers are attached.
	const done = (img: HTMLImageElement) => {
		if (!img.complete) return
		if (img.naturalWidth > 0) loadedSrc = img.getAttribute('src') ?? undefined
		else failedSrc = img.getAttribute('src') ?? undefined
	}
</script>

<span class={cn('bg-muted text-muted-foreground relative inline-flex shrink-0 items-center justify-center overflow-hidden', className)} aria-hidden="true">
	{#if src && !failed}
		<img
			{src}
			alt=""
			loading={eager ? 'eager' : 'lazy'}
			decoding="async"
			referrerpolicy="no-referrer"
			use:done
			class={cn('absolute inset-0 size-full object-cover transition-[opacity,scale,filter] duration-200 ease-out', loaded ? 'opacity-100' : 'opacity-0', imgClass)}
			onload={() => (loadedSrc = src)}
			onerror={() => (failedSrc = src)}
		/>
	{/if}
	{#if !src || failed}<RocketIcon class="size-1/2 max-h-8 max-w-8" />{/if}
</span>
