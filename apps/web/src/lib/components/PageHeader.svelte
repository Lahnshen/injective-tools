<script lang="ts">
	import ArrowLeftIcon from '$lib/icons/arrow-left-line.svelte'
	import { pageBar, wide, type PageBar } from '$lib/page-bar.svelte'

	// A page's title, with what the page offers on the right. It goes in the bar at the top of the window, whose line runs on
	// from the one under the app's name; on a phone it's a line above the page.
	// Props: title (short: the bar is one line. A long one, like a proposal's, is an <h2> on the page itself), subtitle? (text or
	// snippet, only for something the title doesn't say: whose service this is, an account's addresses), back? (the page this
	// one belongs to, before the title), lead? (snippet before the title: a coin's picture, at most 24px), actions? (snippet:
	// small controls, at most 28px tall).
	let { title, subtitle, back, lead, actions }: PageBar = $props()

	$effect.pre(() => {
		const own: PageBar = {
			get title() {
				return title
			},
			get subtitle() {
				return subtitle
			},
			get back() {
				return back
			},
			get lead() {
				return lead
			},
			get actions() {
				return actions
			},
		}
		pageBar.take(own)
		return () => pageBar.leave(own)
	})
</script>

{#if !wide.current}
	<div class="mb-3 flex min-h-7 flex-wrap items-center justify-between gap-x-4 gap-y-2">
		<div class="flex min-w-0 flex-1 basis-48 items-center gap-2">
			{#if back}
				<a href={back.href} class="text-muted-foreground hover:text-foreground -ml-1.5 flex size-7 shrink-0 items-center justify-center rounded-md" aria-label={back.label}>
					<ArrowLeftIcon class="size-4" aria-hidden="true" />
				</a>
			{/if}
			{@render lead?.()}
			<div class="flex min-w-0 items-baseline gap-2">
				<h1 class="min-w-0 text-[15px] leading-6 font-medium break-words">{title}</h1>
				{#if typeof subtitle === 'string'}<p class="text-muted-foreground shrink-0 text-xs">{subtitle}</p>{/if}
			</div>
			{#if typeof subtitle !== 'string'}{@render subtitle?.()}{/if}
		</div>
		{#if actions}<div class="flex max-w-full shrink-0 items-center gap-2 has-[form]:w-full">{@render actions()}</div>{/if}
	</div>
{/if}
