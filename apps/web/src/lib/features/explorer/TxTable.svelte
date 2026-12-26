<script lang="ts">
	import Badge from '$lib/components/Badge.svelte'
	import IconTile from '$lib/components/IconTile.svelte'
	import { fmtAge, fmtExactTime } from '$lib/dates'
	import { fmtSmall, short, toHuman } from '$lib/format'
	import { tokenOf } from '$lib/tokens/tokens.svelte'
	import type { ExplorerTx } from './api'
	import type { TxCost } from './block/data'
	import { fromExplorer, labelOf, senderOf } from './describe/registry'
	import { accountView, turnover } from './flow'
	import { LINK, ROW_LINK, parseAddress, txPath } from './links'
	import AddressPart from './parts/AddressPart.svelte'
	import { txIcon } from './tx-icon'
	import { cosmosMoves } from './tx/data'
	import SignedAmount from './tx/SignedAmount.svelte'
	import TxSentence from './TxSentence.svelte'

	// Transactions, one per 36px row, each row a link to its transaction. Two kinds of list:
	//   'block': what it does (kind icon, its sentence, a Failed mark), what its sender paid, the sender, hash and fee.
	//   'account': what it does, what it moved for this account (+ and − in colour), with whom (the other side of what moved,
	//   else who sent it), its age and hash. A token's own list (`token`) says how much of the token changed hands instead,
	//   and who sent the transaction: a token contract has no balance of its own to change.
	// What it does gets the room first: the fee, the hash, then the other side go as the table gets narrower. On a phone:
	// what it does and its age; an account's rows say under it what changed, else with whom, else the hash.
	// Props: txs (undefined while loading: skeleton rows), now (ms), mode, account? (inj1…, for 'account'), costs? (fees
	// by hash, for 'block'; undefined while they load, empty when the node no longer has them: no column then), rows?
	// (skeleton rows; default 10), token? (the denom of the token `account` is the contract of).
	interface Props {
		txs: ExplorerTx[] | undefined
		now: number
		mode: 'block' | 'account'
		account?: string
		costs?: Map<string, TxCost>
		rows?: number
		token?: string
	}
	let { txs, now, mode, account, costs, rows = 10, token }: Props = $props()

	const key = (a: string) => parseAddress(a)?.injective ?? a
	const priced = $derived(mode === 'block' && costs?.size !== 0)
	/** Under 0.00000001 of a token, like the rewards a stake pays out by the way: nothing to say in a list. */
	const isDust = (denom: string, amount: bigint) => {
		const { decimals } = tokenOf(denom)
		return decimals > 8 && amount < 10n ** BigInt(decimals - 8)
	}
	/** The denoms the token moves under: its own, and its contract's (a bank token's contract logs moves too). */
	const own = $derived(token ? new Set([token.toLowerCase(), `erc20:${parseAddress(account ?? '')?.evm.toLowerCase()}`]) : undefined)
	/** What a row needs, worked out once per transaction. */
	const view = (tx: ExplorerTx) => {
		const messages = tx.messages ?? []
		const label = messages.length ? labelOf(fromExplorer(messages[0])) : 'Transaction'
		const sender = senderOf(tx)
		const moves = (tx.moves ?? cosmosMoves(tx))
			.filter((m) => !isDust(m.denom, m.amount))
			.map((m) => ({ ...m, from: m.from && key(m.from), to: m.to && key(m.to) }))
		const about = { label, type: messages[0]?.type ?? '', more: messages.length - 1, sender }
		if (own) {
			const amount = turnover(moves.filter((m) => own.has(m.denom.toLowerCase())))
			return { ...about, coins: amount > 0n ? [{ denom: token!, amount }] : [], other: sender }
		}
		const whose = mode === 'account' ? account : sender
		const moved = whose ? accountView(moves, key(whose)) : { coins: [] }
		// A block's row shows what the sender paid (else what it got); an account's row what changed for it.
		const coins = mode === 'block' ? [...moved.coins.filter((c) => c.amount < 0n), ...moved.coins.filter((c) => c.amount > 0n)] : moved.coins
		// With whom: the other side of what moved, else who sent it when that isn't the account itself.
		const other = moved.counterparty ?? (sender && whose && key(sender) !== key(whose) ? sender : undefined)
		return { ...about, coins, other: mode === 'block' ? sender : other }
	}
	const views = $derived(new Map((txs ?? []).map((tx) => [tx.hash, view(tx)])))
	/** What each transaction turned out to do, by hash (TxSentence says): its icon follows. */
	const titles = $state<Record<string, string | undefined>>({})
	const fee = (cost: TxCost | undefined) => {
		const c = cost?.fee[0]
		if (!c) return cost ? '0' : '–'
		const t = tokenOf(c.denom)
		return `${fmtSmall(toHuman(c.amount.split('.')[0] || '0', t.decimals))} ${t.symbol}`
	}
</script>

<div class="@container">
	<table class="w-full table-fixed">
		<thead class="text-muted-foreground text-xs">
			<tr class="border-b">
				<th class="h-8 px-3 text-left font-normal">Action</th>
				<th class={['h-8 w-44 px-3 text-right font-normal', '@max-[34rem]:hidden']}>{mode === 'block' ? 'Amount' : token ? 'Moved' : 'Change'}</th>
				<th class="h-8 w-40 px-3 text-left font-normal @max-[40rem]:hidden">{mode === 'block' || token ? 'From' : 'With'}</th>
				{#if mode === 'account'}<th class="h-8 w-16 px-3 text-right font-normal @max-[34rem]:w-12 @max-[34rem]:pl-0">Age</th>{/if}
				<th class={['h-8 w-36 px-3 font-normal @max-[56rem]:hidden', priced ? 'text-left' : 'text-right']}>Hash</th>
				{#if priced}<th class="h-8 w-32 px-3 text-right font-normal @max-[62rem]:hidden">Fee</th>{/if}
			</tr>
		</thead>
		<tbody>
			{#if txs}
				{#each txs as tx (tx.hash)}
					{@const v = views.get(tx.hash)!}
					<tr class={['hover:bg-foreground/[0.04] relative h-9 border-b last:border-0', mode === 'account' && '@max-[34rem]:h-12']}>
						<td class="px-3">
							<div class="flex min-w-0 items-center gap-2.5">
								<IconTile icon={txIcon([titles[tx.hash], v.label], v.type)} size="sm" />
								<a href={txPath(tx.hash)} class={[ROW_LINK, 'sr-only']}>Open transaction {short(tx.hash)}</a>
								<div class="min-w-0 flex-1">
									<div class="flex min-w-0 items-baseline gap-2.5">
										<span class="min-w-0 truncate"><TxSentence {tx} {account} label={v.label} bind:title={titles[tx.hash]} /></span>
										{#if v.more > 0}<span class="text-muted-foreground shrink-0 text-xs tabular-nums">+{v.more}</span>{/if}
										{#if tx.code !== 0}<Badge tone="destructive" class="shrink-0">Failed</Badge>{/if}
									</div>
									{#if mode === 'account'}
										<div class="text-muted-foreground truncate text-xs leading-4 @min-[34rem]:hidden">
											{#if v.coins.length}
												<SignedAmount denom={v.coins[0].denom} amount={v.coins[0].amount} sign={!token} icon={false} />{#if v.coins.length > 1}<span class="ml-1.5">+{v.coins.length - 1}</span>{/if}
											{:else if v.other}
												<span class="relative z-10"><AddressPart address={v.other} /></span>
											{:else}
												<span class="font-mono text-[11px]">{short(tx.hash, 8, 6)}</span>
											{/if}
										</div>
									{/if}
								</div>
							</div>
						</td>
						<td class="px-3 text-right @max-[34rem]:hidden">
							{#if v.coins.length}
								<span class="inline-flex max-w-full items-baseline justify-end gap-1.5">
									<SignedAmount denom={v.coins[0].denom} amount={v.coins[0].amount} sign={mode === 'account' && !token} />
									{#if v.coins.length > 1}<span class="text-muted-foreground text-xs">+{v.coins.length - 1}</span>{/if}
								</span>
							{/if}
						</td>
						<td class="truncate px-3 @max-[40rem]:hidden">
							{#if v.other}<span class="relative z-10"><AddressPart address={v.other} /></span>{/if}
						</td>
						{#if mode === 'account'}
							<td class="text-muted-foreground px-3 text-right text-xs whitespace-nowrap tabular-nums @max-[34rem]:pl-0" title={fmtExactTime(tx.block_unix_timestamp)}>{fmtAge(tx.block_unix_timestamp, now)}</td>
						{/if}
						<td class={['px-3 @max-[56rem]:hidden', !priced && 'text-right']}>
							<a href={txPath(tx.hash)} class={[LINK, 'text-muted-foreground relative z-10 font-mono text-xs']} title={tx.hash} tabindex="-1">{short(tx.hash, 8, 6)}</a>
						</td>
						{#if priced}
							<td class="text-muted-foreground px-3 text-right text-xs whitespace-nowrap tabular-nums @max-[62rem]:hidden">
								{#if costs}{fee(costs.get(tx.hash))}{:else}<span class="skeleton ml-auto block h-3 w-16"></span>{/if}
							</td>
						{/if}
					</tr>
				{/each}
			{:else}
				{#each { length: rows }, i (i)}
					<tr class={['h-9 border-b last:border-0', mode === 'account' && '@max-[34rem]:h-12']} aria-hidden="true">
						<td class="px-3"><span class="flex items-center gap-2.5"><span class="skeleton size-6 shrink-0 rounded-sm"></span><span class="skeleton block h-3.5 w-48 max-w-full"></span></span></td>
						<td class="px-3 @max-[34rem]:hidden"><span class="skeleton ml-auto block h-3.5 w-20"></span></td>
						<td class="px-3 @max-[40rem]:hidden"><span class="skeleton block h-3.5 w-24"></span></td>
						{#if mode === 'account'}<td class="px-3 @max-[34rem]:pl-0"><span class="skeleton ml-auto block h-3.5 w-8"></span></td>{/if}
						<td class="px-3 @max-[56rem]:hidden"><span class={['skeleton block h-3.5 w-24', !priced && 'ml-auto']}></span></td>
						{#if priced}<td class="px-3 @max-[62rem]:hidden"><span class="skeleton ml-auto block h-3.5 w-16"></span></td>{/if}
					</tr>
				{/each}
			{/if}
		</tbody>
	</table>
</div>
