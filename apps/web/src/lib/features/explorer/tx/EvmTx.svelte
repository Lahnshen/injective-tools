<script lang="ts">
	import { untrack } from 'svelte'
	import Figure from '$lib/components/Figure.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import Section from '$lib/components/Section.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import { fmtPct, fmtRaw, fmtSmall, fmtUsd, toHuman } from '$lib/format'
	import { INJ_DECIMALS, INJ_DENOM } from '$lib/injective/config'
	import { resource, settled } from '$lib/resource.svelte'
	import { usdValue } from '$lib/tokens/tokens.svelte'
	import type { ExplorerTxDetail } from '../api'
	import { blockscoutTx, evmStateDiff, evmTrace, feePaid, txTypeName, type BsToken, type BsTx, type EvmTx, type TraceCall } from '../evm'
	import { bridgeCall } from '../describe/cctp'
	import { nftSend } from '../describe/nft-calls'
	import { permit2Call } from '../describe/permit2'
	import { describeTx } from '../describe/registry'
	import type { Description } from '../describe/types'
	import { evmAction, tokenFromTransfers } from '../evm-action'
	import { registryToken } from '../evm-token'
	import { revertReason } from '../evm-tx/revert'
	import { decodeCall, decodeStandard, methodName, signaturesOf } from '../signatures'
	import Logs from '../evm-tx/Logs.svelte'
	import { LINK, blockPath, height, parseAddress, txPath } from '../links'
	import AddressPart from '../parts/AddressPart.svelte'
	import Parts from '../parts/Parts.svelte'
	import { txIcon } from '../tx-icon'
	import AlsoBy from './AlsoBy.svelte'
	import Cell from './Cell.svelte'
	import { evmMoves, gasText, latestHeight } from './data'
	import EvmInput from './EvmInput.svelte'
	import { receiptLogs } from './evm-logs'
	import InternalCalls from './InternalCalls.svelte'
	import Moved from './Moved.svelte'
	import StateDiff from './StateDiff.svelte'
	import Summary from './Summary.svelte'

	// An EVM transaction, from the node: the summary (what it does, how it ended, fee, gas, block, method), what moved
	// (its Cosmos twin's bank moves and its logs' transfers), then its input, logs, internal calls and state changes in
	// tabs beside its details and the sender's other transactions. The input is decoded by Blockscout when it answers
	// (it knows parameter names), else as a standard token call, else with the signature database's name for its
	// selector; without any, it is the method id and the hex. Props: tx, cosmos? (its Cosmos twin), now (ms).
	let { tx, cosmos, now }: { tx: EvmTx; cosmos?: ExplorerTxDetail; now: number } = $props()

	const mined = $derived(tx.receipt !== undefined)
	const failed = $derived(!!tx.receipt && !tx.receipt.success)

	// Blockscout's view: undefined while asked, null when it has none or can't say.
	const blockscout = resource(
		() => `explorer:bs-tx:${tx.hash}`,
		async (signal) => (await blockscoutTx(tx.hash, signal)) ?? null,
	)
	const details = $derived(settled(blockscout))

	/** The called contract as a token: from Blockscout's transfers, else the app's registry. */
	const token = $derived.by((): BsToken | null => {
		const moved = tokenFromTransfers(details, tx.to)
		if (moved) return moved
		const known = tx.to ? registryToken(tx.to) : undefined
		return known && tx.to ? { address_hash: tx.to, name: known.name, symbol: known.symbol, type: 'ERC-20', decimals: String(known.decimals) } : null
	})
	// Without Blockscout's decoding, the Cosmos twin's describer words it: it knows Choice's swaps, wINJ, the precompiles.
	let described = $state.raw<Description | null>()
	$effect(() => {
		const twin = cosmos
		let live = true
		described = undefined
		if (!twin) return void (described = null)
		untrack(() => describeTx(twin)).then(
			(list) => live && (described = list[0] && !list[0].generic && list[0].summary.length ? list[0] : null),
			() => live && (described = null),
		)
		return () => (live = false)
	})
	// The input decoded: Blockscout's, else a standard call's, else with the database's signature (asked only then).
	const selector = $derived(tx.to && tx.input.length >= 10 ? tx.input.slice(0, 10).toLowerCase() : undefined)
	const standard = $derived(selector ? decodeStandard(tx.input) : null)
	const lookup = $derived(!!selector && !standard && details !== undefined && !details?.decoded_input)
	const signature = resource(
		() => (lookup ? `explorer:signature:${selector}` : undefined),
		async () => (await signaturesOf({ functions: [selector!] })).functions[selector!] ?? null,
	)
	/** undefined while it may still come; null when nobody decodes it. */
	const decoded = $derived.by((): BsTx['decoded_input'] | undefined => {
		if (details?.decoded_input) return details.decoded_input
		if (standard) return standard
		if (!selector) return null
		if (details === undefined) return undefined
		if (signature.value === undefined) return signature.error ? null : undefined
		return signature.value ? decodeCall(tx.input, signature.value) : null
	})
	/** The function's name by any of the three, even when its arguments don't decode with it. */
	const knownName = $derived(details?.decoded_input ? undefined : decoded ? methodName(decoded.method_call) : signature.value ? methodName(signature.value) : undefined)
	// A plain send words itself at once; a call waits for Blockscout's answer (or its failure) rather than changing.
	const ready = $derived(tx.input === '0x' || (details !== undefined && (!!details?.decoded_input || (described !== undefined && (!!described || decoded !== undefined)))))
	const action = $derived.by(() => {
		if (!ready) return []
		// What Permit2 is asked to allow, where Circle's bridge takes USDC, and how many NFTs go in a batch, are only in the
		// describer's words, decoded or not.
		if (tx.input !== '0x' && described && (!details?.decoded_input || permit2Call(tx) || bridgeCall(tx) || nftSend(tx.input))) return [described.summary]
		return evmAction(tx, details ?? null, token, knownName)
	})
	const method = $derived(details?.method || knownName || (tx.input === '0x' ? 'Transfer' : !tx.to ? 'Create contract' : (described?.title ?? tx.input.slice(0, 10))))
	// The describer's title first, as in the lists; one that only says it's a call says less than the function's name.
	const icon = $derived.by(() => {
		const first = action[0]?.find((p) => p.kind === 'text')
		const title = described?.title === 'Call contract' ? undefined : described?.title
		return txIcon([title, /^0x/.test(method) && first?.kind === 'text' ? first.text.trim() : method], 'injective.evm')
	})
	const LINES = 3

	const result = $derived((details as { result?: string } | null | undefined)?.result)
	const reason = $derived(failed ? revertReason(details?.revert_reason, result, cosmos?.error_log) : undefined)

	const latest = resource(() => 'explorer:latest-height', latestHeight)
	const fee = $derived(tx.receipt ? feePaid(tx.gasLimit, tx.gasPrice) : undefined)
	const gasShare = $derived(tx.receipt && tx.gasLimit > 0n ? Number(tx.receipt.gasUsed) / Number(tx.gasLimit) : undefined)

	const moves = $derived(evmMoves(tx, cosmos))
	const key = (a: string) => parseAddress(a)?.evm ?? a
	const sender = $derived(parseAddress(tx.from)?.injective)

	// The tabs: what the node can trace is read once the transaction is mined; the state only when its tab opens.
	const logs = $derived(receiptLogs(tx.receipt?.logs ?? []))
	const trace = resource(
		() => (mined ? `explorer:trace:${tx.hash}` : undefined),
		(signal) => evmTrace(tx.hash, signal),
	)
	/** The calls under the transaction's own, in the order they ran, with their depth. */
	const calls = $derived.by(() => {
		const out: { call: TraceCall; depth: number }[] = []
		const walk = (c: TraceCall, depth: number) => {
			if (depth > 0) out.push({ call: c, depth })
			for (const child of c.calls ?? []) walk(child, depth + 1)
		}
		if (trace.value) walk(trace.value, 0)
		return out
	})
	let tab = $state('input')
	const changes = resource(
		() => (mined && tab === 'state' ? `explorer:state:${tx.hash}` : undefined),
		(signal) => evmStateDiff(tx.hash, signal),
	)
	const logTokens = $derived(
		new Map(
			logs.flatMap((l) => {
				const t = registryToken(l.address.hash)
				return t ? [[l.address.hash.toLowerCase(), { address_hash: l.address.hash, name: t.name, symbol: t.symbol, type: 'ERC-20', decimals: String(t.decimals) } as BsToken]] : []
			}),
		),
	)
	const options = $derived([
		{ value: 'input', label: 'Input' },
		...(mined ? [{ value: 'logs', label: 'Logs', count: logs.length }] : []),
		...(mined ? [{ value: 'internal', label: 'Internal', count: trace.value ? calls.length : undefined }] : []),
		...(mined ? [{ value: 'state', label: 'State' }] : []),
	])
	const inj = (raw: bigint) => `${fmtSmall(toHuman(raw, INJ_DECIMALS))} INJ`
</script>

{#snippet sentence()}
	{#each action.slice(0, LINES) as line, i (i)}<div><Parts parts={line} headline /></div>{/each}
	{#if action.length > LINES}<div class="text-muted-foreground text-xs leading-5">+{action.length - LINES} more</div>{/if}
{/snippet}

{#snippet cells()}
	<Cell label="Fee">
		{#if fee !== undefined}<span title="{toHuman(fee, INJ_DECIMALS)} INJ"><Figure value={inj(fee)} /></span>{:else}–{/if}
		{#snippet sub()}{fee !== undefined ? fmtUsd(usdValue(INJ_DENOM, fee)) : 'Not mined yet'}{/snippet}
	</Cell>
	<Cell label="Gas">
		{gasShare === undefined ? '–' : fmtPct(gasShare, 0)}
		{#snippet sub()}
			{#if gasShare !== undefined}<Meter value={gasShare} label="Share of the gas limit used" size="sm" class="w-10 shrink-0" />{/if}
			<span class="truncate">{tx.receipt ? gasText(tx.receipt.gasUsed, tx.gasLimit) : `Limit ${tx.gasLimit.toLocaleString('en-US')}`}</span>
		{/snippet}
	</Cell>
	<Cell label="Block">
		{#if tx.blockNumber !== undefined}<a href={blockPath(tx.blockNumber)} class={LINK}>{height(tx.blockNumber)}</a>{:else}Pending{/if}
		{#snippet sub()}
			{#if tx.blockNumber !== undefined && latest.value && latest.value >= tx.blockNumber}{(latest.value - tx.blockNumber).toLocaleString('en-US')} blocks ago{:else}&nbsp;{/if}
		{/snippet}
	</Cell>
	<Cell label="Method" loading={!ready}>
		<span class={/^0x[0-9a-f]{8}$/i.test(method) ? 'font-mono text-[15px]' : undefined} title={decoded?.method_call ?? signature.value ?? undefined}>{method}</span>
		{#snippet sub()}Nonce {tx.nonce.toLocaleString('en-US')}{/snippet}
	</Cell>
{/snippet}

{#snippet tabs()}
	<SegmentedTabs size="text" label="Input, logs and calls" {options} value={tab} onchange={(v) => (tab = v)} />
{/snippet}

<div class="flex flex-col gap-3">
	<Summary
		status={!tx.receipt ? 'pending' : failed ? 'failed' : 'success'}
		time={tx.time}
		{now}
		{icon}
		sentence={ready ? sentence : undefined}
		{reason}
		log={failed ? cosmos?.error_log : undefined}
		signers={[tx.from]}
		hash={tx.hash}
		{cells}
	/>

	<Moved {moves} signers={[tx.from]} {key} />

	<div class="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_20rem]">
		<Section header={tabs}>
			{#if tab === 'input'}
				<EvmInput {tx} {decoded} {token} />
			{:else if tab === 'logs'}
				{#if logs.length}<Logs {logs} tokens={logTokens} />{:else}<p class="text-muted-foreground px-3 py-2.5 text-xs">No logs.</p>{/if}
			{:else if tab === 'internal'}
				{#if trace.error && !trace.value}<LoadError what="the internal calls" error={trace.error} onretry={() => trace.refresh()} />
				{:else if !trace.value}
					{#each { length: 3 }, i (i)}<div class="flex h-9 items-center border-b px-3 last:border-0"><span class="skeleton h-3.5 w-full"></span></div>{/each}
				{:else if calls.length}<InternalCalls {calls} />
				{:else}<p class="text-muted-foreground px-3 py-2.5 text-xs">No internal calls.</p>{/if}
			{:else if changes.error && !changes.value}
				<LoadError what="the state changes" error={changes.error} onretry={() => changes.refresh()} />
			{:else if !changes.value}
				{#each { length: 3 }, i (i)}<div class="flex h-9 items-center border-b px-3 last:border-0"><span class="skeleton h-3.5 w-full"></span></div>{/each}
			{:else}
				<StateDiff diff={changes.value} />
			{/if}
		</Section>

		<div class="flex min-w-0 flex-col gap-3">
			<Section title="Details">
				<dl class="rows px-3 py-2.5">
					<div><dt>From</dt><dd class="truncate"><AddressPart address={tx.from} /></dd></div>
					{#if tx.to}<div><dt>To</dt><dd class="truncate"><AddressPart address={tx.to} /></dd></div>
					{:else if tx.receipt?.contractAddress}<div><dt>Created</dt><dd class="truncate"><AddressPart address={tx.receipt.contractAddress} /></dd></div>{/if}
					{#if tx.value > 0n}<div><dt>Value</dt><dd title="{toHuman(tx.value, INJ_DECIMALS)} INJ">{fmtRaw(tx.value, INJ_DECIMALS)} INJ</dd></div>{/if}
					<div><dt>Gas price</dt><dd>{toHuman(tx.gasPrice, 9)} Gwei</dd></div>
					<div><dt>Nonce</dt><dd>{tx.nonce}</dd></div>
					<div><dt>Type</dt><dd title="Type {tx.type}">{txTypeName(tx.type)}</dd></div>
					{#if tx.position !== undefined}<div><dt>Position in block</dt><dd>{tx.position + 1}</dd></div>{/if}
					{#if cosmos}<div><dt>Cosmos tx</dt><dd class="truncate"><a href={txPath(cosmos.hash)} class={[LINK, 'font-mono text-[11px]']} title={cosmos.hash}>{cosmos.hash.slice(0, 10)}…{cosmos.hash.slice(-6)}</a></dd></div>{/if}
				</dl>
			</Section>
			{#if sender}<AlsoBy account={sender} hash={cosmos?.hash ?? tx.hash} {now} />{/if}
		</div>
	</div>
</div>
