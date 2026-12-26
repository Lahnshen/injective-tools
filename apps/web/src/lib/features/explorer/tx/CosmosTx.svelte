<script lang="ts">
	import { untrack } from 'svelte'
	import Figure from '$lib/components/Figure.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import More from '$lib/components/More.svelte'
	import SearchField from '$lib/components/SearchField.svelte'
	import Section from '$lib/components/Section.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import { fmtPct, fmtSmall, fmtUsd, toHuman } from '$lib/format'
	import { readableTxError } from '$lib/injective/tx'
	import { resource } from '$lib/resource.svelte'
	import { resolveTokens, tokenOf, usdValue } from '$lib/tokens/tokens.svelte'
	import { signersOf, type ExplorerTxDetail } from '../api'
	import { describeTx, fromExplorer, labelOf } from '../describe/registry'
	import type { Description } from '../describe/types'
	import { coinDenoms } from '../fields'
	import { LINK, blockPath, height, parseAddress } from '../links'
	import AddressPart from '../parts/AddressPart.svelte'
	import Parts from '../parts/Parts.svelte'
	import { txIcon } from '../tx-icon'
	import AlsoBy from './AlsoBy.svelte'
	import Cell from './Cell.svelte'
	import { cosmosExtra, cosmosMoves, gasText, latestHeight } from './data'
	import EventsList from './EventsList.svelte'
	import MessageRow from '../MessageRow.svelte'
	import Moved from './Moved.svelte'
	import Summary from './Summary.svelte'

	// A Cosmos transaction: the summary (what it does, how it ended, fee, gas, block, messages), what moved, then its
	// messages and events in tabs beside its details and the signer's other transactions. A failed one says what it
	// tried to do and why that failed: nothing of it happened. Props: tx, now (ms).
	let { tx, now }: { tx: ExplorerTxDetail; now: number } = $props()

	const messages = $derived(tx.messages ?? [])
	const signers = $derived(signersOf(tx))
	const fee = $derived(tx.gas_fee?.amount ?? [])
	const failed = $derived(tx.code !== 0)
	// readableTxError speaks to whoever just sent it; here it's anyone's transaction, so no "Try again."
	const whyFailed = (log: string) => readableTxError(log).replace(/\s*Try again\.$/, '')

	/** Every message in words: undefined while the describers run (they look up tokens, markets…). */
	let descriptions = $state.raw<Description[]>()
	$effect(() => {
		const current = tx
		let live = true
		descriptions = undefined
		// untrack: a describer reading app state (the token list) must not make this effect describe everything again.
		untrack(() => describeTx(current)).then(
			(list) => live && (descriptions = list),
			() => live && (descriptions = (current.messages ?? []).map((m) => ({ title: labelOf(fromExplorer(m)), summary: [], generic: true }))),
		)
		return () => (live = false)
	})
	// Tokens the registry doesn't know yet (a new factory denom…) are looked up, so their amounts get the right decimals.
	$effect(() => {
		void resolveTokens([...coinDenoms(tx.messages), ...coinDenoms(fee)])
	})

	const icon = $derived(messages.length ? txIcon([descriptions?.[0]?.title, labelOf(fromExplorer(messages[0]))], messages[0].type) : txIcon(''))
	const LINES = 3

	const extra = resource(
		() => `explorer:tx-extra:${tx.hash}`,
		(signal) => cosmosExtra(tx.hash, signal),
	)
	const latest = resource(() => 'explorer:latest-height', latestHeight)

	const moves = $derived(cosmosMoves(tx))
	const feeCoins = $derived(fee.map((c) => ({ denom: c.denom, amount: BigInt(c.amount.split('.')[0] || '0') })))
	const key = (a: string) => parseAddress(a)?.injective ?? a

	// Messages and events, in tabs.
	const eventCount = $derived((tx.logs ?? []).reduce((n, l) => n + (l.events?.length ?? 0), 0))
	let tab = $state('messages')
	let filter = $state('')
	let opened = $state<Record<number, boolean>>({})
	const FIRST_MESSAGES = 50
	let allMessages = $state(false)

	const gasShare = $derived(tx.gas_wanted > 0 ? tx.gas_used / tx.gas_wanted : undefined)
	const feeMain = $derived(fee[0])
	const feeUsd = $derived(fee.reduce((sum, c) => sum + (usdValue(c.denom, c.amount.split('.')[0] || '0') ?? 0), 0))
</script>

{#snippet sentence()}
	{#if !messages.length}–
	{:else if descriptions}
		{#each descriptions.slice(0, LINES) as d, i (i)}
			<div>{#if d.summary.length}<Parts parts={d.summary} headline />{:else}{d.title}{/if}</div>
		{/each}
		{#if descriptions.length > LINES}<div class="text-muted-foreground text-xs leading-5">+{descriptions.length - LINES} more</div>{/if}
	{/if}
{/snippet}

{#snippet cells()}
	<Cell label="Fee">
		{#if feeMain}{@const t = tokenOf(feeMain.denom)}<span title="{toHuman(feeMain.amount.split('.')[0] || '0', t.decimals)} {t.symbol}"
				><Figure value="{fmtSmall(toHuman(feeMain.amount.split('.')[0] || '0', t.decimals))} {t.symbol}" /></span
			>{:else}0{/if}
		{#snippet sub()}{feeUsd > 0 ? fmtUsd(feeUsd) : 'No fee'}{/snippet}
	</Cell>
	<Cell label="Gas">
		{gasShare === undefined ? '–' : fmtPct(gasShare, 0)}
		{#snippet sub()}
			{#if gasShare !== undefined}<Meter value={gasShare} label="Share of the gas limit used" size="sm" class="w-10 shrink-0" />{/if}
			<span class="truncate">{gasText(tx.gas_used, tx.gas_wanted)}</span>
		{/snippet}
	</Cell>
	<Cell label="Block">
		<a href={blockPath(tx.block_number)} class={LINK}>{height(tx.block_number)}</a>
		{#snippet sub()}
			{#if latest.value && latest.value >= tx.block_number}{(latest.value - tx.block_number).toLocaleString('en-US')} blocks ago{:else}&nbsp;{/if}
		{/snippet}
	</Cell>
	<Cell label="Messages">
		{messages.length}
		{#snippet sub()}
			{#if eventCount}{eventCount.toLocaleString('en-US')} event{eventCount === 1 ? '' : 's'}{:else}&nbsp;{/if}
		{/snippet}
	</Cell>
{/snippet}

{#snippet tabs()}
	<SegmentedTabs
		size="text"
		label="Messages and events"
		options={[
			{ value: 'messages', label: 'Messages', count: messages.length },
			...(eventCount ? [{ value: 'events', label: 'Events', count: eventCount }] : []),
		]}
		value={tab}
		onchange={(v) => (tab = v)}
	/>
{/snippet}

{#snippet search()}
	{#if tab === 'events' && eventCount >= 20}<SearchField size="sm" bind:value={filter} placeholder="Filter events" class="w-44 max-sm:w-full" />{/if}
{/snippet}

<div class="flex flex-col gap-3">
	<Summary
		status={failed ? 'failed' : 'success'}
		time={tx.block_unix_timestamp}
		{now}
		{icon}
		sentence={descriptions || !messages.length ? sentence : undefined}
		reason={failed ? whyFailed(tx.error_log || '') : undefined}
		log={failed ? tx.error_log : undefined}
		{signers}
		hash={tx.hash}
		{cells}
	/>

	<Moved {moves} {signers} fee={tx.gas_fee?.payer ? { payer: tx.gas_fee.payer, coins: feeCoins } : undefined} {key} />

	<div class="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_20rem]">
		<Section header={tabs} actions={search} stack>
			{#if tab === 'messages' || !eventCount}
				{#each allMessages ? messages : messages.slice(0, FIRST_MESSAGES) as message, i (i)}
					<MessageRow {message} index={i} description={descriptions?.[i]} signer={signers.length === 1 ? signers[0] : undefined} only={messages.length === 1} bind:open={() => !!opened[i], (v) => (opened[i] = v)} />
				{/each}
				{#if !allMessages && messages.length > FIRST_MESSAGES}
					<More label="Show all {messages.length.toLocaleString('en-US')}" onclick={() => (allMessages = true)} />
				{/if}
			{:else}
				<EventsList logs={tx.logs ?? []} {filter} several={messages.length > 1} />
			{/if}
		</Section>

		<div class="flex min-w-0 flex-col gap-3">
			<Section title="Details">
				<dl class="rows px-3 py-2.5">
					{#if tx.gas_fee?.payer}<div><dt>Fee payer</dt><dd class="truncate"><AddressPart address={tx.gas_fee.payer} /></dd></div>{/if}
					{#if tx.gas_fee?.granter}<div><dt>Fee granter</dt><dd class="truncate"><AddressPart address={tx.gas_fee.granter} /></dd></div>{/if}
					{#if extra.value?.sequences.length}<div><dt>Sequence</dt><dd>{extra.value.sequences.join(', ')}</dd></div>{/if}
					{#if feeMain?.denom === 'inj' && tx.gas_wanted > 0}
						<!-- In Gwei (10⁻⁹ INJ), as an EVM transaction's. -->
						<div><dt>Gas price</dt><dd>{toHuman(BigInt(feeMain.amount.split('.')[0] || '0') / BigInt(tx.gas_wanted), 9)} Gwei</dd></div>
					{/if}
					<!-- Some set it billions of blocks ahead: no timeout, then. -->
					{#if extra.value?.timeoutHeight && extra.value.timeoutHeight - tx.block_number < 1e8}<div><dt>Timeout</dt><dd>Block {height(extra.value.timeoutHeight)}</dd></div>{/if}
					{#if tx.memo}<div class="!items-start"><dt>Memo</dt><dd class="line-clamp-4 text-left [overflow-wrap:anywhere] whitespace-pre-wrap">{tx.memo}</dd></div>{/if}
				</dl>
			</Section>
			{#if signers[0]}<AlsoBy account={signers[0]} hash={tx.hash} {now} />{/if}
		</div>
	</div>
</div>
