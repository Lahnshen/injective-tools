<script lang="ts">
	import { onDestroy, untrack } from 'svelte'
	import { flip } from 'svelte/animate'
	import { fade } from 'svelte/transition'
	import { getAddress } from 'viem'
	import { page } from '$app/state'
	import Address from '$lib/components/Address.svelte'
	import ConnectPrompt from '$lib/components/ConnectPrompt.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import { Button } from '$lib/components/ui/button'
	import { NftPicker } from '$lib/features/nfts/picker.svelte'
	import SendNfts from '$lib/features/nfts/SendNfts.svelte'
	import TransferModal from '$lib/features/nfts/TransferModal.svelte'
	import type { OwnedNft } from '$lib/features/nfts/types'
	import { followUnread } from '$lib/features/nfts/unread'
	import { short } from '$lib/format'
	import { INJ_DENOM } from '$lib/injective/config'
	import { ms } from '$lib/motion'
	import { afterTx as readSoon } from '$lib/poll'
	import { wide } from '$lib/page-bar.svelte'
	import { balances, refreshBalances } from '$lib/stores/balances.svelte'
	import { loadTokens, tokens } from '$lib/tokens/tokens.svelte'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import type { ActionKind } from '../actions'
	import { parseAccount, type Account } from '../address'
	import { piecesOf } from '../history'
	import { notCounted, walletRows, walletUsd } from '../networth'
	import { PortfolioSections, type SectionSlot } from '../sections.svelte'
	import { WatchedBalances } from '../watched.svelte'
	import AddressSearch from './AddressSearch.svelte'
	import Allocation from './Allocation.svelte'
	import ConvertModal from './ConvertModal.svelte'
	import Erc20Modal from './Erc20Modal.svelte'
	import NetWorth from './NetWorth.svelte'
	import PositionSection from './PositionSection.svelte'
	import SendModal from './SendModal.svelte'
	import Tokens from './Tokens.svelte'
	import WrapModal from './WrapModal.svelte'

	// The home page: everything an account holds on Injective, with values. The connected account, or any account with
	// ?address=inj1…|0x… (read-only: no actions). Net worth and what it's made of on top, then the wallet's tokens beside
	// the positions (staking, perps, lending…). Net worth = wallet tokens + every feature section (balances a section
	// already counts are counted there, once).

	const param = $derived(page.url.searchParams.get('address')?.trim() || undefined)
	const connectedAccount = $derived<Account | undefined>(
		wallet.injectiveAddress && wallet.evmAddress ? { injective: wallet.injectiveAddress, evm: getAddress(wallet.evmAddress) } : undefined,
	)
	const account = $derived(param ? parseAccount(param) : connectedAccount)
	const address = $derived(account?.injective)
	const own = $derived(!!address && address === wallet.injectiveAddress)

	const sections = new PortfolioSections()
	const watched = new WatchedBalances()

	// Everything again for another account; the connected account's balances come from the balances store.
	$effect(() => {
		const current = address
		const mine = own
		untrack(() => {
			if (!current) {
				sections.clear()
				watched.stop()
				return
			}
			sections.load(current)
			if (mine) watched.stop()
			else watched.watch(current)
		})
	})
	onDestroy(() => watched.stop())

	// Without the token list no amount here has its name, decimals or price: the page says so instead of showing them wrong.
	// Once it's in (a retry, or the list's own next try), the sections that were read without it are read again.
	const noTokens = $derived(!tokens.listed && !!tokens.error)
	let retrying = $state(false)
	let readWithout = false
	$effect(() => {
		if (noTokens) readWithout = true
		else if (tokens.loaded && readWithout) {
			readWithout = false
			untrack(() => address && sections.load(address))
		}
	})
	async function retryTokens() {
		retrying = true
		await loadTokens()
		retrying = false
	}

	// What's known first shows first: the bank's tokens before the CW20s and ERC-20s, and listed tokens before the ones only
	// the whole list names.
	const source = $derived(own ? balances : watched)
	const all = $derived([...source.bank, ...source.cw20, ...source.evm])
	const held = $derived(tokens.loaded ? all : all.filter((b) => tokens.byDenom[b.denom]))
	/** More of the wallet is on its way. */
	const partial = $derived(source.partial || held.length < all.length)
	const walletLoading = $derived(!tokens.listed || (own ? balances.updatedAt === 0 && !balances.error : !watched.loaded && !watched.error))
	const walletError = $derived(own ? balances.error : watched.error)
	const walletIn = $derived(!walletLoading && (!walletError || held.length > 0))

	const ready = $derived(sections.slots.flatMap((s) => (s.status === 'ready' && s.section ? [s.section] : [])))
	const rows = $derived(walletRows(held, ready))
	const inWallet = $derived(walletIn ? walletUsd(rows) : undefined)
	const total = $derived(inWallet === undefined ? undefined : inWallet + ready.reduce((sum, s) => sum + (s.usd ?? 0), 0))
	const pieces = $derived(walletIn ? piecesOf(rows, ready) : [])
	// Parts of the wallet the API couldn't read (and no earlier answer stands in for), and sections that failed.
	const unread = (part: 'cw20' | 'evm') => !source.partial && source.missing.includes(part) && !source[part].length
	const failed = $derived([
		...(unread('cw20') ? ['CW20 tokens'] : []),
		...(unread('evm') ? ['ERC-20 tokens'] : []),
		...notCounted(sections.slots),
	])
	const pending = $derived(sections.slots.some((s) => s.status === 'loading'))
	/** Holdings net worth leaves out for want of a price. (NFTs never count; an unverified token's row says what it is.) */
	const unpriced = $derived(
		rows.filter((r) => r.usd === undefined && r.token.verified && !r.countedIn).length +
			ready.filter((s) => s.key !== 'nfts').reduce((n, s) => n + s.holdings.filter((h) => h.usd === undefined).length, 0),
	)
	const empty = $derived(walletIn && !partial && !rows.length && sections.slots.every((s) => s.status === 'ready' && !s.section))
	const rank = (s: SectionSlot) => (s.status === 'error' ? 2 : s.section?.usd === undefined ? 1 : 0)
	/** Positions that show something, most valuable first (NFTs have no value), then the ones that failed. */
	const positions = $derived(
		sections.slots
			.filter((s) => s.status === 'error' || (s.status === 'ready' && s.section))
			.sort((a, b) => rank(a) - rank(b) || (b.section?.usd ?? 0) - (a.section?.usd ?? 0)),
	)
	/** What the account owns outright stands under its tokens; what it has at work, in the column beside them. */
	const OWNED = ['memes', 'nfts']
	const owned = $derived(positions.filter((s) => OWNED.includes(s.key)))
	const working = $derived(positions.filter((s) => !OWNED.includes(s.key)))
	/** The column holds its place while positions load, so the tokens don't change width under the pointer. */
	const column = $derived(working.length > 0 || pending)

	// The token actions' dialogs: one target token, one open flag per dialog.
	let target = $state(INJ_DENOM)
	let open = $state<Record<ActionKind, boolean>>({ send: false, wrap: false, unwrap: false, toBank: false, toCw20: false, erc20: false })

	function act(kind: ActionKind, denom: string) {
		target = denom
		open[kind] = true
	}

	// Balances refresh after each tx (broadcast / sendEvmTx); the sections are read again here.
	const afterTx = () => sections.reload()

	// NFTs: one is sent from its menu (or chosen alone), several chosen together go in the dialog for several.
	const picker = new NftPicker()
	let transferItem = $state.raw<OwnedNft | undefined>()
	let transferOpen = $state(false)
	let sendItems = $state.raw<OwnedNft[]>([])
	let sendOpen = $state(false)
	function openTransfer(nft: OwnedNft) {
		transferItem = nft
		transferOpen = true
	}
	function sendChosen(nfts: OwnedNft[]) {
		if (nfts.length === 1) return openTransfer(nfts[0]!)
		sendItems = nfts
		sendOpen = true
	}
	/** After a send: choosing ends, and what's gone is off the grid at once (the reload, a moment later, agrees). */
	function sentNfts(gone: OwnedNft[]) {
		picker.cancel()
		sections.without('nfts', new Set(gone.map((n) => `${n.collection}:${n.tokenId}`)))
		afterTx()
	}

	// While some NFTs' names and pictures are still being read, the NFT box (only it) is read again now and then.
	const nftsUnread = $derived(!!sections.slots.find((s) => s.key === 'nfts')?.section?.holdings.some((h) => h.nft?.unread))
	$effect(() => {
		void address
		if (nftsUnread) return followUnread(() => sections.refresh('nfts'))
	})

	// Another account in the wallet: a dialog opened for the last one must not send from this one.
	$effect(() => {
		void wallet.injectiveAddress
		untrack(() => {
			for (const kind of Object.keys(open) as ActionKind[]) open[kind] = false
			transferOpen = false
			sendOpen = false
			picker.cancel()
		})
	})
	$effect(() => {
		void address
		untrack(() => picker.cancel())
	})

	const chip = 'bg-foreground/[0.05] h-6 rounded-sm pr-1 pl-2 text-xs'

	function retryWallet() {
		if (own) void refreshBalances()
		else watched.refresh()
	}
</script>

<svelte:head><title>Portfolio · Injective Tools</title></svelte:head>

{#snippet boxes(slots: SectionSlot[])}
	{#each slots as slot (slot.key)}
		<div animate:flip={{ duration: ms(200) }} in:fade={{ duration: ms(200) }}>
			<PositionSection
				{slot}
				{own}
				onretry={() => sections.retry(slot.key)}
				onwithdrawn={() => readSoon(() => sections.refresh('accounts'))}
				ontransfer={own ? openTransfer : undefined}
				picker={own ? picker : undefined}
				onsend={own ? sendChosen : undefined}
			/>
		</div>
	{/each}
{/snippet}

{#snippet addresses()}
	{#if account && wide.current}
		<span class="ml-1 flex items-center gap-1.5">
			<Address address={account.injective} explorer class={chip} />
			<Address address={account.evm} class="{chip} max-lg:hidden" />
		</span>
	{/if}
{/snippet}
{#snippet search()}<AddressSearch class="w-64 max-sm:w-full" />{/snippet}

<PageHeader
	title={!account || own ? 'Portfolio' : short(account.injective, 10, 6)}
	subtitle={addresses}
	back={!account || own ? undefined : { href: '/', label: wallet.injectiveAddress ? 'My portfolio' : 'Portfolio' }}
	actions={account ? search : undefined}
/>

<div class="mx-auto w-full max-w-7xl">
	{#if !account}
		{#if param}
			<div class="surface"><EmptyState title="Not an address" body="“{param}” isn’t an inj1… or 0x… address." class="break-all" /></div>
		{:else}
			<div class="surface flex flex-col items-center px-4 py-12">
				<ConnectPrompt what="see your portfolio" class="py-0" />
				<div class="mt-6 w-full max-w-xs border-t pt-5">
					<p class="text-muted-foreground mb-2 text-center text-xs">or look up any address</p>
					<AddressSearch size="md" />
				</div>
			</div>
		{/if}
	{:else}
		{#if noTokens}
			<LoadError class="surface" what="the token list" error={tokens.error} busy={retrying} onretry={retryTokens} />
		{:else if empty}
			<div class="surface">
				<EmptyState title={own ? 'Nothing here yet' : 'This account is empty'} class="py-14">
					{#snippet action()}
						{#if own}
							<div class="flex flex-wrap justify-center gap-2">
								<Button href="/consolidate">Bring funds to Injective</Button>
								<Button variant="outline" href="/bridge">Bridge</Button>
							</div>
						{/if}
					{/snippet}
				</EmptyState>
			</div>
		{:else}
			<div class="flex flex-col gap-3">
				<div class="grid gap-3 lg:grid-cols-[2fr_1fr]">
					<NetWorth {account} {total} {pieces} pending={pending || partial} {unpriced} {failed} {walletError} />
					<Allocation {pieces} loading={!walletIn} />
				</div>

				<div class={['grid items-start gap-3', column && 'lg:grid-cols-[2fr_1fr]']}>
					<div class="flex min-w-0 flex-col gap-3">
						<Tokens {rows} loading={walletLoading} error={walletError} canAct={own} onaction={act} onretry={retryWallet} />
						{@render boxes(owned)}
					</div>
					{#if column}
						<div class="flex min-w-0 flex-col gap-3">
							{@render boxes(working)}
							{#if pending && !working.length}
								<div class="surface" aria-busy="true" aria-label="Loading positions">
									<div class="flex h-9 items-center border-b px-3"><span class="skeleton h-3 w-20 rounded-sm"></span></div>
									{#each { length: 3 }, i (i)}
										<div class="flex h-9 items-center gap-2.5 border-b px-3 last:border-b-0">
											<span class="skeleton size-5 shrink-0 rounded-full"></span>
											<span class="skeleton h-3 w-24 rounded-sm"></span>
											<span class="skeleton ml-auto h-3 w-14 rounded-sm"></span>
										</div>
									{/each}
								</div>
							{/if}
						</div>
					{/if}
				</div>
			</div>
		{/if}
		{#if own}
			<SendModal bind:open={open.send} denom={target} onsent={afterTx} />
			<WrapModal bind:open={open.wrap} direction="wrap" ondone={afterTx} />
			<WrapModal bind:open={open.unwrap} direction="unwrap" ondone={afterTx} />
			<ConvertModal bind:open={open.toBank} direction="toBank" denom={target} ondone={afterTx} />
			<ConvertModal bind:open={open.toCw20} direction="toCw20" denom={target} ondone={afterTx} />
			<Erc20Modal
				bind:open={open.erc20}
				denom={target}
				onwrap={() => {
					open.erc20 = false
					act('wrap', INJ_DENOM)
				}}
			/>
			{#if transferItem}
				{@const item = transferItem}
				<TransferModal bind:open={transferOpen} {item} onDone={(gone) => sentNfts(gone ? [item] : [])} />
			{/if}
			{#if sendItems.length > 1}<SendNfts bind:open={sendOpen} items={sendItems} onDone={sentNfts} />{/if}
		{/if}
	{/if}
</div>
