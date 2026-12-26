<script lang="ts">
	import CheckIcon from '$lib/icons/check-line.svelte'
	import { Checkbox, CheckboxIndicator } from '@ui-sdk/svelte/checkbox'
	import type { Snippet } from 'svelte'

	// A checkbox and its label, which toggles it too. The box stays on the label's first line.
	// Props: bind:checked, disabled, children (the label).
	interface Props {
		checked: boolean
		disabled?: boolean
		class?: string
		children: Snippet
	}
	let { checked = $bindable(false), disabled = false, class: className, children }: Props = $props()
</script>

<label class={['flex w-fit items-start gap-2 text-xs leading-4', disabled ? 'opacity-60' : 'cursor-pointer', className]}>
	<Checkbox
		bind:checked
		{disabled}
		class="border-muted-foreground data-checked:bg-foreground data-checked:border-foreground data-checked:text-background focus-visible:ring-ring flex size-4 shrink-0 items-center justify-center rounded-sm border outline-none focus-visible:ring-2"
	>
		<CheckboxIndicator><CheckIcon class="size-3" aria-hidden="true" /></CheckboxIndicator>
	</Checkbox>
	<span class="min-w-0">{@render children()}</span>
</label>
