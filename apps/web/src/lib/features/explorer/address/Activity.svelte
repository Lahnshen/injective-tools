<script lang="ts">
	import { goto } from '$app/navigation'
	import { page } from '$app/state'
	import Section from '$lib/components/Section.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import ContractTab from '../contract/ContractTab.svelte'
	import type { ExplorerAddress } from '../links'
	import type { TxPager } from '../pager.svelte'
	import type { Resource } from '$lib/resource.svelte'
	import type { Token } from '$lib/tokens/types'
	import BlockscoutHolders from '../token/BlockscoutHolders.svelte'
	import TokenHolders from '../token/TokenHolders.svelte'
	import TxList from '../TxList.svelte'
	import { countLabel, tabCounters, tokenCounters, type AddressInfo, type TabCounters, type TokenCounters } from './api'
	import EvmTxs from './EvmTxs.svelte'
	import type { TokenHolders as Holders } from './holders'
	import InternalTxs from './InternalTxs.svelte'
	import { AddressLists } from './pager.svelte'
	import SkeletonRows from './SkeletonRows.svelte'
	import TokenBalances from './TokenBalances.svelte'
	import TokenTransfers from './TokenTransfers.svelte'

	// An address's activity in tabs (the chosen one in ?tab=). Transactions first, for everyone: the indexer's for an
	// account and a CosmWasm contract, the node's logs for an EVM contract (the page gives the pager). Then what Blockscout
	// has, only when its counters answered and the list has something: EVM transactions, token transfers (a token
	// contract's own transfers), token balances, internal transactions; nothing of it while Blockscout is down. Then an EVM
	// contract's Contract tab, and a token's holders. A validator has only its transactions.
	// Props: address, info (Blockscout's view: undefined while it loads, null when it has none), contract (an EVM
	// contract; undefined until known), token (the app's token at this address), holders (that token's, from our API), txs
	// (the first tab's pager), counted (the pager counts what it has: not a list read from logs), now (ms).
	interface Props {
		address: ExplorerAddress
		info: AddressInfo | null | undefined
		contract: boolean | undefined
		token: Token | undefined
		holders: Resource<Holders>
		txs: TxPager
		counted: boolean
		now: number
	}
	let { address, info, contract, token, holders, txs, counted, now }: Props = $props()

	type Tab = { value: string; label: string; count?: string }

	/** Undefined while loading, null when Blockscout didn't answer. */
	let counters = $state.raw<TabCounters | null>()
	let tokenCounts = $state.raw<TokenCounters | null>()
	/** A token Blockscout knows: its transfers and holders come from Blockscout. */
	const bsToken = $derived(!!info?.token)
	/** Our API lists the token's holders (or is about to); else Blockscout may. */
	const ownHolders = $derived(!!token && holders.value?.state !== 'unlisted')
	const holderCount = $derived(holders.value?.state === 'ready' ? holders.value.total : (tokenCounts?.token_holders_count ?? info?.token?.holders_count))

	// Each list keeps its pages while other tabs are shown, until the address changes.
	const lists = $derived(new AddressLists(address.evm))
	$effect(() => {
		const current = lists
		return () => current.stop()
	})

	$effect(() => {
		const { evm, validator } = address
		counters = undefined
		if (validator) return
		const controller = new AbortController()
		tabCounters(evm, controller.signal).then(
			(c) => (counters = c ?? null),
			() => !controller.signal.aborted && (counters = null),
		)
		return () => controller.abort()
	})

	$effect(() => {
		const evm = address.evm
		tokenCounts = undefined
		if (!bsToken) return
		const controller = new AbortController()
		tokenCounters(evm, controller.signal).then(
			(c) => (tokenCounts = c ?? null),
			() => !controller.signal.aborted && (tokenCounts = null),
		)
		return () => controller.abort()
	})

	/** True once it is known which tabs there are. */
	const settled = $derived(!!address.validator || (info !== undefined && counters !== undefined && contract !== undefined && (!bsToken || tokenCounts !== undefined)))

	/** The tabs after Transactions: Blockscout's lists, each only when its counter says it has something. */
	const moreTabs = $derived.by(() => {
		const list: Tab[] = []
		if (address.validator) return list
		const c = counters
		if (c) {
			const count = (n: number | undefined) => countLabel(n, true)
			if (c.transactions_count > 0) list.push({ value: 'evm', label: 'EVM transactions', count: count(c.transactions_count) })
			if (bsToken) {
				if (Number(tokenCounts?.transfers_count) > 0) list.push({ value: 'transfers', label: 'Transfers', count: countLabel(tokenCounts?.transfers_count) })
			} else if (c.token_transfers_count > 0) list.push({ value: 'transfers', label: 'Token transfers', count: count(c.token_transfers_count) })
			if (c.token_balances_count > 0) list.push({ value: 'tokens', label: 'Tokens', count: count(c.token_balances_count) })
			if (c.internal_transactions_count > 0) list.push({ value: 'internal', label: 'Internal txs', count: count(c.internal_transactions_count) })
		}
		if (contract) list.push({ value: 'contract', label: 'Contract' })
		if (ownHolders || bsToken) list.push({ value: 'holders', label: 'Holders', count: countLabel(holderCount) })
		return list
	})

	const tabs = $derived<Tab[]>([{ value: 'txs', label: 'Transactions', count: counted && txs.items ? countLabel(txs.total) : undefined }, ...moreTabs])
	const wanted = $derived(page.url.searchParams.get('tab') ?? 'txs')

	/**
	 * The tab shown: the one in the URL when the address has it, else the first. One the address may yet turn out to have
	 * waits ('pending') until the tabs are known; the first never waits.
	 */
	const active = $derived(tabs.some((t) => t.value === wanted) ? wanted : settled ? 'txs' : 'pending')

	function select(next: string) {
		const url = new URL(page.url.href)
		if (next === 'txs') url.searchParams.delete('tab')
		else url.searchParams.set('tab', next)
		void goto(url, { replace: true, reset: false })
	}
</script>

{#snippet header()}
	<SegmentedTabs value={active === 'pending' ? wanted : active} options={tabs} label="Address activity" size="text" onchange={select} />
{/snippet}

<!-- The tabs are this box's header; the lists below have no box of their own. -->
<Section {header}>
	{#if active === 'txs'}
		<TxList pager={txs} {now} account={address.injective} title="" token={token?.denom} />
	{:else if active === 'evm'}
		<EvmTxs pager={lists.txs} self={address.evm} {now} />
	{:else if active === 'transfers'}
		{#if bsToken}<TokenTransfers pager={lists.tokenTransfers} {now} />{:else}<TokenTransfers pager={lists.transfers} self={address.evm} {now} />{/if}
	{:else if active === 'tokens'}
		<TokenBalances balances={lists.balances} collections={lists.collections} />
	{:else if active === 'internal'}
		<InternalTxs pager={lists.internal} self={address.evm} {now} />
	{:else if active === 'contract'}
		<ContractTab address={address.evm} />
	{:else if active === 'holders' && token && ownHolders}
		<TokenHolders holders={holders.value} denom={token.denom} decimals={token.decimals} error={holders.error} onretry={() => void holders.refresh()} />
	{:else if active === 'holders'}
		<BlockscoutHolders address={address.evm} />
	{:else}
		<!-- The tab asked for in the URL, until it is known whether this address has it. -->
		<table class="w-full table-fixed"><tbody><SkeletonRows rows={5} columns={[{ width: 'w-28' }, { width: 'w-24', lines: 1 }, { width: 'w-16', right: true, lines: 1 }]} /></tbody></table>
	{/if}
</Section>
