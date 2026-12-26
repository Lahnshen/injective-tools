<script lang="ts">
	import SearchIcon from '$lib/icons/search-line.svelte'
	import { cn } from '$lib/utils'
	import type { HTMLInputAttributes } from 'svelte/elements'

	// A text field that searches: an icon and the input in one box. In a list that's a Command (TokenSelect), put a
	// CommandInput in a `field` instead.
	// Props: bind:value, placeholder, label? (accessible name; default the placeholder), size? ('sm' 28px, for a title bar |
	// 'md' 32px | 'lg' 36px, for a page that is about searching; default 'md'), mono? (what's typed is an address or a hash),
	// class? (on the box: its width), and any attribute of the input (oninput, enterkeyhint, aria-invalid…).
	interface Props extends Omit<HTMLInputAttributes, 'value' | 'size' | 'class' | 'placeholder'> {
		value: string
		placeholder: string
		label?: string
		size?: 'sm' | 'md' | 'lg'
		mono?: boolean
		class?: string
	}
	let { value = $bindable(), placeholder, label = placeholder, size = 'md', mono = false, class: className = '', ...input }: Props = $props()

	const box = $derived({ sm: 'h-7 gap-1.5 px-2 text-xs', md: '', lg: 'h-9 gap-2.5 px-3' }[size])
</script>

<label class={cn('field', box, className)}>
	<SearchIcon class={['text-muted-foreground shrink-0', size === 'sm' ? 'size-3.5' : 'size-4']} aria-hidden="true" />
	<input
		type="text"
		aria-label={label}
		autocomplete="off"
		autocapitalize="off"
		spellcheck="false"
		{placeholder}
		bind:value
		{...input}
		class={mono ? 'font-mono placeholder:font-sans' : undefined}
	/>
</label>
