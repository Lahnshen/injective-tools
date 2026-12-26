<script module lang="ts">
	import type { Output } from './abi'

	/** A read call's state: loading, its decoded outputs, or why it failed (the revert reason when it reverted). */
	export type CallState = { kind: 'idle' } | { kind: 'loading' } | { kind: 'done'; outputs: Output[] } | { kind: 'error'; message: string }
</script>

<script lang="ts">
	import CheckIcon from '$lib/icons/checkbox-circle-line.svelte'
	import ChevronRightIcon from '$lib/icons/arrow-right-s-line.svelte'
	import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/svelte/collapsible'
	import { untrack } from 'svelte'
	import type { Abi, Hex } from 'viem'
	import Badge from '$lib/components/Badge.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import { Button } from '$lib/components/ui/button'
	import { Spinner } from '$lib/components/ui/spinner'
	import { short, toBase, toHuman } from '$lib/format'
	import { EvmRevert, evmCall } from '$lib/injective/rpc'
	import { TxUnconfirmed, UserRejected, canSendEvm, readableTxError, sendEvmTx } from '$lib/injective/tx'
	import { connected, openWalletPicker, wallet } from '$lib/wallet/wallet.svelte'
	import { LINK, txPath } from '../links'
	import { decodeOutputs, encodeCall, formatValue, parseArg, revertReason, type ContractFn, type Shown } from './abi'
	import ArgInput from './ArgInput.svelte'
	import Value from './Value.svelte'

	// One function of the Read or Write view, numbered. A read without inputs is a plain row with its result (the list
	// calls them all at once and passes `result`). Any other function is a row that opens into its typed inputs (and a
	// value in INJ when payable) and a Query or Write button; the result, the revert reason, or the sent transaction's
	// hash shows below. A write first shows what it will send (contract, function, each argument, value) with the fields
	// locked; Send sends exactly that, through sendEvmTx() only.
	// Props: item, index (its number), address (the contract called: the proxy itself for "as proxy"), abi (for the
	// revert reasons), mode ('read' | 'write'), result? (a no-input read's state).
	interface Props {
		item: ContractFn
		index: number
		address: Hex
		abi: Abi
		mode: 'read' | 'write'
		result?: CallState
	}
	let { item, index, address, abi, mode, result }: Props = $props()

	const fn = $derived(item.fn)
	const uid = $props.id()
	const plain = $derived(mode === 'read' && fn.inputs.length === 0)

	let open = $state(false)
	// Keyed by signature in the list, so a row never changes function: its inputs start empty once.
	let texts = $state<string[]>(untrack(() => item.fn.inputs.map(() => '')))
	let valueText = $state('')
	let call = $state.raw<CallState>({ kind: 'idle' })
	let sending = $state(false)
	let sent = $state<string>()
	let sendError = $state('')
	/** The write being reviewed: what Send will send, fixed when Write was pressed. */
	let review = $state.raw<{ data: Hex; value: bigint; args: { name: string; type: string; shown: Shown }[] }>()

	const parsed = $derived(fn.inputs.map((p, i) => parseArg(p, texts[i] ?? '')))
	/** Errors shown under the fields: only for text typed (an empty field is told by the button). */
	const shownErrors = $derived(parsed.map((r, i) => (!r.ok && (texts[i] ?? '').trim() !== '' ? r.error : undefined)))
	const value = $derived(item.payable && valueText.trim() ? toBase(valueText, 18) : 0n)
	const valueError = $derived(value === undefined ? 'Not an amount' : undefined)
	const missing = $derived(parsed.some((r, i) => !r.ok && !(texts[i] ?? '').trim()))
	const invalid = $derived(shownErrors.some(Boolean) || !!valueError)
	const args = () => parsed.map((r) => (r.ok ? r.value : undefined))

	async function query() {
		if (missing || invalid || call.kind === 'loading') return
		call = { kind: 'loading' }
		try {
			const data = await evmCall(address, encodeCall(fn, args()))
			call = { kind: 'done', outputs: decodeOutputs(fn, data) }
		} catch (err) {
			call = { kind: 'error', message: err instanceof EvmRevert ? revertReason(abi, err) : err instanceof Error ? err.message : String(err) }
		}
	}

	/** Write: shows what will be sent; the fields lock until Send or Cancel. */
	function write() {
		if (!connected()) return openWalletPicker()
		if (!canSendEvm() || missing || invalid || sending || value === undefined) return
		sent = undefined
		sendError = ''
		const values = args()
		review = {
			data: encodeCall(fn, values),
			value,
			args: fn.inputs.map((p, i) => ({ name: p.name || `#${i}`, type: p.type, shown: formatValue(p, values[i]) })),
		}
	}

	async function send() {
		const pending = review
		if (!pending || sending) return
		sending = true
		try {
			const { txHash } = await sendEvmTx({ to: address, data: pending.data, value: pending.value || undefined })
			sent = txHash
			review = undefined
		} catch (err) {
			if (err instanceof UserRejected) return
			sendError = readableTxError(err instanceof Error ? err.message : String(err))
			if (err instanceof TxUnconfirmed) {
				sent = err.txHash
				review = undefined
			}
		} finally {
			sending = false
		}
	}

	// Another account (or none) connected while reviewing: start over.
	$effect(() => {
		void wallet.evmAddress
		review = undefined
	})

	const writeLabel = $derived(
		!connected() ? 'Connect wallet' : !canSendEvm() ? 'EVM wallet needed' : missing ? 'Fill in inputs' : invalid ? 'Fix inputs' : 'Write',
	)
	const queryLabel = $derived(missing ? 'Fill in inputs' : invalid ? 'Fix inputs' : 'Query')
</script>

{#snippet number()}
	<span class="text-muted-foreground w-6 shrink-0 text-xs tabular-nums">{index}.</span>
{/snippet}

{#snippet outcome(state: CallState | undefined)}
	{#if state?.kind === 'loading'}
		<span class="skeleton my-0.5 block h-4 w-32 rounded-md"></span>
	{:else if state?.kind === 'error'}
		<p class="text-destructive text-xs leading-4 [overflow-wrap:anywhere]">{state.message}</p>
	{:else if state?.kind === 'done'}
		{#if !state.outputs.length}
			<p class="text-muted-foreground text-xs">No return value</p>
		{/if}
		{#each state.outputs as output, i (i)}
			<div class="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
				{#if output.name}<span class="text-muted-foreground text-xs">{output.name}</span>{/if}
				<span class="min-w-0"><Value shown={output.shown} /></span>
				<span class="text-muted-foreground font-mono text-[11px]">{output.type}</span>
			</div>
		{/each}
	{/if}
{/snippet}

{#if plain}
	<li class="border-t px-3 py-2 leading-5">
		<div class="flex min-w-0 items-baseline gap-1.5">
			{@render number()}<span class="truncate font-medium" title={item.signature}>{item.label}</span>
		</div>
		<div class="ml-[1.875rem] min-w-0">{@render outcome(result)}</div>
	</li>
{:else}
	<li class="border-t">
		<Collapsible bind:open>
			<!-- min-h-0 and the resets: ui-sdk's default look gives a collapsible trigger a 32px minimum height and a fill. -->
			<CollapsibleTrigger
				class="hover:bg-foreground/[0.04] focus-visible:ring-ring text-foreground flex h-9 min-h-0 w-full items-center gap-1.5 rounded-none border-0 bg-transparent px-3 py-0 text-left text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-inset"
			>
				{@render number()}
				<span class="min-w-0 truncate font-medium" title={item.signature}>{item.label}</span>
				{#if item.payable}<Badge tone="warning">payable</Badge>{/if}
				<ChevronRightIcon class={['text-muted-foreground ml-auto size-3.5 shrink-0 transition-transform duration-150', open && 'rotate-90']} aria-hidden="true" />
			</CollapsibleTrigger>
			<CollapsiblePanel class="p-0">
				<!-- Its fields and answer on a tile, under the function's name. -->
				<div class="tile mr-3 mb-3 ml-[2.75rem] flex flex-col gap-2.5 p-3">
					{#each fn.inputs as param, i (i)}
						<ArgInput {param} bind:text={texts[i]} error={shownErrors[i]} id="{uid}-{i}" disabled={!!review} onsubmit={mode === 'read' ? query : undefined} />
					{/each}
					{#if mode === 'write' && item.payable}
						<div class="flex max-w-lg flex-col gap-1">
							<label for="{uid}-value" class="flex items-baseline gap-1.5 text-xs">value <span class="text-muted-foreground font-mono text-[11px]">INJ</span></label>
							<input
								id="{uid}-value"
								class="field h-8 text-xs tabular-nums disabled:opacity-60"
								placeholder="0"
								inputmode="decimal"
								autocomplete="off"
								aria-invalid={!!valueError}
								disabled={!!review}
								bind:value={valueText}
							/>
							{#if valueError}<span class="text-destructive text-xs">{valueError}</span>{/if}
						</div>
					{/if}

					{#if mode === 'read'}
						<div class="flex flex-col gap-2">
							<Button size="xs" variant="outline" class="w-fit" disabled={missing || invalid || call.kind === 'loading'} onclick={query}>
								{#if call.kind === 'loading'}<Spinner class="size-3" />{/if}{queryLabel}
							</Button>
							{#if call.kind !== 'idle'}<div class="min-w-0 leading-5">{@render outcome(call)}</div>{/if}
						</div>
					{:else}
						<div class="flex flex-col gap-2">
							{#if review}
								<!-- What Send sends, as it will be encoded. -->
								<div class="-mx-3 flex flex-col gap-1 border-t px-3 pt-2.5 text-xs leading-5">
									<p>
										<span class="text-muted-foreground">Calls</span> <span class="font-medium">{fn.name}</span>
										<span class="text-muted-foreground">on</span> <span class="font-mono" title={address}>{short(address)}</span>
									</p>
									{#each review.args as arg, i (i)}
										<div class="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
											<span class="text-muted-foreground">{arg.name}</span>
											<span class="min-w-0"><Value shown={arg.shown} /></span>
										</div>
									{/each}
									{#if item.payable}
										<p><span class="text-muted-foreground">Sends</span> <span class="tabular-nums">{toHuman(review.value, 18)} INJ</span></p>
									{/if}
								</div>
								<div class="flex gap-2">
									<Button size="xs" class="w-fit" disabled={sending} aria-busy={sending} onclick={send}>
										{#if sending}<Spinner class="size-3" />Confirm in wallet…{:else}Send{/if}
									</Button>
									<Button size="xs" variant="ghost" class="w-fit" disabled={sending} onclick={() => (review = undefined)}>Cancel</Button>
								</div>
							{:else}
								<Button size="xs" class="w-fit" disabled={connected() && (!canSendEvm() || missing || invalid)} onclick={write}>{writeLabel}</Button>
							{/if}
							{#if sent}
								<p class="flex min-w-0 items-center gap-1 text-xs">
									<CheckIcon class="text-success size-3.5 shrink-0" aria-hidden="true" />
									<span class="text-muted-foreground">Sent</span>
									<a href={txPath(sent)} class={[LINK, 'truncate font-mono']} title={sent}>{short(sent, 10, 8)}</a>
								</p>
							{/if}
							{#if sendError}<Notice tone="destructive">{sendError}</Notice>{/if}
						</div>
					{/if}
				</div>
			</CollapsiblePanel>
		</Collapsible>
	</li>
{/if}
