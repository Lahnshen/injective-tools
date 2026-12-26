<script lang="ts">
	import { untrack } from 'svelte'
	import { getAddress } from 'viem'
	import Modal from '$lib/components/Modal.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import Steps, { type StepState } from '$lib/components/Steps.svelte'
	import { Button } from '$lib/components/ui/button'
	import { Spinner } from '$lib/components/ui/spinner'
	import RecipientField from '$lib/features/portfolio/components/RecipientField.svelte'
	import { Mover, type JobState } from '$lib/features/move-wallet/mover.svelte'
	import { planMove, type Nft } from '$lib/features/move-wallet/plan'
	import { txUrl } from '$lib/injective/config'
	import { canSendEvm } from '$lib/injective/tx'
	import { toast } from '$lib/stores/toasts.svelte'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { getOwned, safeImage } from './api'
	import NftThumb from './NftThumb.svelte'
	import { NftRecipient } from './recipient.svelte'
	import RecipientNotices from './RecipientNotices.svelte'
	import type { OwnedNft } from './types'

	// Sends several NFTs the connected account holds to one recipient, each collection in one transaction (a batch call;
	// CW721s together in one Cosmos transaction). Move wallet's engine does the work: every transaction is checked before
	// the first is signed, NFTs a collection refuses are named and left out (nothing goes until the button is pressed
	// again), then they go out one after the other, a step each. A rejected signature or a failure stops it; "Go on" reads
	// what the wallet still holds and sends that: nothing is ever sent twice. While it's at work only the close button
	// closes it: the transaction under way is then followed to its end, and the wallet isn't asked for the rest.
	// Props: bind:open, items (two or more), onDone(gone) (what left the account, once all of it went, or when it's closed
	// after some did).
	interface Props {
		open: boolean
		items: OwnedNft[]
		onDone: (gone: OwnedNft[]) => void
	}
	let { open = $bindable(false), items, onDone }: Props = $props()

	const PICTURES = 6
	const STATE: Record<JobState, StepState> = { waiting: 'todo', confirm: 'active', sent: 'active', done: 'done', failed: 'error', unconfirmed: 'waiting', skipped: 'skipped' }
	const WORDS: Record<JobState, string> = { waiting: 'Waiting', confirm: 'Confirm in your wallet', sent: 'Sent', done: 'Done', failed: 'Failed', unconfirmed: 'Not confirmed yet', skipped: 'Skipped' }

	let mover = $state.raw(new Mover())
	/** What this run sends: the items it was opened with. */
	let run = $state.raw<OwnedNft[]>([])
	const to = new NftRecipient(() => run.every((n) => n.standard === 'cw721'))
	const evmBlocked = $derived(run.some((n) => n.standard !== 'cw721') && !canSendEvm())

	const keyOf = (n: { collection: string; tokenId: string }) => `${n.collection.toLowerCase()}|${n.tokenId}`
	const asNft = (n: OwnedNft): Nft => ({
		standard: n.standard,
		collection: n.standard === 'cw721' ? n.collection : getAddress(n.collection),
		collectionName: n.collectionName,
		tokenId: n.tokenId,
		name: n.name,
		amount: BigInt(n.amount),
	})
	const planFor = (list: OwnedNft[]) => {
		const nfts = list.map(asNft)
		return planMove({ coins: [], cw20: [], erc20: [], inj: false, cw721: nfts.filter((n) => n.standard === 'cw721'), evmNfts: nfts.filter((n) => n.standard !== 'cw721') })
	}
	const plan = $derived(planFor(run))

	// "MASKED 8, Hobos 3, Panda Warrior 1", in the order they're shown.
	const collections = $derived.by(() => {
		const counts = new Map<string, number>()
		for (const n of run) counts.set(n.collectionName, (counts.get(n.collectionName) ?? 0) + 1)
		return [...counts].map(([name, n]) => `${name} ${n}`).join(', ')
	})
	const signatures = $derived(
		plan.length < 2 ? '' : plan.length === new Set(run.map((n) => n.collection.toLowerCase())).size ? `${plan.length} signatures, one per collection` : `${plan.length} signatures`,
	)

	const busy = $derived(mover.phase === 'checking' || mover.phase === 'sending')
	/** Checked once: the recipient is fixed, and the steps show. */
	const locked = $derived(mover.phase !== 'idle' || mover.jobs.length > 0)
	const steps = $derived(mover.jobs.map((j) => ({ label: j.label.replace(/^Send /, ''), state: STATE[j.state], sub: j.error, job: j })))
	const waiting = $derived(mover.jobs.filter((j) => j.state === 'waiting'))
	const waitingNfts = $derived(waiting.reduce((n, j) => n + (j.tx.kind === 'cosmos' || 'nfts' in j.tx ? j.tx.nfts.length : 0), 0))
	const doneJobs = $derived(mover.jobs.filter((j) => j.state === 'done'))

	/** "MASKED #3 (locked)": the collection's reason, when it gave one. */
	const refusedText = (l: { label: string; why: string }) => {
		const reason = l.why.replace(/^It would refuse this transfer[.:]?\s*/, '').replace(/\.$/, '')
		return reason ? `${l.label} (${reason})` : l.label
	}

	/** The items the transactions that went through carried. */
	function sentSoFar(): OwnedNft[] {
		const done = new Set(doneJobs.flatMap((j) => (j.tx.kind === 'cosmos' || 'nfts' in j.tx ? j.tx.nfts.map(keyOf) : [])))
		return run.filter((n) => done.has(keyOf(n)))
	}

	// Each time it opens: a new start, unless the last run is still sending, which it shows again. Closed (by its button, or
	// because the wallet switched accounts), a run ends after the transaction under way, and a check leads to nothing.
	$effect.pre(() => {
		const opened = open
		const next = items
		untrack(() => {
			if (!opened) return mover.stop()
			if (mover.phase === 'sending') return
			mover = new Mover()
			to.reset()
			run = next
		})
	})

	/** Tells the portfolio what left the account (nothing, when it was sent to itself). */
	const report = (sent: OwnedNft[]) => onDone(to.self ? [] : sent)

	/** Closed after some went: the portfolio learns what (while it's still sending, once that's over). */
	function setOpen(next: boolean) {
		if (!next && open && !busy && doneJobs.length && mover.phase !== 'finished') report(sentSoFar())
		open = next
	}

	// (A function: TypeScript would hold on to the phase it saw before the check.)
	const readyToSend = () => mover.phase === 'ready' && waiting.length > 0

	async function check(list: OwnedNft[]) {
		const r = to.recipient!
		await mover.check(planFor(list), { from: wallet.injectiveAddress!, fromEvm: wallet.evmAddress!, to: r.inj, toEvm: r.evm }, false)
	}

	async function start() {
		const mine = mover
		await check(run)
		// NFTs left out wait for the user to agree to send the others.
		if (open && mine === mover && readyToSend() && !mover.leftOut.length) await send()
	}

	async function send() {
		await mover.send()
		// Stopped while it's open: the dialog says why, and what's left can still go.
		if (open && mover.phase !== 'finished') return
		const sent = sentSoFar()
		const only = doneJobs.length === 1 ? doneJobs[0]!.hash : undefined
		if (sent.length) toast({ kind: 'success', title: `${sent.length} ${sent.length === 1 ? 'NFT' : 'NFTs'} sent`, href: only ? txUrl(only) : undefined })
		const stuck = mover.jobs.find((j) => j.state === 'failed' || j.state === 'unconfirmed')
		if (stuck)
			toast(
				stuck.state === 'failed'
					? { kind: 'error', title: 'NFTs not sent', body: stuck.error }
					: { kind: 'info', title: 'Not confirmed yet', body: 'It may still go through: check it before trying again.', href: stuck.hash && txUrl(stuck.hash) },
				30_000,
			)
		open = false
		if (sent.length) report(sent)
	}

	async function goOn() {
		// What's left, as the wallet holds it now: what went through (noted by the mover) isn't listed any more.
		const mine = mover
		mine.phase = 'checking'
		let held: OwnedNft[]
		try {
			held = await getOwned(wallet.injectiveAddress!)
		} catch (err) {
			mine.error = `Couldn’t read your NFTs: ${err instanceof Error ? err.message : String(err)}`
			mine.phase = 'stopped'
			return
		}
		if (mine !== mover) return
		const still = new Set(held.map(keyOf))
		await check(run.filter((n) => still.has(keyOf(n))))
		// Those the collection refuses were agreed to be left out already.
		if (open && mine === mover && readyToSend()) await send()
	}
</script>

<Modal bind:open={() => open, setOpen} title="Send {run.length} NFTs" dismissible={!busy}>
	<div class="flex flex-col gap-3">
		<!-- What goes: the first pictures, then the collections with their counts. -->
		<div class="tile flex flex-col gap-2 p-3">
			<div class="flex items-center gap-1.5">
				{#each run.slice(0, PICTURES) as n (keyOf(n))}
					<span class="block size-9 shrink-0" title={n.name}><NftThumb image={safeImage(n.image)} eager /></span>
				{/each}
				{#if run.length > PICTURES}<span class="text-muted-foreground ml-1 text-xs tabular-nums">+{run.length - PICTURES}</span>{/if}
			</div>
			<p class="text-muted-foreground line-clamp-2 text-xs leading-4" title={collections}>{collections}</p>
		</div>

		{#if locked && to.recipient}
			<div class="tile p-3">
				<p class="text-muted-foreground text-xs leading-4">To</p>
				<p class="mt-1.5 truncate font-mono text-sm leading-6" title={to.recipient.inj}>{to.text.trim()}</p>
			</div>
		{:else}
			<RecipientField bind:text={to.text} refused={to.refused} />
			<RecipientNotices {to} {evmBlocked} />
		{/if}

		{#if steps.length}
			<Steps {steps} label="Transactions" numbered class="px-0">
				{#snippet end(step)}
					{@const j = step.job}
					{#if j.hash && (j.state === 'done' || j.state === 'sent' || j.state === 'unconfirmed')}
						<a href={txUrl(j.hash)} class="hover:text-foreground underline-offset-2 hover:underline">{WORDS[j.state]}</a>
					{:else}
						{WORDS[j.state]}
					{/if}
				{/snippet}
			</Steps>
		{/if}

		{#if mover.leftOut.length}
			<Notice tone="warning">Left out, the collection refuses {mover.leftOut.length === 1 ? 'it' : 'them'}: {mover.leftOut.map(refusedText).join(', ')}.</Notice>
		{/if}
		{#if mover.error}
			<Notice tone="destructive">{mover.error}</Notice>
		{/if}

		<div class="flex flex-col gap-1.5">
			{#if mover.phase === 'checking'}
				<Button size="lg" class="w-full" disabled><Spinner class="size-4" />Checking…</Button>
			{:else if mover.phase === 'sending'}
				<Button size="lg" class="w-full" disabled><Spinner class="size-4" />Confirm in your wallet</Button>
			{:else if mover.phase === 'stopped'}
				<Button size="lg" class="w-full" onclick={goOn}>Go on</Button>
			{:else if mover.phase === 'ready'}
				<Button size="lg" class="w-full" disabled={!waitingNfts} onclick={send}>{waitingNfts ? `Send the other ${waitingNfts}` : 'Nothing to send'}</Button>
			{:else}
				{@const reason = evmBlocked ? 'Needs an EVM wallet' : (to.entry ?? to.pending)}
				<Button size="lg" class="w-full" disabled={!!reason} onclick={start}>{reason ?? `Send ${run.length} NFTs`}</Button>
				{#if signatures}<p class="text-muted-foreground text-center text-xs">{signatures}</p>{/if}
			{/if}
		</div>
	</div>
</Modal>
