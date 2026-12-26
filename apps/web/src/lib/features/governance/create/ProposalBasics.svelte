<script lang="ts">
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import Markdown from '../components/Markdown.svelte'
	import { chainLength, DESCRIPTION_MAX, TITLE_MAX } from './basics'

	// A proposal's title and description: a title input and a Markdown description with Write / Preview. The counters
	// show the chain's limits (basics.ts) and turn red past them; basicsProblem() in basics.ts gives the form's disabled
	// reason. No box of its own: it goes at the top of the form's card.
	// Props: bind:title, bind:description (Markdown).
	let { title = $bindable(''), description = $bindable('') }: { title: string; description: string } = $props()

	const id = $props.id()
	let view = $state('write')
	const preview = $derived(view === 'preview')
	const titleLength = $derived(chainLength(title))
	const descriptionLength = $derived(chainLength(description))
</script>

{#snippet counter(length: number, max: number)}
	<span class={['text-xs tabular-nums', length > max ? 'text-destructive' : 'text-muted-foreground']}>
		{length.toLocaleString('en-US')}/{max.toLocaleString('en-US')}
	</span>
{/snippet}

<div class="flex flex-col gap-3">
	<div class="flex flex-col gap-1.5">
		<div class="flex h-4 items-center justify-between gap-3">
			<label for="{id}-title" class="text-muted-foreground text-xs">Title</label>
			{@render counter(titleLength, TITLE_MAX)}
		</div>
		<input
			id="{id}-title"
			class="field"
			placeholder="Short and specific"
			autocomplete="off"
			aria-invalid={titleLength > TITLE_MAX}
			bind:value={title}
		/>
	</div>

	<div class="flex flex-col gap-1.5">
		<div class="flex h-7 items-center justify-between gap-3">
			<label for="{id}-description" class="text-muted-foreground text-xs">Description</label>
			<div class="flex items-center gap-2">
				{@render counter(descriptionLength, DESCRIPTION_MAX)}
				<SegmentedTabs
					size="sm"
					label="Description view"
					bind:value={view}
					options={[
						{ value: 'write', label: 'Write' },
						{ value: 'preview', label: 'Preview' },
					]}
				/>
			</div>
		</div>
		{#if preview}
			<div class="tile min-h-48 min-w-0 px-3 py-2 break-words">
				{#if description.trim()}
					<Markdown text={description} />
				{:else}
					<p class="text-muted-foreground">Nothing to preview</p>
				{/if}
			</div>
		{:else}
			<!-- Grows with the text where the browser supports field-sizing; the handle resizes it elsewhere. -->
			<textarea
				id="{id}-description"
				class="field field-sizing-content h-auto max-h-[60vh] min-h-48 resize-y py-2 leading-5"
				placeholder="What should change and why. Markdown works."
				aria-invalid={descriptionLength > DESCRIPTION_MAX}
				bind:value={description}
			></textarea>
		{/if}
	</div>
</div>
