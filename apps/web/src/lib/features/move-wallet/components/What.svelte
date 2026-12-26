<script lang="ts">
	import type { SvelteSet } from 'svelte/reactivity'
	import Check from '$lib/components/Check.svelte'
	import IconTile from '$lib/components/IconTile.svelte'
	import InfoTip from '$lib/components/InfoTip.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import { Button } from '$lib/components/ui/button'
	import ShieldIcon from '$lib/icons/shield-check-line.svelte'
	import { safeImage } from '$lib/features/nfts/api'
	import NftThumb from '$lib/features/nfts/NftThumb.svelte'
	import { fmtRaw, fmtSmall, fmtUsd, toHuman } from '$lib/format'
	import { INJ_DENOM } from '$lib/injective/config'
	import { GAS_RESERVE } from '$lib/injective/gas'
	import type { Resource } from '$lib/resource.svelte'
	import { balances, refreshBalances } from '$lib/stores/balances.svelte'
	import { tokenOf, usdValue } from '$lib/tokens/tokens.svelte'
	import { unlisted, type Movable } from '../holdings'
	import type { StuckResult } from '../stuck'

	// Step 2: everything the wallet holds, all chosen (but unlisted tokens), in groups with a checkbox each: tokens, NFTs,
	// then what can't be moved, greyed, with why and where to deal with it.
	interface Props {
		tokens: Movable[]
		tokensReady: boolean
		/** Tokens that couldn't be read ("your CW20 tokens"), '' when all were. */
		unread: string
		nfts: Movable[]
		nftData: Resource<unknown>
		stuck: Resource<StuckResult>
		chosen: SvelteSet<string>
		/** What the chosen tokens are worth, in USD. */
		worth: number
		moveAll: boolean
		summary: string
		oncontinue: () => void
	}
	let { tokens, tokensReady, unread, nfts, nftData, stuck, chosen, worth, moveAll = $bindable(), summary, oncontinue }: Props = $props()

	const movable = (rows: Movable[]) => rows.filter((r) => !r.blocked)
	const allOn = (rows: Movable[]) => movable(rows).length > 0 && movable(rows).every((r) => chosen.has(r.key))
	const setAll = (rows: Movable[], on: boolean) => movable(rows).forEach((r) => (on ? chosen.add(r.key) : chosen.delete(r.key)))
	const toggle = (key: string, on: boolean) => (on ? chosen.add(key) : chosen.delete(key))

	const count = $derived([...tokens, ...nfts].filter((r) => !r.blocked && chosen.has(r.key)).length)

	const amountOf = (r: Movable) => {
		const t = tokenOf(r.denom!)
		const human = toHuman(r.amount, t.decimals)
		return Number(human) < 0.01 ? fmtSmall(human) : fmtRaw(r.amount, t.decimals)
	}
	const head = 'bg-band flex h-9 items-center justify-between gap-3 border-b px-3'
</script>

<!-- Tokens -->
<div class={head}>
	<Check bind:checked={() => allOn(tokens), (on) => setAll(tokens, on)} disabled={!movable(tokens).length}>
		<span class="text-[13px] font-medium">Tokens</span>
		<span class="text-muted-foreground text-[13px] tabular-nums">{tokensReady ? movable(tokens).length : ''}</span>
	</Check>
	<span class="text-muted-foreground text-xs tabular-nums">{worth ? fmtUsd(worth) : ''}</span>
</div>
{#if !tokensReady && !unread}
	{#each { length: 3 }, i (i)}<div class="flex h-11 items-center border-b px-3"><span class="skeleton block h-4 w-full rounded-md"></span></div>{/each}
{:else if tokens.length}
	{#each tokens as r (r.key)}
		{@const usd = r.denom ? usdValue(r.denom, r.amount) : undefined}
		<!-- The whole row toggles it (the checkbox is what the keyboard reaches). -->
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
		<div
			class={['flex min-h-11 items-center gap-3 border-b px-3 py-1.5', r.blocked ? 'opacity-55' : 'hover:bg-foreground/[0.04] cursor-pointer']}
			onclick={(e) => !r.blocked && !(e.target as Element).closest('label') && toggle(r.key, !chosen.has(r.key))}
		>
			<Check bind:checked={() => !r.blocked && chosen.has(r.key), (on) => toggle(r.key, on)} disabled={!!r.blocked}><span class="sr-only">{r.label}</span></Check>
			<TokenIcon token={r.denom!} size="md" />
			<span class="min-w-0 flex-1 leading-4">
				<span class="block truncate font-medium">{r.label}</span>
				<span class="text-muted-foreground block truncate text-xs">
					{#if r.blocked}{r.blocked}
					{:else if r.denom === INJ_DENOM}{moveAll ? 'All of it but the last fee' : `${toHuman(GAS_RESERVE, 18)} INJ stays for fees`}
					{:else if unlisted(tokenOf(r.denom!))}Unlisted, probably airdropped
					{:else if r.move.kind === 'cw20'}CW20
					{:else if r.move.kind === 'erc20'}ERC-20
					{:else}{r.sub ?? ''}{/if}
				</span>
			</span>
			<span class="shrink-0 text-right leading-4 tabular-nums">
				<span class="block" title={toHuman(r.amount, tokenOf(r.denom!).decimals)}>{amountOf(r)}</span>
				<span class="text-muted-foreground block text-xs">{usd === undefined ? '' : fmtUsd(usd)}</span>
			</span>
		</div>
	{/each}
	<div class="flex h-9 items-center border-b px-3">
		<Check bind:checked={moveAll} disabled={!chosen.has(`t:${INJ_DENOM}`)}>Move all INJ</Check>
		<InfoTip text="Leaves only dust: the next transaction from this wallet would need INJ sent to it first." class="ml-1" />
	</div>
{:else if !unread}
	<p class="text-muted-foreground flex h-9 items-center border-b px-3 text-xs">No tokens</p>
{/if}
{#if unread}
	<LoadError what={unread} error={balances.error} busy={balances.loading} onretry={refreshBalances} class="border-b" />
{/if}

<!-- NFTs -->
{#if nfts.length || nftData.error || nftData.loading}
	<div class={head}>
		<Check bind:checked={() => allOn(nfts), (on) => setAll(nfts, on)} disabled={!movable(nfts).length}>
			<span class="text-[13px] font-medium">NFTs</span>
			<span class="text-muted-foreground text-[13px] tabular-nums">{nfts.length || ''}</span>
		</Check>
	</div>
	{#if nfts.length}
		<div class="@container border-b p-3">
			<ul class="grid grid-cols-4 gap-2 @sm:grid-cols-6 @xl:grid-cols-8">
				{#each nfts as r (r.key)}
					{@const on = !r.blocked && chosen.has(r.key)}
					<li>
						<button
							type="button"
							class={['group focus-visible:ring-ring relative block w-full rounded-sm text-left outline-none focus-visible:ring-2', r.blocked && 'cursor-not-allowed opacity-50']}
							aria-pressed={on}
							disabled={!!r.blocked}
							title={r.blocked ?? `${r.label}, ${r.sub}`}
							onclick={() => toggle(r.key, !on)}
						>
							<NftThumb image={safeImage(r.image)} chosen={on} />
							<span class="text-muted-foreground mt-1 block truncate text-xs leading-4">{r.blocked ? 'Can’t be moved' : r.label}</span>
						</button>
					</li>
				{/each}
			</ul>
		</div>
	{:else if nftData.error}
		<LoadError what="your NFTs" error={nftData.error} busy={nftData.loading} onretry={nftData.refresh} class="border-b" />
	{:else}
		<div class="grid grid-cols-6 gap-2 border-b p-3">{#each { length: 6 }, i (i)}<span class="skeleton block aspect-square rounded-sm"></span>{/each}</div>
	{/if}
{/if}

<!-- What stays -->
<div class={head}>
	<span class="flex items-center gap-1 font-medium">Stays here <InfoTip text="A move sends what the wallet holds. What’s staked, lent or in a position belongs to this address until it’s back in the wallet." /></span>
</div>
{#if stuck.value}
	{#each stuck.value.rows as s (s.key)}
		<div class="flex min-h-11 items-center gap-3 border-b px-3 py-1.5">
			{#if s.denom}<TokenIcon token={s.denom} size="md" class="opacity-60 grayscale" />{/if}
			<span class="min-w-0 flex-1 leading-4">
				<span class="text-muted-foreground block truncate">{s.label}</span>
				<span class="text-muted-foreground/80 block truncate text-xs">{s.why}</span>
			</span>
			{#if s.amount && s.denom}
				<span class="text-muted-foreground shrink-0 text-right leading-4 tabular-nums">
					<span class="block">{fmtRaw(s.amount, tokenOf(s.denom).decimals)} {tokenOf(s.denom).symbol}</span>
					<span class="block text-xs">{s.usd === undefined ? '' : fmtUsd(Math.abs(s.usd))}</span>
				</span>
			{/if}
			<Button href={s.href} variant="outline" size="xs">Open</Button>
		</div>
	{/each}
	{#if stuck.value.failed.length}
		<LoadError what={stuck.value.failed.join(', ')} busy={stuck.loading} onretry={stuck.refresh} class="border-b" />
	{/if}
{:else if stuck.error}
	<LoadError what="what stays" error={stuck.error} busy={stuck.loading} onretry={stuck.refresh} class="border-b" />
{:else}
	<div class="flex h-11 items-center border-b px-3"><span class="skeleton block h-4 w-2/3 rounded-md"></span></div>
{/if}
<div class="text-muted-foreground flex min-h-11 items-center gap-3 border-b px-3 py-1.5">
	<IconTile icon={ShieldIcon} size="sm" />
	<span class="min-w-0 flex-1 leading-4">
		<span class="block truncate">Approvals and grants</span>
		<span class="text-muted-foreground/80 block truncate text-xs">They don’t move: take back the ones you no longer need</span>
	</span>
	<Button href="/approvals" variant="outline" size="xs">Open</Button>
</div>

<div class="flex flex-col gap-2 px-3 pt-2.5 pb-3">
	<p class="text-muted-foreground text-xs">{summary}</p>
	<Button size="lg" class="w-full" disabled={!count} onclick={oncontinue}>{count ? 'Continue' : 'Choose something'}</Button>
</div>
