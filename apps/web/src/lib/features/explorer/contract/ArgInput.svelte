<script lang="ts">
	import type { AbiParameter } from 'viem'
	import { canonicalType, isJsonType, placeholderOf } from './abi'

	// One typed input of a contract function: its name and type above a field (true and false to pick from for a bool), the
	// reason below when the text isn't valid for the type. Arrays and tuples are typed as JSON.
	// Props: param, bind:text, error? (shown under the field), id (for the label), disabled? (locked while a write is
	// reviewed), onsubmit? (Enter in the field).
	interface Props {
		param: AbiParameter
		text: string
		error?: string
		id: string
		disabled?: boolean
		onsubmit?: () => void
	}
	let { param, text = $bindable(), error, id, disabled = false, onsubmit }: Props = $props()

	const type = $derived(canonicalType(param))
	const CHOICE = 'h-6 rounded-sm px-2 text-xs'
</script>

<div class="flex max-w-lg min-w-0 flex-col gap-1">
	<label for={id} class="flex min-w-0 items-baseline gap-1.5 text-xs">
		<span class="truncate">{param.name || 'unnamed'}</span>
		<span class="text-muted-foreground truncate font-mono text-[11px]" title={type}>{type}</span>
	</label>
	{#if param.type === 'bool'}
		<div {id} role="group" aria-label={param.name || 'bool'} class="flex gap-1">
			{#each ['true', 'false'] as option (option)}
				<button
					type="button"
					{disabled}
					aria-pressed={text === option}
					class={[CHOICE, text === option ? 'bg-foreground/10 text-foreground' : 'bg-muted/80 text-muted-foreground hover:text-foreground']}
					onclick={() => (text = option)}>{option}</button
				>
			{/each}
		</div>
	{:else}
		<input
			{id}
			class={['field h-8 text-xs disabled:opacity-60', param.type !== 'string' && 'font-mono']}
			{disabled}
			placeholder={placeholderOf(param)}
			autocomplete="off"
			autocapitalize="off"
			spellcheck="false"
			aria-invalid={!!error}
			title={isJsonType(param) ? 'JSON: [a, b, …]; quote large numbers' : undefined}
			bind:value={text}
			onkeydown={(e) => e.key === 'Enter' && onsubmit?.()}
		/>
	{/if}
	{#if error}<span class="text-destructive text-xs">{error}</span>{/if}
</div>
