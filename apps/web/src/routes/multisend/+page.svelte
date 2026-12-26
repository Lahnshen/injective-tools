<script lang="ts">
	import IconTile from '$lib/components/IconTile.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import Widget from '$lib/components/Widget.svelte'
	import { Button } from '$lib/components/ui/button'
	import { Spinner } from '$lib/components/ui/spinner'
	import { download } from '$lib/features/multisend/components/files'
	import Progress from '$lib/features/multisend/components/Progress.svelte'
	import RecipientsCard from '$lib/features/multisend/components/RecipientsCard.svelte'
	import SendBar from '$lib/features/multisend/components/SendBar.svelte'
	import Summary, { type TokenTotal } from '$lib/features/multisend/components/Summary.svelte'
	import { takeHandOver } from '$lib/features/multisend/handoff'
	import { FAUCET, network } from '$lib/features/multisend/network.svelte'
	import { resolveToken } from '$lib/features/multisend/parse'
	import { peopleIn, reportCsv, totals } from '$lib/features/multisend/plan'
	import { checkRows, newRow } from '$lib/features/multisend/rows'
	import { draft, planSend, roughPlan, sending } from '$lib/features/multisend/send.svelte'
	import type { Batch } from '$lib/features/multisend/types'
	import { toBase } from '$lib/format'
	import CheckIcon from '$lib/icons/check-line.svelte'
	import { INJ_DENOM, MAINNET, TESTNET } from '$lib/injective/config'
	import { spendable } from '$lib/injective/gas'
	import { tokens } from '$lib/tokens/tokens.svelte'
	import { connected, openWalletPicker, wallet } from '$lib/wallet/wallet.svelte'
	import { untrack } from 'svelte'

	// /multisend: pay many addresses at once. The table is checked as it's edited, checked against the wallet's balances,
	// and planned into as few transactions as the chain takes (nearly always one) by simulating them, which gives the fee
	// too. Then they're sent, one after another when there are several. A failed or rejected transaction stops the send;
	// Retry goes on from there. From its start to "New multisend" the table is locked. "Try on testnet" does all of it on
	// Injective's testnet.
	const PLAN_DELAY_MS = 500
	const TESTNET_REFRESH_MS = 15_000

	// A list handed over by Token holders or the Balance checker: taken into the table once, when the page opens with
	// nothing being sent. It's never sent from here; Undo puts back the table that was there.
	let handed = $state(sending.started ? undefined : takeHandOver(draft))

	// The denoms the wallet holds, for imported token symbols (a symbol the wallet holds wins when several tokens share it).
	const held = $derived(new Set(network.held.filter((b) => b.amount !== '0').map((b) => b.denom)))
	const resolve = (text: string) => resolveToken(text, network.list, held)

	// Cached per row, so this stays fast on every keystroke even with 10,000 rows.
	const checked = $derived(checkRows(draft.rows, { mode: draft.mode, sameAmount: draft.sameAmount, denom: draft.denom, tokenOf: network.tokenOf }))

	/** What's to be planned, as text: the same list again (prices refreshed, say) isn't planned anew. */
	const memo = $derived(draft.memo.trim())
	const wanted = $derived([wallet.injectiveAddress, wallet.kind, network.net.id, memo, ...checked.recipients.map((r) => `${r.address} ${r.denom} ${r.amount}`)].join('\n'))
	let plan = $state.raw<{ of: string; batches: Batch[]; fee: bigint } | { of: string; error: string }>()
	/** The plan for the list as it is now; undefined while it's being made. */
	const planned = $derived(plan?.of === wanted ? plan : undefined)
	const ready = $derived(planned && 'batches' in planned ? planned : undefined)
	const planError = $derived(planned && 'error' in planned ? planned.error : '')
	let attempt = $state(0)

	// Once a send has started it's its own batches that count, not the table.
	const batches = $derived(sending.started ? sending.batches : (ready?.batches ?? roughPlan(checked.recipients)))
	const recipients = $derived(sending.started ? sending.batches.flatMap((b) => b.recipients) : checked.recipients)
	/** Addresses to pay: fewer than the rows when some are listed more than once. */
	const count = $derived(peopleIn(recipients))
	const fixes = $derived(checked.problems.size)
	const sums = $derived(totals(recipients))
	/** What is still to send: everything before a send, the batches not sent yet during one. */
	const due = $derived(sending.started ? totals(sending.batches.flatMap((b, i) => (sending.states[i]?.status === 'done' ? [] : b.recipients))) : sums)
	/** A token the wallet can't pay, the fee aside (INJ keeps GAS_RESERVE for it). */
	const stockShort = $derived(network.known && [...due].some(([denom, need]) => need > spendable(denom, network.balanceOf(denom))))
	const amountOk = $derived(draft.mode === 'list' || (toBase(draft.sameAmount, network.tokenOf(draft.denom).decimals) ?? 0n) > 0n)
	/** Nothing but the plan is missing. */
	const sendable = $derived(!!wallet.injectiveAddress && network.loaded && network.known && count > 0 && !fixes && amountOk && !stockShort)
	/** The fee; it stays as it was while a send runs. */
	let fee = $state<bigint>()

	$effect(() => {
		void attempt
		const of = wanted
		if (sending.started) return
		fee = undefined
		if (!sendable) return
		const list = untrack(() => checked.recipients)
		const stop = new AbortController()
		const timer = setTimeout(async () => {
			try {
				const made = await planSend(list, memo, stop.signal)
				if (stop.signal.aborted) return
				plan = { of, ...made }
				fee = made.fee
			} catch (err) {
				if (!stop.signal.aborted) plan = { of, error: err instanceof Error ? err.message : String(err) }
			}
		}, PLAN_DELAY_MS)
		return () => {
			clearTimeout(timer)
			stop.abort()
		}
	})

	// The testnet balances, kept fresh like mainnet's (test INJ from the faucet shows up on its own).
	$effect(() => {
		if (!network.testnet || !wallet.injectiveAddress) return
		void network.refresh()
		const timer = setInterval(() => document.visibilityState === 'visible' && void network.refresh(), TESTNET_REFRESH_MS)
		return () => clearInterval(timer)
	})

	const tokenRows = $derived<TokenTotal[]>(
		[...sums].map(([denom, total]) => {
			const need = due.get(denom) ?? 0n
			const balance = network.balanceOf(denom)
			const available = spendable(denom, balance)
			// INJ pays the fee too, which can exceed the reserve on a long list.
			const short = network.known && (need > available || (denom === INJ_DENOM && need > 0n && need + (fee ?? 0n) > balance))
			return { denom, total, usd: network.usdValue(denom, total), available: network.known ? available : undefined, short }
		}),
	)
	const feeShort = $derived(network.known && fee !== undefined && !due.has(INJ_DENOM) && !sending.done && fee > network.balanceOf(INJ_DENOM))
	const shortDenom = $derived(tokenRows.find((r) => r.short)?.denom ?? (feeShort ? INJ_DENOM : undefined))

	const plural = (n: number, word: string) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`
	/** Why Send is disabled, in four words or fewer. Decimals come from the token list, so nothing goes out before it loads. */
	const reason = $derived(
		!network.loaded ? (tokens.error ? 'Token list unavailable' : 'Loading tokens…')
		: !count && !fixes ? 'Add recipients'
		: !amountOk ? 'Enter an amount'
		: fixes ? `Fix ${plural(fixes, 'row')}`
		: !network.known ? (network.testnet && network.error ? 'Testnet not answering' : 'Loading balances…')
		: shortDenom ? `Not enough ${network.tokenOf(shortDenom).symbol}`
		: !planned ? 'Checking…'
		: undefined,
	)

	async function send() {
		if (!connected()) return openWalletPicker()
		if (reason) return
		if (!ready) {
			plan = undefined
			attempt++
			return
		}
		await sending.start(ready.batches, memo)
	}

	function resume() {
		if (!connected()) return openWalletPicker()
		void sending.resume()
	}

	function split(i: number) {
		if (!connected()) return openWalletPicker()
		void sending.split(i)
	}

	// Unlocks the table without the rows already paid, so they can't be paid twice. The table was locked during the send,
	// so a recipient's line is still its row's position.
	async function startOver() {
		const paid = await sending.stop()
		if (!paid?.size) return
		const rest = draft.rows.filter((_, i) => !paid.has(i + 1))
		draft.rows = rest.length ? rest : [newRow()]
	}

	function newMultisend() {
		sending.reset()
		draft.rows = [newRow()]
		draft.sameAmount = ''
		draft.memo = ''
	}

	function switchNetwork() {
		if (sending.remaining) return
		// After a try on testnet the list is kept: it's the one to send for real. One paid on mainnet isn't sent twice.
		if (sending.done && network.testnet) sending.reset()
		else if (sending.done) newMultisend()
		network.net = network.testnet ? MAINNET : TESTNET
		// INJ is on both; other tokens aren't.
		if (draft.denom !== INJ_DENOM) {
			draft.denom = INJ_DENOM
			draft.sameAmount = ''
		}
	}

	// The Send button is at the end of a long list; from there on what matters is at the top.
	$effect(() => {
		if (sending.started) scrollTo({ top: 0 })
	})

	const saveReport = () => download('multisend-report.csv', reportCsv(sending.batches, sending.states, network.tokenOf))
	/** The transaction being dealt with, from 1, and what the button says about it. */
	const current = $derived(sending.states.findIndex((s) => s.status === 'sending' || s.status === 'unconfirmed') + 1 || 1)
	const activity = $derived(
		sending.phase === 'checking' ? 'Checking every transaction…'
		: sending.states[current - 1]?.status === 'unconfirmed' ? 'Looking it up…'
		: sending.batches.length === 1 ? 'Sending…'
		: `Sending ${current} of ${sending.batches.length}…`,
	)
	const onTestnet = $derived(network.testnet ? ' on testnet' : '')
	/** The share of the recipients paid so far, while a send is on. */
	const share = $derived.by(() => {
		if (!sending.started || !count) return undefined
		const paid = sending.batches.flatMap((b, i) => (sending.states[i]?.status === 'done' ? b.recipients : []))
		return peopleIn(paid) / count
	})
	const failed = $derived(sending.states.some((s) => s.status === 'failed'))
</script>

<svelte:head><title>Multisend · Injective Tools</title></svelte:head>

<!-- Batches left to send would stay unsent if the tab closed. -->
<svelte:window
	onbeforeunload={(event) => {
		if (sending.remaining) event.preventDefault()
	}}
/>

<div class="mx-auto w-full max-w-3xl">
	<PageHeader title="Multisend">
		{#snippet actions()}
			<Button variant="outline" size="sm" disabled={sending.remaining} onclick={switchNetwork}>{network.testnet ? 'Back to mainnet' : 'Try on testnet'}</Button>
		{/snippet}
	</PageHeader>

	<div class="flex flex-col gap-3">
		{#if network.testnet}
			<Notice tone="warning">
				You’re on testnet: nothing here has value.
				<a href={FAUCET} target="_blank" rel="noreferrer" class="font-medium text-inherit underline underline-offset-2 hover:no-underline">Get testnet INJ</a>
			</Notice>
		{/if}

		{#if handed && !sending.started}
			<Notice>
				{handed.count.toLocaleString('en-US')} {handed.count === 1 ? 'address' : 'addresses'} from {handed.from}{handed.dropped ? `, the first ${handed.count.toLocaleString('en-US')}` : ''}.
				<button type="button" class="font-medium text-inherit underline underline-offset-2 hover:no-underline" onclick={() => (handed?.undo(), (handed = undefined))}>Undo</button>
			</Notice>
		{/if}

		<!-- With recipients, the send's line stays in view while the table scrolls, its button at the right. -->
		{#if count}
			<SendBar recipients={count} tokens={tokenRows} transactions={batches.length} {fee} loading={!sending.started && sendable && !planned} {share}>
				{#snippet action()}
					{#if sending.done}
						<span class="text-success px-1.5 text-xs">Sent{onTestnet}</span>
					{:else if sending.running}
						<span class="text-muted-foreground flex items-center gap-1.5 px-1.5 text-xs"><Spinner class="size-3.5" />{activity}</span>
					{:else if sending.started}
						<Button size="sm" onclick={resume}>{!connected() ? 'Connect wallet' : failed ? 'Retry' : 'Continue'}</Button>
					{:else}
						<Button size="sm" disabled={connected() && !!reason} onclick={send}>
							{!connected() ? 'Connect wallet' : (reason ?? (planError ? 'Retry' : `Send${onTestnet}`))}
						</Button>
					{/if}
				{/snippet}
			</SendBar>
		{/if}

		<!-- Once a send has started (or a reload brought one back), how it goes comes first. -->
		<div class={[sending.started && 'order-last']}><RecipientsCard {checked} {resolve} locked={sending.started} /></div>

		<Widget>
			<!-- One token's total is in the line above. -->
			<Summary tokens={count && tokenRows.length > 1 ? tokenRows : []} locked={sending.started} />
			{#if sending.started}<Progress batches={sending.batches} states={sending.states} net={sending.net} running={sending.running} onsplit={split} />{/if}

			{#if planError && sendable && !sending.started}<Notice tone="destructive">{planError}</Notice>{/if}
			{#if sending.notice}<Notice tone="warning">{sending.notice}</Notice>{/if}
			{#if sending.remaining && !sending.saved}<Notice tone="warning">Your browser didn’t save this send. Keep this tab open until it’s done.</Notice>{/if}

			{#if sending.done}
				<div class="flex items-center gap-3 px-3 py-2">
					<IconTile icon={CheckIcon} class="bg-success/15 text-success inset-ring-success/20" />
					<p class="font-medium">Sent to {plural(count, 'recipient')} in {plural(sending.batches.length, 'transaction')}{onTestnet}</p>
				</div>
				<div class="grid grid-cols-2 gap-1">
					<Button variant="outline" size="lg" onclick={saveReport}>Download report</Button>
					<Button size="lg" onclick={newMultisend}>New multisend</Button>
				</div>
			{:else if sending.started && !sending.running}
				<!-- Retry or Continue is in the line above. -->
				<div class="flex items-center justify-between gap-3 px-3 py-1.5">
					<Button variant="ghost" size="xs" class="text-muted-foreground -ml-2" onclick={startOver} title="Unlocks the list, without the rows already paid">Start over</Button>
					{#if sending.states.some((s) => s.status === 'done')}
						<Button variant="ghost" size="xs" class="text-muted-foreground -mr-2" onclick={saveReport}>Download report</Button>
					{/if}
				</div>
			{:else if !count}
				<Button size="lg" class="w-full" disabled={connected() && !!reason} onclick={send}>
					{!connected() ? 'Connect wallet' : (reason ?? 'Add recipients')}
				</Button>
			{/if}
		</Widget>
	</div>
</div>
