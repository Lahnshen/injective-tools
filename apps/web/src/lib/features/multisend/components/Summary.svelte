<script lang="ts" module>
	/** One token being sent: its total, and whether the wallet can pay what is still to send. */
	export type TokenTotal = { denom: string; total: bigint; usd?: number; available?: bigint; short: boolean }
</script>

<script lang="ts">
	import InfoTip from '$lib/components/InfoTip.svelte'
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import { fmtRaw, fmtUsd, toHuman } from '$lib/format'
	import { network } from '../network.svelte'
	import { draft, MEMO_MAX } from '../send.svelte'

	// What several tokens add up to: "You send", the total of each with what it's worth and the wallet's balance (in red when
	// it can't pay). Then the memo the transactions carry.
	// Props: tokens (a TokenTotal per token; none: no totals), locked (a send has started: the memo can't change).
	let { tokens, locked }: { tokens: TokenTotal[]; locked: boolean } = $props()
</script>

{#if tokens.length}
	<div class="tile p-3">
		<p class="text-muted-foreground text-xs leading-4">You send</p>
		<div class="mt-2 flex flex-col gap-3">
			{#each tokens as row (row.denom)}
				{@const token = network.tokenOf(row.denom)}
				<div>
					<div class="flex h-7 items-center gap-3">
						<span class="min-w-0 flex-1 truncate text-[17px] leading-6 tabular-nums" title={`${toHuman(row.total, token.decimals)} ${token.symbol}`}>
							{fmtRaw(row.total, token.decimals, 6)}
						</span>
						<span class="flex shrink-0 items-center gap-2 font-medium">
							<TokenIcon {token} />
							{token.symbol}
						</span>
					</div>
					<div class="text-muted-foreground mt-0.5 flex min-h-4 items-center justify-between gap-3 text-xs leading-4 tabular-nums">
						<span class="min-w-0 truncate">{row.usd === undefined ? '' : fmtUsd(row.usd)}</span>
						{#if row.available !== undefined}
							<span class={['flex shrink-0 items-center gap-3', row.short && 'text-destructive']}>
								{#if row.short}<span>Not enough {token.symbol}</span>{/if}
								<span>Balance {fmtRaw(network.balanceOf(row.denom), token.decimals)}</span>
							</span>
						{/if}
					</div>
				</div>
			{/each}
		</div>
	</div>
{/if}

<!-- A line of its own; its edge shows the focus, as an amount tile's does. -->
<div class="tile has-[input:focus]:inset-ring-ring flex h-9 items-center gap-3 px-3 inset-ring inset-ring-transparent transition-shadow">
	<span class="text-muted-foreground flex shrink-0 items-center gap-1 leading-9">
		<label for="multisend-memo">Memo</label>
		<InfoTip text="Every recipient sees it. Don't send to exchange deposit addresses this way: each needs its own memo." />
	</span>
	<input
		id="multisend-memo"
		class="placeholder:text-muted-foreground/60 h-full min-w-0 flex-1 bg-transparent leading-9 outline-none"
		maxlength={MEMO_MAX}
		autocomplete="off"
		placeholder="Optional"
		bind:value={draft.memo}
		readonly={locked}
	/>
	{#if draft.memo.length > MEMO_MAX * 0.8}<span class="text-muted-foreground shrink-0 text-xs tabular-nums">{draft.memo.length}/{MEMO_MAX}</span>{/if}
</div>
