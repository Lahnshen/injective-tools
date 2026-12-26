<script lang="ts">
	import ConnectPrompt from '$lib/components/ConnectPrompt.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import More from '$lib/components/More.svelte'
	import Section from '$lib/components/Section.svelte'
	import { Button } from '$lib/components/ui/button'
	import CoinIcon from '$lib/icons/copper-coin-line.svelte'
	import { resolveTokens } from '$lib/tokens/tokens.svelte'
	import { connected } from '$lib/wallet/wallet.svelte'
	import type { MadeToken } from '../chain'
	import ManageModal, { type Action } from './ManageModal.svelte'
	import TokenRow from './TokenRow.svelte'

	// Yours: the tokens this account made, and what it can do with those it still controls. Each row reads its token
	// itself, so a long list costs only the rows shown (25 at a time).
	// Props: created (the denoms; undefined while they load), error, loading, onretry(), oncreate() (to the Create tab).
	interface Props {
		created: string[] | undefined
		error: string
		loading: boolean
		onretry: () => void
		oncreate: () => void
	}
	let { created, error, loading, onretry, oncreate }: Props = $props()

	const PAGE = 25
	let shown = $state(PAGE)
	const rows = $derived((created ?? []).slice(0, shown))

	// The app's token list learns these tokens (their symbols and decimals), so the amount fields and balances show them.
	$effect(() => {
		if (rows.length) resolveTokens(rows).catch(() => {})
	})

	let open = $state(false)
	let current = $state<{ action: Action; token: MadeToken; reread: () => void }>()
	function onaction(action: Action, token: MadeToken, reread: () => void) {
		current = { action, token, reread }
		open = true
	}
</script>

{#if !connected()}
	<div class="surface"><ConnectPrompt what="see the tokens you made" /></div>
{:else if created === undefined && error}
	<div class="surface"><LoadError what="your tokens" {error} busy={loading} onretry={onretry} /></div>
{:else if created === undefined}
	<Section title="Your tokens">
		<div aria-busy="true" aria-label="Loading your tokens">
			{#each { length: 3 }, i (i)}
				<div class="flex h-12 items-center gap-2.5 border-b px-3 last:border-b-0">
					<span class="skeleton size-6 rounded-full"></span>
					<span class="flex flex-col gap-1"><span class="skeleton h-3 w-16 rounded"></span><span class="skeleton h-2.5 w-24 rounded"></span></span>
				</div>
			{/each}
		</div>
	</Section>
{:else if !created.length}
	<div class="surface">
		<EmptyState title="No tokens yet" icon={CoinIcon}>
			{#snippet action()}<Button variant="outline" size="sm" onclick={oncreate}>Create one</Button>{/snippet}
		</EmptyState>
	</div>
{:else}
	<Section title="Your tokens" count={created.length}>
		<table class="w-full table-fixed text-left">
			<thead class="text-muted-foreground text-xs">
				<tr class="h-8 border-b">
					<th class="px-3 font-normal">Token</th>
					<th class="w-40 px-3 text-right font-normal">Supply</th>
					<th class="w-36 px-3 font-normal max-sm:hidden">Controlled by</th>
					<th class="w-36 pr-3 font-normal max-sm:w-12"><span class="sr-only">Actions</span></th>
				</tr>
			</thead>
			<tbody>
				{#each rows as denom (denom)}
					<TokenRow {denom} {onaction} />
				{/each}
			</tbody>
		</table>
		{#if created.length > shown}
			<More label="Show more" onclick={() => (shown += PAGE)} />
		{/if}
	</Section>
{/if}

{#if current}
	<ManageModal bind:open action={current.action} token={current.token} ondone={current.reread} />
{/if}
