<script lang="ts">
	import { untrack } from 'svelte'
	import { SvelteSet } from 'svelte/reactivity'
	import { fade } from 'svelte/transition'
	import ConnectPrompt from '$lib/components/ConnectPrompt.svelte'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import { getOwned } from '$lib/features/nfts/api'
	import type { Recipient } from '$lib/features/portfolio/address'
	import { canSendEvm } from '$lib/injective/tx'
	import { ms } from '$lib/motion'
	import { resource } from '$lib/resource.svelte'
	import { balances, refreshBalances } from '$lib/stores/balances.svelte'
	import { loadTokens, tokenOf, tokens as registry, usdValue } from '$lib/tokens/tokens.svelte'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { nftRows, selectionOf, tokenRows } from '../holdings'
	import { Mover } from '../mover.svelte'
	import { planMove, summary } from '../plan'
	import { loadStuck } from '../stuck'
	import Move from './Move.svelte'
	import Stepper from './Stepper.svelte'
	import What from './What.svelte'
	import WhereTo from './WhereTo.svelte'

	// Everything in the connected wallet to a new address, in as few signatures as possible: where to, what, then the move.

	const STEPS = ['Where to', 'What', 'Move']
	let step = $state(0)
	let reach = $state(0)
	let text = $state('')
	let confirm = $state('')
	let recipient = $state<Recipient>()
	let moveAll = $state(false)
	const mover = new Mover()

	const inj = $derived(wallet.injectiveAddress)
	const evm = $derived(canSendEvm())
	const nftData = resource(
		() => inj && `move:nfts:${inj}`,
		() => getOwned(inj!),
		{ timeout: 45_000 },
	)
	const stuck = resource(
		() => inj && `move:stuck:${inj}`,
		() => loadStuck(inj!),
		{ timeout: 45_000 },
	)

	const tokens = $derived(tokenRows(balances.bank, balances.cw20, balances.evm, tokenOf, evm))
	/** Tokens that couldn't be read: without a word about them they'd be left behind. */
	const unread = $derived(
		balances.partial ? ''
		: !balances.updatedAt ? balances.error && 'your tokens'
		: balances.missing.length ? `your ${balances.missing.map((part) => (part === 'cw20' ? 'CW20' : 'ERC-20')).join(' and ')} tokens`
		: '',
	)
	const nfts = $derived(nftRows(nftData.value ?? [], evm))
	const rows = $derived([...tokens, ...nfts])

	// The token list says which tokens are listed (and their prices). If it can't load, the rows show without it.
	$effect(() => void (registry.loaded || loadTokens()))
	const listReady = $derived(registry.loaded || !!registry.error)

	// Each row starts as it says (all on, unlisted tokens off) the first time it shows; after that it's the user's choice.
	const chosen = new SvelteSet<string>()
	const seen = new Set<string>()
	// (A token's row waits for the token list: until then every token looks unlisted.)
	$effect(() => {
		if (!listReady) return
		for (const r of rows)
			if (!seen.has(r.key)) {
				seen.add(r.key)
				if (r.on) untrack(() => chosen.add(r.key))
			}
	})

	// Another account starts over.
	$effect(() => {
		void inj
		untrack(() => {
			step = reach = 0
			text = confirm = ''
			recipient = undefined
			chosen.clear()
			seen.clear()
			mover.reset()
		})
	})

	const plan = $derived(planMove(selectionOf(rows, chosen)))
	const worth = $derived(tokens.filter((r) => chosen.has(r.key) && r.denom).reduce((sum, r) => sum + (usdValue(r.denom!, r.amount) ?? 0), 0))

	function pick(i: number) {
		if (i <= reach) go(i)
	}
	function go(i: number) {
		step = i
		reach = Math.max(reach, i)
		if (i === 2) void check()
	}

	function check() {
		if (!recipient || !inj || !wallet.evmAddress || mover.phase === 'sending') return
		return mover.check(plan, { from: inj, fromEvm: wallet.evmAddress, to: recipient.inj, toEvm: recipient.evm }, moveAll)
	}

	async function move() {
		await mover.send()
		void nftData.refresh()
	}

	async function goOn() {
		// What's left, as the wallet holds it now: what already moved isn't planned again.
		await Promise.all([refreshBalances(), nftData.refresh()])
		await check()
		if (mover.phase === 'ready') await move()
	}

	function chose(r: Recipient) {
		// Another address: the plan (and anything checked for the old one) starts over.
		if (recipient?.inj !== r.inj) mover.reset()
		recipient = r
		go(1)
	}
</script>

<svelte:head><title>Move wallet · Injective Tools</title></svelte:head>

<PageHeader title="Move wallet" />

<div class="mx-auto flex w-full max-w-2xl flex-col gap-3">
	{#if !inj}
		<div class="surface">
			<ConnectPrompt what="move everything to a new address" class="py-14" />
		</div>
	{:else}
		<section class="surface overflow-clip">
			<Stepper steps={STEPS} {step} {reach} onpick={pick} />
			{#key step}
				<div in:fade={{ duration: ms(150) }}>
					{#if step === 0}
						<WhereTo bind:text bind:confirm oncontinue={chose} />
					{:else if step === 1}
						<What {tokens} tokensReady={!!balances.updatedAt && !balances.partial && listReady} {unread} {nfts} {nftData} {stuck} {chosen} {worth} bind:moveAll summary={summary(plan)} oncontinue={() => go(2)} />
					{:else if recipient}
						<Move {mover} {recipient} {worth} onmove={move} ongoon={goOn} oncheck={check} />
					{/if}
				</div>
			{/key}
		</section>
	{/if}
</div>
