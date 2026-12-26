<script lang="ts">
	// A gallery of the shared UI kit with sample data, for checking the look in both themes and at phone width.
	import Address from '$lib/components/Address.svelte'
	import AmountInput from '$lib/components/AmountInput.svelte'
	import Badge from '$lib/components/Badge.svelte'
	import BigStat from '$lib/components/BigStat.svelte'
	import Card from '$lib/components/Card.svelte'
	import Rolling from '$lib/components/Rolling.svelte'
	import Section from '$lib/components/Section.svelte'
	import Change from '$lib/components/Change.svelte'
	import Chart, { type Candle, type UTCTimestamp } from '$lib/components/Chart.svelte'
	import ConnectPrompt from '$lib/components/ConnectPrompt.svelte'
	import EmptyState from '$lib/components/EmptyState.svelte'
	import FlipSeam from '$lib/components/FlipSeam.svelte'
	import IconTile from '$lib/components/IconTile.svelte'
	import LoadError from '$lib/components/LoadError.svelte'
	import Meter from '$lib/components/Meter.svelte'
	import Modal from '$lib/components/Modal.svelte'
	import More from '$lib/components/More.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import SearchField from '$lib/components/SearchField.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import Skeleton from '$lib/components/Skeleton.svelte'
	import SlippageSetting from '$lib/components/SlippageSetting.svelte'
	import Stat from '$lib/components/Stat.svelte'
	import Stats from '$lib/components/Stats.svelte'
	import Steps, { type Step } from '$lib/components/Steps.svelte'
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import TokenSelect from '$lib/components/TokenSelect.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import Widget from '$lib/components/Widget.svelte'
	import { Button } from '$lib/components/ui/button'
	import BankIcon from '$lib/icons/bank-line.svelte'
	import ExchangeIcon from '$lib/icons/exchange-line.svelte'
	import FileListIcon from '$lib/icons/file-list-3-line.svelte'
	import { GAS_NOTE } from '$lib/injective/gas'
	import { UserRejected, type TxResult } from '$lib/injective/tx'
	import { balances } from '$lib/stores/balances.svelte'
	import { toast } from '$lib/stores/toasts.svelte'
	import type { Token } from '$lib/tokens/types'
	import { connected } from '$lib/wallet/wallet.svelte'

	const SAMPLE: Token[] = [
		{ denom: 'inj', symbol: 'INJ', name: 'Injective', decimals: 18, kind: 'native', verified: true, sources: ['sample'] },
		{ denom: 'peggy0xdAC17F958D2ee523a2206206994597C13D831ec7', symbol: 'USDT', name: 'Tether', decimals: 6, kind: 'peggy', verified: true, sources: ['sample'] },
		{ denom: 'ibc/2CBC2EA121AE42563B08028466F37B600F2D7D4282342DE938283CC3FB2BC00E', symbol: 'USDC', name: 'USD Coin (Noble)', decimals: 6, kind: 'ibc', verified: true, sources: ['sample'] },
		{ denom: 'ibc/C4CFF46FD6DE35CA4CF4CE031E643C8FDC9BA4B99AE598E9B0ED98FE3A2319F9', symbol: 'ATOM', name: 'Cosmos Hub', decimals: 6, kind: 'ibc', logo: 'https://example.invalid/broken.png', verified: true, sources: ['sample'] },
		{ denom: 'factory/inj1xtel2knkt8hmc9dnzpjz6kdmacgcfmlv5f308w/ninja', symbol: 'NINJA', name: 'Dog Wif Nunchucks', decimals: 6, kind: 'factory', verified: false, sources: ['sample'] },
		{ denom: 'cw20:inj1sthrn5ep8ls5vzz8f9gp89khhmedahhdkqa8z3', symbol: 'SHROOM', name: 'Shroomin', decimals: 18, kind: 'cw20', cw20: 'inj1sthrn5ep8ls5vzz8f9gp89khhmedahhdkqa8z3', verified: false, sources: ['sample'] },
		...Array.from({ length: 260 }, (_, i): Token => ({
			denom: `factory/inj1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq${i}/meme${i}`,
			symbol: `MEME${i}`,
			name: `Meme coin number ${i}`,
			decimals: 6,
			kind: 'factory',
			verified: false,
			sources: ['sample'],
		})),
	]

	let from = $state<string | undefined>('inj')
	let to = $state<string | undefined>()
	let payAmount = $state('')
	let quoting = $state(false)
	const getAmount = $derived(payAmount && !quoting ? String(Number(payAmount) * 23.41) : '')
	$effect(() => {
		if (!payAmount) return
		quoting = true
		const timer = setTimeout(() => (quoting = false), 700)
		return () => clearTimeout(timer)
	})

	let modalOpen = $state(false)
	let side = $state('buy')
	let shown = $state('all')
	let order = $state('market')
	let view = $state('1d')
	let slippage = $state(50)
	let query = $state('')

	// What a chain's figures do: a height that counts, a price that steps.
	let height = $state(197_419_734)
	let worth = $state(12_304.51)
	$effect(() => {
		const timer = setInterval(() => ((height += 1 + Math.floor(Math.random() * 3)), (worth += (Math.random() - 0.5) * 4)), 1000)
		return () => clearInterval(timer)
	})

	const STEPS: Step[] = [
		{ label: 'Sent', state: 'done', sub: 'Dec 24, 18:02' },
		{ label: 'Attested by Circle', state: 'active', sub: 'About 40 seconds' },
		{ label: 'Transaction 3', state: 'waiting', sub: '400 recipients' },
		{ label: 'Transaction 4', state: 'error', sub: '400 recipients' },
		{ label: 'Transaction 5', state: 'skipped' },
		{ label: 'Received on Injective', state: 'todo' },
	]

	// Fills the shared balances store with sample amounts, to see the "In your wallet" group (only while no wallet is connected).
	function fakeBalances() {
		balances.bank = [
			{ denom: 'inj', amount: '12345000000000000000' },
			{ denom: SAMPLE[1].denom, amount: '250000000' },
			{ denom: SAMPLE[4].denom, amount: '42000000000' },
		]
	}

	const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
	const okTx = async (): Promise<TxResult> => (await wait(1200), { txHash: 'A1B2C3D4E5F60718293A4B5C6D7E8F90A1B2C3D4E5F60718293A4B5C6D7E8F90' })
	const evmTx = async (): Promise<TxResult> => (await wait(1200), { txHash: '0x5f1e3c0a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6' })
	const failTx = async (): Promise<TxResult> => (await wait(900), Promise.reject(new Error('Insufficient funds for gas: 0.0021 INJ needed.')))
	const rejectTx = async (): Promise<TxResult> => (await wait(600), Promise.reject(new UserRejected()))

	// One of each toast, staying a minute so both themes and widths can be checked.
	function sampleToasts() {
		toast({ kind: 'success', title: 'Swapped', href: 'https://explorer.injective.network/' }, 60_000)
		toast({ kind: 'success', title: 'Transaction confirmed', href: 'https://explorer.injective.network/' }, 60_000)
		toast({ kind: 'error', title: 'Claim rewards failed', body: 'Insufficient funds for gas: 0.0021 INJ needed.' }, 60_000)
		toast({ kind: 'pending', title: 'Unstake', body: 'Confirm in your wallet…' }, 60_000)
		toast({ kind: 'info', title: 'Address copied' }, 60_000)
	}

	// A random walk, the same on every load.
	let seed = 7
	const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
	const start = 1_765_000_000
	const candles: Candle[] = []
	let price = 24
	for (let i = 0; i < 120; i++) {
		const open = price
		const close = Math.max(1, open + (random() - 0.48) * 0.9)
		candles.push({ time: (start + i * 3600) as UTCTimestamp, open, close, high: Math.max(open, close) + random() * 0.4, low: Math.min(open, close) - random() * 0.4 })
		price = close
	}
</script>

<!-- What a piece is for is in its file's header. -->
{#snippet heading(text: string)}
	<h2 class="text-muted-foreground px-0.5 text-xs leading-4">{text}</h2>
{/snippet}

<div class="mx-auto flex w-full max-w-7xl flex-col gap-6">
	<PageHeader title="UI kit" subtitle="Sample data, for both themes and 360px">
		{#snippet actions()}
			<SegmentedTabs label="Range" size="sm" bind:value={view} options={['1h', '1d', '1w', '1m'].map((v) => ({ value: v, label: v.toUpperCase() }))} />
			<Button size="sm" variant="outline" onclick={() => (modalOpen = true)}>Open a modal</Button>
		{/snippet}
	</PageHeader>

	<section class="flex flex-col gap-1.5">
		{@render heading('Stats · Stat (one of them live, its change beside it) · Figure · Change')}
		<Stats>
			<Stat label="Net worth" value={'$' + worth.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} sub="7 tokens" live>
				{#snippet beside()}<Change value={0.0234} class="text-xs tracking-normal" />{/snippet}
			</Stat>
			<Stat label="Staked" info="Bonded with validators." value="25.4 INJ" sub="$1,204.10" />
			<Stat label="Unrealized PnL" value="+$321.40" tone="long" sub="3 positions" />
			<Stat label="Health" value="1.08" tone="warning">
				{#snippet sub()}<Meter value={0.4} mark={0.33} label="Health" tone="bg-warning" size="sm" class="mt-1.5" />{/snippet}
			</Stat>
			<Stat label="Rewards" value="" loading />
		</Stats>
	</section>

	<section class="flex flex-col gap-1.5">
		{@render heading('BigStat: the two or three figures a page is about')}
		<div class="surface bg-border bg-clip-padding grid gap-px overflow-clip lg:grid-cols-3">
			<BigStat label="Staked" value="25.4 INJ" sub="$1,204.10"><Button size="sm" variant="outline" class="mb-0.5">Stake INJ</Button></BigStat>
			<BigStat label="Earning" info="After the validators’ commissions." value="7.74%" sub="About 1.97 INJ a year" />
			<BigStat label="Rewards" />
		</div>
	</section>

	<div class="grid items-start gap-6 lg:grid-cols-2">
		<div class="flex min-w-0 flex-col gap-6">
			<section class="flex flex-col gap-1.5">
				{@render heading('Widget (its tabs in its title bar) · AmountInput · FlipSeam · TokenSelect · TxButton · rows')}
				<Widget class="mx-auto w-full max-w-[27rem]">
					{#snippet header()}<SegmentedTabs label="Order" size="text" bind:value={order} options={[{ value: 'market', label: 'Market' }, { value: 'limit', label: 'Limit' }]} />{/snippet}
					<AmountInput label="You pay" bind:amount={payAmount} bind:denom={from} decimals={18} balance={12_345_000_000_000_000_000n} usd={payAmount ? Number(payAmount) * 23.41 : undefined} tokenProps={{ tokens: SAMPLE, exclude: to }} />
					<FlipSeam onclick={() => ([from, to] = [to, from])} />
					<AmountInput label="You get" amount={getAmount} bind:denom={to} decimals={6} readonly loading={quoting} usd={getAmount ? Number(getAmount) : undefined} tokenProps={{ tokens: SAMPLE, exclude: from }} />
					<TxButton label="Swap" successTitle="Swapped" run={okTx} />
					<dl class="rows px-3 py-2">
						<div><dt>Picked</dt><dd class="truncate font-mono">{from ?? '–'} → {to ?? '–'}</dd></div>
						<div><dt>Max slippage</dt><dd class="-my-1 -mr-1.5"><SlippageSetting bind:bps={slippage} /></dd></div>
					</dl>
				</Widget>
				<div class="mt-1.5 flex flex-wrap items-center gap-2">
					<TokenSelect tokens={SAMPLE} label="Pick a token" />
					<TokenSelect tokens={SAMPLE} value="cw20:inj1sthrn5ep8ls5vzz8f9gp89khhmedahhdkqa8z3" filter={(t) => t.kind !== 'factory'} label="No factory tokens" />
					<Button size="sm" variant="outline" disabled={connected()} onclick={fakeBalances}>Fake balances</Button>
				</div>
			</section>

			<section class="flex flex-col gap-1.5">
				{@render heading('Button · Toasts')}
				<Card>
					<div class="flex flex-wrap items-center gap-2">
						<Button>Primary</Button>
						<Button variant="outline">Outline</Button>
						<Button variant="secondary">Secondary</Button>
						<Button variant="ghost">Ghost</Button>
						<Button variant="destructive">Destructive</Button>
						<Button disabled>Disabled</Button>
					</div>
					<div class="-mx-3 mt-3 flex flex-col gap-2 border-t px-3 pt-3">
						<TxButton label="Send on EVM" variant="outline" run={evmTx} />
						<TxButton label="Claim rewards" variant="secondary" run={failTx} />
						<TxButton label="Unstake" variant="secondary" run={rejectTx} />
						<TxButton label="Swap" disabled disabledReason="Enter an amount" run={okTx} />
					</div>
					<div class="-mx-3 mt-3 flex items-center justify-between gap-3 border-t px-3 pt-3">
						<p class="text-muted-foreground text-xs">Succeeds (0x), fails, rejected, disabled.</p>
						<Button size="xs" variant="outline" onclick={sampleToasts}>Show toasts</Button>
					</div>
				</Card>
			</section>
		</div>

		<div class="flex min-w-0 flex-col gap-6">
			<section class="flex flex-col gap-1.5">
				{@render heading('Card · Badge · Meter · tile')}
				<Card title="Portfolio" info="What a card holds.">
					{#snippet actions()}
						<Badge tone="success">Live</Badge>
						<Button size="xs" variant="ghost">Refresh</Button>
					{/snippet}
					<div class="flex flex-wrap items-center gap-1.5">
						<Badge>Neutral</Badge>
						<Badge tone="success">Filled</Badge>
						<Badge tone="warning">Unverified</Badge>
						<Badge tone="destructive">Failed</Badge>
						<Badge tone="long">Long</Badge>
						<Badge tone="short">Short</Badge>
						<span class="text-muted-foreground ml-2 flex items-center gap-3 text-xs">
							<Change value={0.1234} />
							<Change value={-0.0567} />
							<Change value={0} />
							<Change value={undefined} />
						</span>
					</div>
					<div class="tile mt-3 flex flex-col gap-3 p-3">
						<Meter value={0.62} label="Filled" />
						<Meter value={0.62} mark={0.334} label="Turnout" tone="bg-long" size="sm" />
						<Meter
							size="lg"
							label="Votes"
							value={[
								{ share: 0.61, class: 'bg-long', title: 'Yes' },
								{ share: 0.08, class: 'bg-foreground/45', title: 'Abstain' },
								{ share: 0.12, class: 'bg-short', title: 'No' },
							]}
						/>
					</div>
				</Card>
			</section>

			<section class="flex flex-col gap-1.5">
				{@render heading('Steps')}
				<Section title="Transfer">
					<Steps steps={STEPS} numbered class="py-3">
						{#snippet below(step)}
							{#if step.state === 'error'}<p class="text-destructive mt-1 text-xs leading-4">Out of gas. <button type="button" class="text-foreground font-medium underline underline-offset-2 hover:no-underline">Send it as two</button></p>{/if}
						{/snippet}
					</Steps>
				</Section>
			</section>

			<section class="flex flex-col gap-1.5">
				{@render heading('Notice · LoadError')}
				<div class="flex flex-col gap-2">
					<Notice>Unbonding takes 21 days.</Notice>
					<Notice tone="warning">The price moved 4% since this quote.</Notice>
					<Notice tone="destructive">This would lose 38% of what you pay.</Notice>
				</div>
				<Section title="Orders" class="mt-1.5"><LoadError what="your orders" onretry={() => {}} /></Section>
			</section>
		</div>
	</div>

	<section class="flex flex-col gap-1.5">
		{@render heading('Section · SegmentedTabs · SearchField · Button row · More')}
		<Section>
			{#snippet header()}
				<SegmentedTabs label="Markets" size="text" bind:value={shown} options={[{ value: 'all', label: 'All' }, { value: 'spot', label: 'Spot', count: 12 }, { value: 'perps', label: 'Perps', count: 118 }]} />
			{/snippet}
			{#snippet actions()}<SearchField bind:value={query} placeholder="Search tokens" size="sm" class="w-40 sm:w-56" />{/snippet}
			<table class="w-full">
				<thead class="text-muted-foreground text-xs">
					<tr class="h-8 border-b">
						<th class="px-3 text-left font-normal">Token</th>
						<th class="px-3 text-right font-normal">Price</th>
						<th class="px-3 text-right font-normal max-sm:pr-3">24h</th>
						<th class="px-3 text-right font-normal max-sm:hidden">Contract</th>
						<th class="w-20 pr-3 max-sm:hidden"><span class="sr-only">Actions</span></th>
					</tr>
				</thead>
				<tbody>
					{#each SAMPLE.slice(0, 6) as t, i (t.denom)}
						<tr class="group hover:bg-foreground/[0.04] h-9 border-b last:border-0">
							<td class="px-3">
								<span class="flex items-center gap-2 font-medium"><TokenIcon token={t} />{t.symbol}{#if !t.verified}<Badge tone="warning">Unverified</Badge>{/if}</span>
							</td>
							<td class="px-3 text-right tabular-nums">${(23.41 / (i + 1)).toFixed(4)}</td>
							<td class="px-3 text-right max-sm:pr-3"><Change value={(i % 3) - 1 === 0 ? 0 : ((i % 3) - 1) * 0.031 * (i + 1)} /></td>
							<td class="px-3 text-right max-sm:hidden">{#if t.cw20}<Address address={t.cw20} explorer />{:else}<span class="text-muted-foreground">–</span>{/if}</td>
							<td class="pr-3 text-right max-sm:hidden"><Button size="xs" variant="row" class="-mr-2">Trade</Button></td>
						</tr>
					{/each}
				</tbody>
			</table>
			<More label="Show all 260" onclick={() => {}} />
		</Section>
	</section>

	<div class="grid items-start gap-6 lg:grid-cols-2">
		<section class="flex min-w-0 flex-col gap-1.5">
			{@render heading('IconTile · TokenIcon · Address · Rolling · SearchField · SegmentedTabs · Skeleton')}
			<Card>
				<div class="flex flex-col gap-3">
					<div class="flex flex-wrap items-center gap-3">
						<IconTile icon={BankIcon} size="sm" />
						<IconTile icon={ExchangeIcon} />
						<IconTile icon={FileListIcon} size="lg" />
						{#each ['sm', 'md', 'lg'] as const as size (size)}
							<span class="flex items-center gap-1.5">
								<TokenIcon token="inj" {size} />
								<TokenIcon token={SAMPLE[1]} {size} />
								<TokenIcon token={SAMPLE[3]} {size} />
								<TokenIcon token="factory/inj1abc/unknown" {size} />
							</span>
						{/each}
					</div>
					<div class="flex flex-col gap-1.5 text-xs">
						<Address address="inj1cml96vmptgw99syqrrz8az79xer2pcgp0a885r" explorer />
						<Address address="0x5Fbd8E3a4C2B1a0e9C1d2F3a4b5C6d7E8f9A0b1C" head={6} tail={4} />
					</div>
					<p class="flex items-center gap-2"><span class="live"></span>Block <Rolling value={height.toLocaleString('en-US')} /></p>
					<SearchField bind:value={query} placeholder="Search" />
					<SearchField bind:value={query} placeholder="Search tx hash, address, block or token" size="lg" mono />
					<SegmentedTabs label="Side" bind:value={side} options={[{ value: 'buy', label: 'Buy' }, { value: 'sell', label: 'Sell' }]} />
					<Skeleton rows={3} />
				</div>
			</Card>
		</section>

		<section class="flex min-w-0 flex-col gap-1.5">
			{@render heading('EmptyState · ConnectPrompt')}
			<Section>
				<EmptyState title="No open orders" icon={FileListIcon} body="Place a limit order above.">
					{#snippet action()}<Button size="sm" variant="outline">Trade</Button>{/snippet}
				</EmptyState>
			</Section>
			<Section class="mt-1.5"><ConnectPrompt what="see your portfolio" /></Section>
		</section>
	</div>

	<section class="flex flex-col gap-1.5">
		{@render heading('Chart')}
		<div class="surface overflow-clip">
			<Chart source="demo" load={async () => candles} intervals={[{ value: '60', label: '1h' }]} start="60" label="Demo chart" lines={[{ price: 24, title: 'Entry', tone: 'muted' }]} class="h-80" />
		</div>
	</section>
</div>

<Modal bind:open={modalOpen} title="Stake INJ" description="With hINJ, by Hydro." size="sm">
	<div class="flex flex-col gap-3">
		<AmountInput label="You stake" bind:amount={payAmount} denom="inj" decimals={18} tokenSelect={false} balance={2_480_000_000_000_000_000n} max={2_470_000_000_000_000_000n} note={GAS_NOTE} presets={['25%', '50%', 'Max']} />
		<dl class="rows px-3">
			<div><dt>You receive</dt><dd>12.5 hINJ</dd></div>
			<div><dt>Max slippage</dt><dd>{slippage / 100}%</dd></div>
		</dl>
		<Notice>Unbonding takes 21 days.</Notice>
		<Button size="lg" class="w-full" onclick={() => ((modalOpen = false), toast({ kind: 'info', title: 'Confirmed (sample)' }))}>Stake</Button>
	</div>
</Modal>
