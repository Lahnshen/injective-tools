<script lang="ts">
	import type { Snippet } from 'svelte'
	import CheckIcon from '$lib/icons/check-line.svelte'
	import ImageIcon from '$lib/icons/image-line.svelte'

	// An NFT's square picture, as the portfolio's grid and Move wallet's list draw it. The image icon (and the name, when
	// given) is always there under the picture, which fades in over it once it has loaded: a slow picture never looks like
	// an empty grey square, and one that fails leaves the icon and the name. While NFTs are being chosen, a box in the
	// corner says whether this one is, a ring marks it, and the pictures not chosen are dimmed.
	// Props: image?, name? (under the icon), eager? (load at once; default lazy), chosen? (undefined: nothing is being
	// chosen), children? (laid over the picture: its name on hover).
	interface Props {
		image?: string
		name?: string
		eager?: boolean
		chosen?: boolean
		children?: Snippet
	}
	let { image, name, eager = false, chosen, children }: Props = $props()

	// By URL, so a picture that arrives later (its metadata was still being read) starts over.
	let loadedSrc = $state<string>()
	let brokenSrc = $state<string>()
	const loaded = $derived(!!image && loadedSrc === image)
</script>

<span class="bg-muted relative flex aspect-square w-full flex-col items-center justify-center gap-1.5 overflow-hidden rounded-sm px-1.5 text-center text-[11px] leading-3.5">
	<span class={['flex flex-col items-center gap-1.5 transition-opacity duration-150 ease-out', loaded && 'opacity-0']}>
		<ImageIcon class="text-muted-foreground size-4" aria-hidden="true" />
		{#if name}<span class="line-clamp-2 break-words">{name}</span>{/if}
	</span>
	{#if image && brokenSrc !== image}
		<img
			src={image}
			alt=""
			loading={eager ? 'eager' : 'lazy'}
			decoding="async"
			referrerpolicy="no-referrer"
			class={['absolute inset-0 size-full object-cover transition-opacity duration-150 ease-out', !loaded ? 'opacity-0' : chosen === false ? 'opacity-45' : 'opacity-100']}
			onload={() => (loadedSrc = image)}
			onerror={() => (brokenSrc = image)}
		/>
	{/if}
	{@render children?.()}
	{#if chosen !== undefined}
		<!-- Over the picture, so the ring shows on it too. -->
		<span class={['pointer-events-none absolute inset-0 rounded-sm inset-ring-2 transition-shadow duration-100', chosen ? 'inset-ring-foreground/80' : 'inset-ring-transparent']} aria-hidden="true"></span>
		<span class={['absolute top-1 left-1 flex size-4 items-center justify-center rounded-sm border', chosen ? 'bg-foreground border-foreground text-background' : 'bg-background/70 border-muted-foreground']} aria-hidden="true">
			{#if chosen}<CheckIcon class="size-3" />{/if}
		</span>
	{/if}
</span>
