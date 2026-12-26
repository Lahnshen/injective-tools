<script lang="ts">
	import { untrack } from 'svelte'
	import IconTile from '$lib/components/IconTile.svelte'
	import Modal from '$lib/components/Modal.svelte'
	import { Button } from '$lib/components/ui/button'
	import { Spinner } from '$lib/components/ui/spinner'
	import CheckIcon from '$lib/icons/check-line.svelte'
	import CoinsIcon from '$lib/icons/coins-line.svelte'
	import KeyIcon from '$lib/icons/key-2-line.svelte'
	import { short } from '$lib/format'
	import { txUrl } from '$lib/injective/config'
	import { TxUnconfirmed, UserRejected, type TxResult } from '$lib/injective/tx'
	import { revokeApproval, revokeCw20s } from '../revoke'
	import type { Approval } from '../types'
	import TokenCell from './TokenCell.svelte'

	// "Revoke all" on Tokens: one transaction after the other, each row with its state (waiting, confirm in your wallet,
	// done, failed and why). Permit2's allowances go in one (lockdown), so do the CW20 ones. "Stop after this one" ends it
	// after the current one; a signature refused in the wallet ends it at once.
	// Props: bind:open, approvals (in the page's order), account, evmBlocked (the wallet can't send EVM transactions),
	// onrevoked(approvals) (after each one that went through).
	interface Props {
		open: boolean
		approvals: Approval[]
		account: { injective: string; evm: `0x${string}` }
		evmBlocked: boolean
		onrevoked: (list: Approval[]) => void
	}
	let { open = $bindable(), approvals, account, evmBlocked, onrevoked }: Props = $props()

	type State = 'waiting' | 'signing' | 'done' | 'failed' | 'unconfirmed'
	type Item = { key: string; approval?: Approval; group?: 'permit2' | 'cw20'; rows: Approval[]; evm: boolean; state: State; reason?: string; hash?: string }

	function itemsOf(list: Approval[]): Item[] {
		const permit2 = list.filter((a) => a.kind === 'permit2')
		const cw20 = list.filter((a) => a.kind === 'cw20')
		const items: Item[] = list
			.filter((a) => a.kind === 'erc20' || a.kind === 'operator')
			.map((a) => ({ key: `${a.kind}:${a.token}:${a.spender}:${a.tokenId ?? ''}`, approval: a, rows: [a], evm: true, state: 'waiting' }))
		if (permit2.length) items.push({ key: 'permit2', group: 'permit2', rows: permit2, evm: true, state: 'waiting' })
		if (cw20.length) items.push({ key: 'cw20', group: 'cw20', rows: cw20, evm: false, state: 'waiting' })
		return items
	}

	let items = $state<Item[]>([])
	let running = $state(false)
	let stopping = $state(false)
	let started = $state(false)

	// Each time it opens: the list as the page has it now (not again while it runs: rows leave the page as they go).
	$effect(() => {
		if (!open) return
		untrack(() => {
			items = itemsOf(approvals)
			running = stopping = started = false
		})
	})

	const run = (item: Item): Promise<TxResult> =>
		item.group === 'cw20' ? revokeCw20s(item.rows, account.injective) : revokeApproval(item.approval ?? item.rows[0], account, approvals)

	async function start() {
		started = running = true
		for (const item of items) {
			if (stopping || !open) break
			if (item.state !== 'waiting') continue
			if (item.evm && evmBlocked) {
				item.state = 'failed'
				item.reason = 'Needs an EVM wallet'
				continue
			}
			item.state = 'signing'
			try {
				const result = await run(item)
				item.state = 'done'
				item.hash = result.txHash
				onrevoked(item.rows)
			} catch (err) {
				if (err instanceof UserRejected) {
					item.state = 'failed'
					item.reason = 'Refused in the wallet'
					break
				}
				item.state = err instanceof TxUnconfirmed ? 'unconfirmed' : 'failed'
				item.reason = err instanceof TxUnconfirmed ? 'It may still go through' : err instanceof Error ? err.message : String(err)
				item.hash = (err as { txHash?: string }).txHash
			}
		}
		running = stopping = false
	}

	const waiting = $derived(items.filter((i) => i.state === 'waiting').length)
	const spender = (a: Approval) => a.spenderName ?? short(a.spender, 8, 6)
</script>

<Modal bind:open title="Revoke all" bodyClass="pb-4">
	<ul class="border-y">
		{#each items as item (item.key)}
			<li class="flex min-h-11 items-center gap-3 border-b px-4 py-1.5 last:border-b-0">
				<div class="min-w-0 flex-1">
					{#if item.approval}
						<TokenCell approval={item.approval} />
					{:else}
						<div class="flex min-w-0 items-center gap-2.5">
							<IconTile icon={item.group === 'permit2' ? KeyIcon : CoinsIcon} size="sm" />
							<div class="min-w-0 leading-4">
								<p class="truncate font-medium">{item.group === 'permit2' ? 'Permit2' : 'CW20 allowances'}</p>
								<p class="text-muted-foreground truncate text-xs">
									{item.group === 'permit2' ? `${item.rows.length} allowance${item.rows.length === 1 ? '' : 's'}, at once` : item.rows.map((a) => a.symbol ?? short(a.token, 8, 4)).join(', ')}
								</p>
							</div>
						</div>
					{/if}
				</div>
				<div class="min-w-0 max-w-[45%] text-right text-xs leading-4">
					{#if item.approval && item.state === 'waiting'}
						<p class="text-muted-foreground truncate">to {spender(item.approval)}</p>
					{:else if item.state === 'waiting'}
						<!-- A group says what it is on its left. -->
					{:else if item.state === 'signing'}
						<p class="flex items-center justify-end gap-1.5"><Spinner class="size-3.5" />Confirm in your wallet</p>
					{:else if item.state === 'done'}
						<p class="text-success flex items-center justify-end gap-1">
							<CheckIcon class="size-3.5" aria-hidden="true" />
							{#if item.hash}<a href={txUrl(item.hash)} class="hover:underline">Done</a>{:else}Done{/if}
						</p>
					{:else}
						<p class={item.state === 'failed' ? 'text-destructive' : 'text-warning'}>{item.state === 'failed' ? 'Failed' : 'Not confirmed yet'}</p>
						{#if item.reason}<p class="text-muted-foreground truncate" title={item.reason}>{item.reason}</p>{/if}
					{/if}
				</div>
			</li>
		{/each}
	</ul>
	<div class="px-4 pt-3">
		{#if running}
			<Button size="lg" variant="outline" class="w-full" disabled={stopping} onclick={() => (stopping = true)}>{stopping ? 'Stopping after this one' : 'Stop after this one'}</Button>
		{:else if waiting}
			<Button size="lg" class="w-full" onclick={start}>{started ? `Revoke the other ${waiting}` : `Revoke ${waiting === 1 ? 'it' : `all ${waiting}`}`}</Button>
		{:else}
			<Button size="lg" variant="outline" class="w-full" onclick={() => (open = false)}>Done</Button>
		{/if}
	</div>
</Modal>
