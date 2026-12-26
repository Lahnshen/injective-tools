<script lang="ts">
	import { flip } from 'svelte/animate'
	import { fade } from 'svelte/transition'
	import Badge from '$lib/components/Badge.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import ShieldCheckIcon from '$lib/icons/shield-check-line.svelte'
	import { fmtAge, fmtDay, fmtExactTime } from '$lib/dates'
	import { fmtAmount, fmtRaw, fmtSmall, fmtUsd, short, toHuman } from '$lib/format'
	import { accountUrl, txUrl } from '$lib/injective/config'
	import type { TxResult } from '$lib/injective/tx'
	import { ms } from '$lib/motion'
	import { tokens, usdValue } from '$lib/tokens/tokens.svelte'
	import { approvalKey, exposed } from '../exposure'
	import { approvalRisk, isExpired } from '../risk'
	import type { Approval, Approvals } from '../types'
	import TokenCell from './TokenCell.svelte'

	// The token approvals, most at risk first: token, spender (why it's risky, for high and medium), allowance, at risk
	// (USD over the amount), since (the transaction that set it), Revoke. A phone shows token with the spender under it,
	// at risk and Revoke.
	// Props: rows (sorted), scanned (how much of the account's history was read), loading, error, onretry, own (Revoke shown),
	// evmBlocked (the wallet can't send EVM transactions), onrevoke(approval), onrevoked(approval).
	interface Props {
		rows: Approval[]
		scanned?: Approvals['scanned']
		loading: boolean
		error: string
		onretry: () => void
		own: boolean
		evmBlocked: boolean
		onrevoke: (a: Approval) => Promise<TxResult>
		onrevoked: (a: Approval) => void
	}
	let { rows, scanned, loading, error, onretry, own, evmBlocked, onrevoke, onrevoked }: Props = $props()

	const now = Date.now()
	const listed = (a: Approval) => (a.denom ? tokens.byDenom[a.denom] : undefined)
	const symbolOf = (a: Approval) => listed(a)?.symbol ?? a.symbol ?? ''
	// A token nobody lists and whose decimals couldn't be read stays in base units (0).
	const decimalsOf = (a: Approval) => listed(a)?.decimals ?? a.decimals ?? 0
	/** An amount at its token's decimals; dust with two significant digits. */
	const amountText = (raw: bigint, decimals: number) => {
		const human = toHuman(raw, decimals)
		return Number(human) > 0 && Number(human) < 0.01 ? fmtSmall(human) : fmtRaw(raw, decimals)
	}
	const th = 'px-3 font-normal'
</script>

{#snippet spenderName(a: Approval)}
	{#if a.spenderName}{a.spenderName}{:else}<span class="font-mono text-xs">{short(a.spender, 8, 6)}</span>{/if}
{/snippet}

{#if loading}
	<div aria-busy="true" aria-label="Loading">
		<div class="bg-band h-8 border-b"></div>
		{#each { length: 3 }, i (i)}
			<div class="flex h-11 items-center gap-2.5 border-b px-3 last:border-b-0">
				<span class="skeleton size-6 shrink-0 rounded-full"></span>
				<span class="flex flex-1 flex-col gap-1.5"><span class="skeleton h-3 w-14 rounded-sm"></span><span class="skeleton h-2.5 w-24 rounded-sm"></span></span>
				<span class="flex flex-col items-end gap-1.5"><span class="skeleton h-3 w-16 rounded-sm"></span><span class="skeleton h-2.5 w-12 rounded-sm"></span></span>
			</div>
		{/each}
	</div>
{:else if error && !rows.length}
	<LoadError what="the token approvals" {error} {onretry} />
{:else if !rows.length}
	<EmptyState icon={ShieldCheckIcon} title="Nobody can spend from this account" />
{:else}
	<table class="w-full table-fixed text-left">
		<thead>
			<tr class="text-muted-foreground h-8 border-b text-xs">
				<th class={th}>Token</th>
				<th class={[th, 'hidden w-[28%] sm:table-cell']}>Spender</th>
				<th class={[th, 'hidden w-[15%] text-right md:table-cell']}>Allowance</th>
				<th class={[th, 'w-[30%] text-right sm:w-[15%]']}>At risk</th>
				<th class={[th, 'hidden w-16 text-right lg:table-cell']}>Since</th>
				{#if own}<th class="w-[5.5rem] pr-3"><span class="sr-only">Revoke</span></th>{/if}
			</tr>
		</thead>
		<tbody>
			{#each rows as a (approvalKey(a))}
				{@const risk = approvalRisk(a, now)}
				{@const expired = isExpired(a.expiresAt, now)}
				{@const amount = exposed(a, now)}
				{@const usd = a.denom ? usdValue(a.denom, amount) : undefined}
				{@const symbol = symbolOf(a)}
				{@const decimals = decimalsOf(a)}
				<tr class={['group h-11 border-b last:border-b-0', expired && 'text-muted-foreground']} animate:flip={{ duration: ms(200) }} out:fade={{ duration: ms(150) }}>
					<td class="py-1.5 pr-2 pl-3">
						<TokenCell approval={a}>
							{#snippet phone()}
								{#if risk.level !== 'low'}<span class={risk.level === 'high' ? 'text-destructive' : 'text-warning'}>{risk.why}</span>{:else}to {@render spenderName(a)}{/if}
							{/snippet}
						</TokenCell>
					</td>
					<td class="hidden px-3 py-1.5 leading-4 sm:table-cell">
						<p class="flex min-w-0 items-center gap-1.5">
							<a href={accountUrl(a.spender)} class="hover:text-foreground min-w-0 truncate underline-offset-2 hover:underline" title={a.spender}>{@render spenderName(a)}</a>
							{#if !a.spenderIsContract}<Badge tone="destructive" class="shrink-0">Wallet</Badge>{/if}
						</p>
						{#if risk.level !== 'low'}
							<p class={['truncate text-xs', risk.level === 'high' ? 'text-destructive' : 'text-warning']} title={risk.why}>{risk.why}</p>
						{:else if a.spenderName}
							<p class="text-muted-foreground truncate font-mono text-xs">{short(a.spender, 8, 6)}</p>
						{/if}
					</td>
					<td class="hidden px-3 py-1.5 text-right leading-4 tabular-nums md:table-cell">
						<p class="truncate">
							{#if a.kind === 'operator'}{a.tokenId ? `Item #${a.tokenId}` : 'All items'}
							{:else if a.unlimited}<Badge tone="warning">Unlimited</Badge>
							{:else}<span title="{fmtRaw(a.allowance, decimals, 18)} {symbol}">{fmtRaw(a.allowance, decimals)}</span>{/if}
						</p>
						{#if a.expiresAt}
							<p class="text-muted-foreground text-xs" title={fmtExactTime(a.expiresAt)}>{expired ? 'Expired' : `Until ${fmtDay(a.expiresAt)}`}</p>
						{/if}
					</td>
					<td class="py-1.5 pr-3 pl-2 text-right leading-4 tabular-nums">
						{#if expired}
							<p>Expired</p>
						{:else if a.kind === 'operator'}
							<p class="text-muted-foreground">{fmtAmount(a.balance, 0)} {a.balance === '1' ? 'item' : 'items'}</p>
						{:else if usd !== undefined}
							<p class="truncate">{fmtUsd(usd)}</p>
							<p class="text-muted-foreground truncate text-xs" title="{fmtRaw(amount, decimals, 18)} {symbol}">{amountText(amount, decimals)} {symbol}</p>
						{:else}
							<p class="truncate" title="{fmtRaw(amount, decimals, 18)} {symbol}">{amountText(amount, decimals)} <span class="text-muted-foreground text-xs leading-none">{symbol}</span></p>
						{/if}
					</td>
					<td class="text-muted-foreground hidden px-3 text-right text-xs tabular-nums lg:table-cell">
						{#if a.lastTx}<a href={txUrl(a.lastTx.hash)} class="hover:text-foreground hover:underline" title={fmtExactTime(a.lastTx.time)}>{fmtAge(a.lastTx.time)}</a>{/if}
					</td>
					{#if own}
						<td class="pr-3 text-right">
							<TxButton
								label="Revoke"
								variant="row"
								size="xs"
								class="-mr-2"
								disabled={a.kind !== 'cw20' && evmBlocked}
								disabledReason="EVM wallet only"
								run={() => onrevoke(a)}
								onSuccess={() => onrevoked(a)}
							/>
						</td>
					{/if}
				</tr>
			{/each}
		</tbody>
	</table>
{/if}
{#if scanned && !scanned.complete && !loading}
	<p class="bg-band text-muted-foreground flex h-8 items-center border-t px-3 text-xs">Checked the last {scanned.txs.toLocaleString('en-US')} EVM transactions</p>
{/if}
