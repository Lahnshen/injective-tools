<script lang="ts">
	// An address: what it is (an account, a contract, a token, a validator) with its name and both forms, its figures
	// beside them; then a token's price chart, or what an account (or a contract that holds something) holds beside what
	// it is busy with; then its activity in tabs. All of it from the node, the indexer and our API; Blockscout, when it
	// answers, adds a contract's name, creator and implementation, a token's holders and its EVM lists.
	import ContractIcon from '$lib/icons/contract-line.svelte'
	import StackIcon from '$lib/icons/stack-line.svelte'
	import UserIcon from '$lib/icons/user-line.svelte'
	import { onDestroy, untrack } from 'svelte'
	import { page } from '$app/state'
	import Address from '$lib/components/Address.svelte'
	import Badge from '$lib/components/Badge.svelte'
	import Change from '$lib/components/Change.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import Figure from '$lib/components/Figure.svelte'
	import IconTile from '$lib/components/IconTile.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import Stats from '$lib/components/Stats.svelte'
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import { fmtAge, fmtExactTime } from '$lib/dates'
	import { fmtPct, fmtPrice, fmtSmall, fmtUsd, short, toHuman } from '$lib/format'
	import { INJ_DECIMALS, INJ_DENOM } from '$lib/injective/config'
	import { wide } from '$lib/page-bar.svelte'
	import { resource, settled } from '$lib/resource.svelte'
	import { copycat } from '$lib/tokens/copycat'
	import { dayChange, keepDays } from '$lib/tokens/day.svelte'
	import { tokens, usdValue } from '$lib/tokens/tokens.svelte'
	import ActiveIn from '$lib/features/explorer/address/ActiveIn.svelte'
	import Activity from '$lib/features/explorer/address/Activity.svelte'
	import { addressCounters, addressInfo } from '$lib/features/explorer/address/api'
	import { contractTxs } from '$lib/features/explorer/address/contract-txs'
	import { balancesOf, identify, recentTxs, stakeFigures, stakedOf, supplyOf, tokenAt } from '$lib/features/explorer/address/data'
	import { tokenHolders } from '$lib/features/explorer/address/holders'
	import Holds from '$lib/features/explorer/address/Holds.svelte'
	import PriceChart from '$lib/features/explorer/address/PriceChart.svelte'
	import { accountTxs, type ExplorerTx } from '$lib/features/explorer/api'
	import { clock } from '$lib/features/explorer/clock.svelte'
	import CopyText from '$lib/features/explorer/CopyText.svelte'
	import { addressName } from '$lib/features/explorer/describe/lookups'
	import { contractName } from '$lib/features/explorer/evm'
	import Search from '$lib/features/explorer/home/Search.svelte'
	import { LINK, parseAddress, txPath, type ExplorerAddress } from '$lib/features/explorer/links'
	import { TxPager } from '$lib/features/explorer/pager.svelte'
	import AddressPart from '$lib/features/explorer/parts/AddressPart.svelte'
	import Cell from '$lib/features/explorer/tx/Cell.svelte'

	const time = clock()
	// From the param's text, so a change of ?tab= (a new page.params object, the same text) reloads nothing.
	const param = $derived(page.params.address ?? '')
	const address = $derived<ExplorerAddress | undefined>(parseAddress(param))
	const id = $derived(address?.validator ?? address?.injective)

	const who = resource(
		() => (id ? `explorer:who:${id}` : undefined),
		(signal) => identify(address!, signal),
	)
	// Blockscout's view of its EVM side: a contract's name, creator, implementation, a token's holders. Optional.
	const evm = resource(
		() => (address && !address.validator ? `explorer:bs-address:${address.evm}` : undefined),
		async (signal) => (await addressInfo(address!.evm, signal)) ?? null,
	)
	const info = $derived(settled(evm))
	/** The indexer lists nothing for an EVM contract: its transactions come from the node's logs (contract-txs.ts). */
	const evmContract = $derived(who.value?.evmContract === true)
	const recent = resource(
		() => (address && !evmContract ? `explorer:recent:${address.injective}` : undefined),
		(signal) => recentTxs(address!.injective, signal),
	)

	const token = $derived(address && !address.validator && (who.value?.kind === 'contract' || who.value === undefined) ? tokenAt(address) : undefined)
	const kind = $derived(address?.validator ? 'validator' : token ? 'token' : (who.value?.kind ?? undefined))
	const KIND_NAMES = { account: 'Account', contract: 'Contract', token: 'Token', validator: 'Validator' }
	const kindName = $derived(kind ? KIND_NAMES[kind] : 'Address')

	// An account's figures, and a contract's.
	const balances = resource(
		() => ((kind === 'account' || kind === 'contract') && address ? `explorer:balances:${address.injective}` : undefined),
		(signal) => balancesOf(address!.injective, signal),
	)
	const staked = resource(
		() => (kind === 'account' && address ? `explorer:staked:${address.injective}` : undefined),
		(signal) => stakedOf(address!.injective, signal),
	)
	const worth = $derived(balances.value?.reduce((sum, b) => sum + (usdValue(b.denom, b.amount) ?? 0), 0))
	// An account that holds nothing and never sent anything: two empty boxes would say no more than the figures above.
	const idle = $derived(balances.value?.every((b) => b.amount === '0') && recent.value?.items.length === 0)
	/** A contract holds something worth a cent or more: then what it holds and what it is busy with are shown. */
	const holding = $derived(worth !== undefined && worth >= 0.01)
	/** An EVM contract's transaction count: Blockscout's, while it answers; null when it doesn't. */
	const evmCount = resource(
		() => (kind === 'contract' && evmContract && address ? `explorer:bs-counters:${address.evm}` : undefined),
		async (signal) => {
			const n = Number((await addressCounters(address!.evm, signal))?.transactions_count)
			return Number.isFinite(n) ? n : null
		},
	)

	// A token's figures.
	const price = $derived(token ? tokens.prices[token.denom] : undefined)
	keepDays(() => (token ? [token.denom] : []))
	const change = $derived(token ? dayChange(token.denom) : undefined)
	const supply = resource(
		() => (token && address ? `explorer:supply:${token.denom}` : undefined),
		(signal) => supplyOf(token!, address!.evm, signal),
	)
	const holders = resource(
		() => (token ? `explorer:holders:${token.denom}` : undefined),
		(signal) => tokenHolders(token!.denom, signal),
	)
	// Our server is still reading a long list: ask again until it's done.
	$effect(() => {
		if (holders.value?.state !== 'reading' || holders.error) return
		const timer = setTimeout(() => void holders.refresh(), 2_000)
		return () => clearTimeout(timer)
	})
	const supplyWhole = $derived(token && supply.value !== undefined ? Number(toHuman(supply.value, token.decimals)) : undefined)
	const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 })

	// A validator's figures.
	const stake = resource(
		() => (address?.validator ? `explorer:validator:${address.validator}` : undefined),
		(signal) => stakeFigures(address!.validator!, signal),
	)
	const STATUS = { BOND_STATUS_BONDED: undefined, BOND_STATUS_UNBONDING: 'Leaving', BOND_STATUS_UNBONDED: 'Inactive' } as const

	// Without Blockscout: what an EVM contract calls itself, or the name the app knows it by.
	const ownName = resource(
		() => (address && who.value?.evmContract && info === null ? `explorer:name:${address.evm}` : undefined),
		async () => (await addressName(address!.evm)) ?? null,
	)

	/** What it's called: a validator's moniker, a token's name, a contract's label or Blockscout name. */
	const name = $derived.by(() => {
		const w = who.value
		if (w?.validator) return w.validator.description.moniker
		if (token) return token.name || token.symbol
		if (w?.wasm?.label) return w.wasm.label
		if (w?.evmContract && info) return info.token?.name || contractName(info)
		if (w?.evmContract && info === null) return ownName.value ?? undefined
	})

	// Its transactions, in the activity's first tab (and "Active in" for an EVM contract), a page at a time: from the
	// indexer, or for an EVM contract from the node's logs. Which one is known once the node said what the address is.
	const source = $derived(who.value ? (who.value.evmContract ? 'logs' : 'indexer') : who.error ? 'indexer' : undefined)
	const txs = new TxPager()
	onDestroy(() => txs.stop())
	$effect(() => {
		const [a, from] = [address, source]
		// untrack: the pager's own state must not make this effect start over.
		untrack(() => {
			if (!a || !from) return txs.stop()
			txs.reset(from === 'logs' ? contractTxs(a.evm) : (skip, limit, signal) => accountTxs(a.injective, skip, limit, signal))
		})
	})

	const inj = (raw: string | bigint) => `${fmtSmall(toHuman(raw, INJ_DECIMALS))} INJ`
</script>

<svelte:head><title>{kindName} · Injective Tools</title></svelte:head>

{#snippet addressLine(label: string, text: string)}
	<dt class="text-muted-foreground">{label}</dt>
	<dd class="min-w-0">
		<CopyText {text} class="leading-4 max-md:hidden lg:flex lg:justify-between" />
		<Address address={text} head={10} tail={6} class="font-mono text-xs md:hidden" />
	</dd>
{/snippet}

{#snippet txCell(count: number | undefined, last: ExplorerTx | undefined, loading: boolean)}
	<Cell label="Transactions" {loading}>
		{count?.toLocaleString('en-US') ?? '–'}
		{#snippet sub()}
			{#if last}<a href={txPath(last.hash)} class={LINK} title={fmtExactTime(last.block_unix_timestamp)}>Last {fmtAge(last.block_unix_timestamp, time.now)} ago</a>{:else}&nbsp;{/if}
		{/snippet}
	</Cell>
{/snippet}

<div class="mx-auto w-full max-w-7xl">
	<PageHeader title={kindName} back={{ href: '/explorer', label: 'Explorer' }}>
		{#snippet actions()}
			{#if wide.current}<Search class="max-lg:hidden" />{/if}
		{/snippet}
	</PageHeader>

	{#if !address}
		<div class="surface"><EmptyState title="Not a valid address" icon={UserIcon} /></div>
	{:else}
		<div class="flex flex-col gap-3">
			<!-- What it is on the left, its addresses on the right, its figures in a row below. -->
			<section class="surface min-w-0 overflow-clip">
				<div class="flex min-w-0 flex-col gap-3 p-3 lg:flex-row lg:items-center lg:justify-between lg:gap-6">
					<div class="flex min-h-9 min-w-0 items-center gap-3">
						{#if token}<TokenIcon {token} size="lg" class="size-9" />
						{:else if kind}<IconTile icon={kind === 'validator' ? StackIcon : kind === 'contract' ? ContractIcon : UserIcon} size="lg" />
						{:else}<span class="skeleton size-9 shrink-0 rounded-md"></span>{/if}
						<div class="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
							{#if kind}
								<h2 class="truncate text-[17px] leading-6" title={name}>{name ?? (kind === 'validator' ? 'Validator' : kind === 'contract' ? 'Contract' : 'Account')}</h2>
							{:else}<span class="skeleton h-5 w-40"></span>{/if}
							{#if token}<span class="text-muted-foreground">{token.symbol}</span>{/if}
							{#if kind === 'contract' || kind === 'token'}<Badge>{who.value?.wasm ? 'CosmWasm' : 'EVM'} contract</Badge>{/if}
							{#if token && copycat(token)}<Badge tone="warning">Not the listed {token.symbol}</Badge>{:else if token?.verified}<Badge tone="success">Listed</Badge>{/if}
							{#if info?.is_verified}<Badge tone="success">Verified</Badge>{/if}
							{#if who.value?.validator}
								{@const status = STATUS[who.value.validator.status]}
								{#if status}<Badge tone="warning">{status}</Badge>{/if}
								{#if who.value.validator.jailed}<Badge tone="destructive">Jailed</Badge>{/if}
							{/if}
						</div>
					</div>
					<!-- On the right, the copy icons end where the box's text does: their buttons are 3px wider. -->
					<dl class="grid min-w-0 shrink-0 grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1.5 text-xs leading-4 lg:-mr-[3px]">
						{#if address.validator}{@render addressLine('Operator', address.validator)}{/if}
						{@render addressLine(address.validator ? 'Account' : 'Injective', address.injective)}
						{@render addressLine('EVM', address.evm)}
						{#if who.value?.wasm}
							{@const w = who.value.wasm}
							<dt class="text-muted-foreground">Code</dt><dd class="tabular-nums">{w.code_id}</dd>
							{#if w.creator}<dt class="text-muted-foreground">Creator</dt><dd class="min-w-0 truncate text-[13px]"><AddressPart address={w.creator} /></dd>{/if}
							{#if w.admin}<dt class="text-muted-foreground">Admin</dt><dd class="min-w-0 truncate text-[13px]"><AddressPart address={w.admin} /></dd>{/if}
						{/if}
						{#if who.value?.evmContract && info}
							{#if info.creator_address_hash}
								<dt class="text-muted-foreground">Creator</dt>
								<dd class="flex min-w-0 items-center gap-1 text-[13px]">
									<span class="truncate"><AddressPart address={info.creator_address_hash} /></span>
									{#if info.creation_transaction_hash}<span class="text-muted-foreground shrink-0 text-xs">in</span><a href={txPath(info.creation_transaction_hash)} class={[LINK, 'shrink-0 font-mono text-xs']}>{short(info.creation_transaction_hash, 8, 6)}</a>{/if}
								</dd>
							{/if}
							{#each info.implementations ?? [] as impl (impl.address_hash)}
								<dt class="text-muted-foreground">Implementation</dt><dd class="min-w-0 truncate text-[13px]"><AddressPart address={impl.address_hash} /></dd>
							{/each}
						{/if}
					</dl>
				</div>
				{#if who.error && !who.value}<LoadError what="this address" error={who.error} onretry={() => who.refresh()} class="border-t" />{/if}

				<Stats class="rounded-none border-0 border-t">
					{#if kind === 'validator'}
						{@const v = stake.value?.listed}
						<Cell label="Voting power" loading={!stake.value && !stake.error}>
							{#if v}<Figure value="{compact.format(Number(toHuman(v.votingPower, INJ_DECIMALS)))} INJ" />{:else}–{/if}
							{#snippet beside()}{#if v}<span title="Of all the INJ staked with the active validators">{fmtPct(v.votingPowerShare)}</span>{/if}{/snippet}
						</Cell>
						<Cell label="Commission" loading={!who.value}>{who.value?.validator ? fmtPct(Number(who.value.validator.commission.commission_rates.rate)) : '–'}</Cell>
						<Cell label="APR" loading={!stake.value && !stake.error}>{v?.apr !== undefined ? fmtPct(v.apr) : '–'}</Cell>
						<Cell label="Stakers" loading={!stake.value && !stake.error}>{stake.value?.delegators?.toLocaleString('en-US') ?? '–'}</Cell>
					{:else if kind === 'token' && token}
						<Cell label="Price">
							{#if price !== undefined}<Figure value="${fmtPrice(price)}" />{:else}–{/if}
							{#snippet beside()}{#if change !== undefined}<Change value={change} />{/if}{/snippet}
						</Cell>
						<Cell label="Supply" loading={supply.value === undefined && !supply.error && supply.loading}>
							{#if supplyWhole !== undefined}<span title="{toHuman(supply.value!, token.decimals)} {token.symbol}"><Figure value="{compact.format(supplyWhole)} {token.symbol}" /></span>{:else}–{/if}
						</Cell>
						<Cell label="Holders" loading={!holders.value && !holders.error}>
							{#if holders.value?.state === 'ready'}{holders.value.total.toLocaleString('en-US')}
							{:else if holders.value?.state === 'reading'}{holders.value.read.toLocaleString('en-US')}+
							{:else}{info?.token?.holders_count ? Number(info.token.holders_count).toLocaleString('en-US') : '–'}{/if}
						</Cell>
						<Cell label="Market cap"><Figure value={price !== undefined && supplyWhole !== undefined ? fmtUsd(price * supplyWhole, { compact: true }) : '–'} /></Cell>
					{:else if kind === 'account'}
						<Cell label="Net worth" loading={!balances.value && !balances.error}>
							<Figure value={worth !== undefined ? fmtUsd(worth) : '–'} />
							{#snippet sub()}<a href="/?address={address.injective}" class={LINK}>Open in portfolio</a>{/snippet}
						</Cell>
						<Cell label="INJ" loading={!who.value}>
							{#if who.value}<span title="{toHuman(who.value.balance, INJ_DECIMALS)} INJ"><Figure value={inj(who.value.balance)} /></span>{:else}–{/if}
							{#snippet sub()}{who.value ? fmtUsd(usdValue(INJ_DENOM, who.value.balance)) : ' '}{/snippet}
						</Cell>
						{#if staked.value}
							<Cell label="Staked"><span title="{toHuman(staked.value, INJ_DECIMALS)} INJ"><Figure value={inj(staked.value)} /></span>
								{#snippet sub()}{fmtUsd(usdValue(INJ_DENOM, staked.value!))}{/snippet}
							</Cell>
						{/if}
						{@render txCell(recent.value?.total, recent.value?.items[0], !recent.value && !recent.error)}
					{:else if kind === 'contract'}
						<Cell label="Worth" loading={!balances.value && !balances.error}>
							<Figure value={worth !== undefined ? fmtUsd(worth) : '–'} />
							{#snippet sub()}<a href="/?address={address.injective}" class={LINK}>Open in portfolio</a>{/snippet}
						</Cell>
						<Cell label="INJ" loading={!who.value}>
							{#if who.value}<span title="{toHuman(who.value.balance, INJ_DECIMALS)} INJ"><Figure value={inj(who.value.balance)} /></span>{:else}–{/if}
							{#snippet sub()}{who.value ? fmtUsd(usdValue(INJ_DENOM, who.value.balance)) : ' '}{/snippet}
						</Cell>
						{#if !evmContract}
							{@render txCell(recent.value?.total, recent.value?.items[0], !recent.value && !recent.error)}
						{:else if typeof evmCount.value === 'number'}
							{@render txCell(evmCount.value, txs.items?.[0], false)}
						{/if}
					{:else}
						<Cell label="INJ" loading={!who.value}>
							{#if who.value}<span title="{toHuman(who.value.balance, INJ_DECIMALS)} INJ"><Figure value={inj(who.value.balance)} /></span>{:else}–{/if}
							{#snippet sub()}{who.value ? fmtUsd(usdValue(INJ_DENOM, who.value.balance)) : ' '}{/snippet}
						</Cell>
						{@render txCell(recent.value?.total, recent.value?.items[0], !recent.value && !recent.error)}
					{/if}
				</Stats>
			</section>

			{#if kind === 'token' && token}
				<PriceChart {token} {price} />
			{:else if kind === 'account' && !idle}
				<div class="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
					<Holds balances={balances.value} error={balances.error} onretry={() => balances.refresh()} />
					<ActiveIn txs={recent.value?.items} error={recent.error} onretry={() => recent.refresh()} />
				</div>
			{:else if kind === 'contract' && holding}
				<div class="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
					<Holds balances={balances.value} error={balances.error} onretry={() => balances.refresh()} />
					{#if evmContract}
						<ActiveIn txs={txs.items} evm since={txs.since} error={txs.error} onretry={() => void txs.next()} />
					{:else}
						<ActiveIn txs={recent.value?.items} error={recent.error} onretry={() => recent.refresh()} />
					{/if}
				</div>
			{/if}

			<Activity {address} {info} contract={who.value ? who.value.evmContract : who.error ? false : undefined} {token} {holders} {txs} counted={source !== 'logs'} now={time.now} />
		</div>
	{/if}
</div>
