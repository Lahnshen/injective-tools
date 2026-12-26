<script lang="ts">
	// Proposal text (Markdown, with the few HTML tags proposals use) rendered from markdown.ts's token tree with Svelte
	// elements, never {@html}: nothing in a proposal can inject HTML. Links open in a new tab; images show as links to
	// them and are never loaded; a link whose text names another site is followed by the host it goes to. Headings start at h3 (the page has its title and the cards' titles above them).
	// Props: text (Markdown), class? (on the wrapper).
	import { cn } from '$lib/utils'
	import { parseMarkdown, type Align, type Block, type Inline } from '../markdown'

	let { text, class: className = '' }: { text: string; class?: string } = $props()

	const blocks = $derived(parseMarkdown(text))

	const HEADING_SIZE = ['', 'text-[15px]', 'text-[14px]', 'text-[13px]', 'text-[13px]', 'text-[13px]', 'text-[13px]']
	const ALIGN: Record<string, string> = { left: 'text-left', center: 'text-center', right: 'text-right' }
	const alignOf = (a: Align) => ALIGN[a ?? 'left']
	const LINK = 'underline decoration-foreground/30 underline-offset-2 hover:decoration-foreground [overflow-wrap:anywhere]'
	const REL = 'noopener noreferrer nofollow'
</script>

{#snippet inlines(nodes: Inline[])}
	{#each nodes as node, i (i)}{#if node.t === 'text'}{node.text}{:else if node.t === 'br'}<br />{:else if node.t === 'strong'}<strong class="font-semibold"
				>{@render inlines(node.children)}</strong
			>{:else if node.t === 'em'}<em>{@render inlines(node.children)}</em>{:else if node.t === 'u'}<u class="underline-offset-2"
				>{@render inlines(node.children)}</u
			>{:else if node.t === 'del'}<del>{@render inlines(node.children)}</del>{:else if node.t === 'code'}<code
				class="bg-muted rounded-sm px-1 py-px font-mono text-[12px] [overflow-wrap:anywhere]">{node.text}</code
			>{:else if node.t === 'link'}<a href={node.href} target="_blank" rel={REL} class={LINK}>{@render inlines(node.children)}</a
			>{#if node.host}<span class="text-muted-foreground"> ({node.host})</span>{/if}{:else if node.t === 'image' && node.href}<a href={node.href} target="_blank" rel={REL} class={LINK}>Image: {node.alt || 'untitled'}</a
			>{:else if node.t === 'image'}<span class="text-muted-foreground">Image: {node.alt || 'untitled'}</span>{/if}{/each}
{/snippet}

{#snippet blocksOf(list: Block[])}
	{#each list as block, i (i)}
		{#if block.t === 'paragraph'}
			<p>{@render inlines(block.children)}</p>
		{:else if block.t === 'heading'}
			<svelte:element
				this={`h${Math.min(6, block.level + 2)}`}
				class={['leading-5 font-semibold [&:not(:first-child)]:mt-1.5', HEADING_SIZE[block.level]]}
			>
				{@render inlines(block.children)}
			</svelte:element>
		{:else if block.t === 'list'}
			<svelte:element
				this={block.ordered ? 'ol' : 'ul'}
				start={block.ordered && block.start !== 1 ? block.start : undefined}
				class={['marker:text-muted-foreground space-y-1 pl-5', block.ordered ? 'list-decimal' : 'list-disc [&_ul]:list-[circle]']}
			>
				{#each block.items as item, j (j)}
					<li class="space-y-1 pl-0.5">{@render blocksOf(item)}</li>
				{/each}
			</svelte:element>
		{:else if block.t === 'quote'}
			<blockquote class="text-muted-foreground flex flex-col gap-2 border-l-2 pl-3">{@render blocksOf(block.children)}</blockquote>
		{:else if block.t === 'code'}
			<pre class="bg-muted/60 overflow-x-auto rounded-md p-2.5 font-mono text-[11px] leading-4"><code>{block.text}</code></pre>
		{:else if block.t === 'hr'}
			<hr class="my-1" />
		{:else}
			<div class="overflow-x-auto rounded-md border">
				<table class="w-full border-collapse text-xs leading-4">
					<thead>
						<tr class="bg-muted/40 border-b">
							{#each block.head as cell, c (c)}
								<th class={['text-muted-foreground h-8 px-2.5 font-medium whitespace-nowrap', alignOf(block.align[c])]}>{@render inlines(cell)}</th>
							{/each}
						</tr>
					</thead>
					<tbody>
						{#each block.rows as row, r (r)}
							<tr class="border-b last:border-0">
								{#each row as cell, c (c)}
									<td class={['px-2.5 py-1.5 align-top', alignOf(block.align[c])]}>{@render inlines(cell)}</td>
								{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	{/each}
{/snippet}

<div class={cn('flex min-w-0 flex-col gap-2.5 text-[13px] leading-5 break-words', className)}>
	{@render blocksOf(blocks)}
</div>
