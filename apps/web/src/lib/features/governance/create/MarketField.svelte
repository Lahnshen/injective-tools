<script lang="ts">
	import type { Snippet } from 'svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'

	// One labelled input of the market forms: a muted label (with an optional InfoTip and a note on the right), a 36px
	// field with an optional unit after the value, and a hint line under it (destructive while `invalid`).
	// Props: label, bind:value, suffix? (a unit), placeholder?, info? (InfoTip text), note? (right of the label), hint?,
	// invalid?, numeric? (default true: decimal keyboard, tabular figures), oninput?, class?.
	interface Props {
		label: string
		value: string
		suffix?: string
		placeholder?: string
		info?: string
		note?: Snippet
		hint?: string
		invalid?: boolean
		numeric?: boolean
		oninput?: (value: string) => void
		class?: string
	}
	let { label, value = $bindable(''), suffix, placeholder, info, note, hint, invalid = false, numeric = true, oninput, class: className = '' }: Props = $props()

	const id = $props.id()
</script>

<div class={['flex min-w-0 flex-col gap-1.5', className]}>
	<div class="flex h-4 items-center gap-1">
		<label for={id} class="text-muted-foreground truncate text-xs">{label}</label>
		{#if info}<InfoTip text={info} label="About {label.toLowerCase()}" />{/if}
		{#if note}<span class="text-muted-foreground ml-auto shrink-0 text-xs tabular-nums">{@render note()}</span>{/if}
	</div>
	<div class="field">
		<input
			{id}
			class={numeric ? 'tabular-nums' : undefined}
			inputmode={numeric ? 'decimal' : 'text'}
			autocomplete="off"
			spellcheck="false"
			aria-invalid={invalid}
			aria-describedby={hint ? `${id}-hint` : undefined}
			{placeholder}
			bind:value
			oninput={() => oninput?.(value)}
		/>
		{#if suffix}<span class="text-muted-foreground max-w-24 shrink-0 truncate text-xs">{suffix}</span>{/if}
	</div>
	{#if hint}
		<p id="{id}-hint" class={['text-xs leading-4', invalid ? 'text-destructive' : 'text-muted-foreground']}>{hint}</p>
	{/if}
</div>
