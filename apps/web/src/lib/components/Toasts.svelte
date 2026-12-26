<script lang="ts">
	import ArrowUpRightIcon from '$lib/icons/arrow-right-up-line.svelte'
	import AlertIcon from '$lib/icons/alert-line.svelte'
	import CheckIcon from '$lib/icons/check-line.svelte'
	import InfoIcon from '$lib/icons/information-line.svelte'
	import XIcon from '$lib/icons/close-line.svelte'
	import { Spinner } from '$lib/components/ui/spinner'
	import { dismiss, toasts } from '$lib/stores/toasts.svelte'
</script>

<!-- Icon, title and close button share the first 20px line; the link sits beside the title, or wraps under a long one. -->
<div class="pointer-events-none fixed right-4 bottom-4 z-50 flex w-88 flex-col gap-2 max-sm:inset-x-3 max-sm:bottom-3 max-sm:w-auto" aria-live="polite">
	{#each toasts as t (t.id)}
		<div class="overlay appear pointer-events-auto flex items-start gap-2.5 py-3 pr-2.5 pl-3">
			<span class={['flex h-5 w-4 shrink-0 items-center justify-center', t.kind === 'success' ? 'text-success' : t.kind === 'error' ? 'text-destructive' : 'text-muted-foreground']}>
				{#if t.kind === 'success'}<CheckIcon class="size-4" />{:else if t.kind === 'error'}<AlertIcon class="size-4" />{:else if t.kind === 'pending'}<Spinner class="size-3.5" />{:else}<InfoIcon class="size-4" />{/if}
			</span>
			<div class="min-w-0 flex-1">
				<p class="flex flex-wrap items-baseline gap-x-2 leading-5">
					<span class="font-medium break-words">{t.title}</span>
					{#if t.href}
						<a class="text-muted-foreground hover:text-foreground inline-flex items-center gap-0.5 text-xs" href={t.href} target="_blank" rel="noreferrer">
							{t.linkLabel ?? 'View transaction'}<ArrowUpRightIcon class="size-3" aria-hidden="true" />
						</a>
					{/if}
				</p>
				{#if t.body}<p class="text-muted-foreground text-xs leading-4 break-words">{t.body}</p>{/if}
			</div>
			<button
				class="text-muted-foreground hover:text-foreground hover:bg-foreground/[0.05] flex size-5 shrink-0 items-center justify-center rounded-sm transition-colors"
				aria-label="Dismiss"
				onclick={() => dismiss(t.id)}
			>
				<XIcon class="size-3.5" aria-hidden="true" />
			</button>
		</div>
	{/each}
</div>
