<script lang="ts">
	import Card from '$lib/components/Card.svelte'
	import Notice from '$lib/components/Notice.svelte'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import Rolling from '$lib/components/Rolling.svelte'
	import Section from '$lib/components/Section.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import TokenIcon from '$lib/components/TokenIcon.svelte'
	import TokenSelect from '$lib/components/TokenSelect.svelte'
	import { Button } from '$lib/components/ui/button'
	import { Spinner } from '$lib/components/ui/spinner'
	import { readAddresses } from '$lib/features/holders/addresses'
	import { balancesCsv, hasBalance, isEmpty, sortRows, totals, type CheckRow, type SortKey } from '$lib/features/holders/balances'
	import { balanceCheck as check } from '$lib/features/holders/checker.svelte'
	import BalanceTable from '$lib/features/holders/components/BalanceTable.svelte'
	import SendDialog from '$lib/features/holders/components/SendDialog.svelte'
	import { download } from '$lib/features/multisend/components/files'
	import AddIcon from '$lib/icons/add-line.svelte'
	import CloseIcon from '$lib/icons/close-line.svelte'
	import { resolveTokens, tokenOf, usdValue } from '$lib/tokens/tokens.svelte'

	// /balances: what many addresses hold. Up to 2,000 addresses pasted in any form (features/holders/addresses.ts), up to
	// 6 tokens; their balances come in as they're read (checker.svelte.ts), into a table that sorts by any column, filters,
	// downloads and hands the addresses to Multisend.
	const MAX_ADDRESSES = 2_000
	const MAX_TOKENS = 6

	const pasted = $derived(readAddresses(check.input, MAX_ADDRESSES))
	const count = $derived(pasted.accounts.length)
	const reason = $derived(!count ? 'Paste addresses' : !check.chosen.length ? 'Add a token' : undefined)

	// Tokens pasted as a denom the list doesn't have: their symbol and decimals come from the chain.
	$effect(() => {
		void resolveTokens(check.chosen).catch(() => {})
	})

	function add(denom: string) {
		if (!check.chosen.includes(denom) && check.chosen.length < MAX_TOKENS) check.chosen = [...check.chosen, denom]
	}

	async function start() {
		if (reason) return
		const tokens = await resolveTokens(check.chosen).catch(() => check.chosen.map(tokenOf))
		void check.start(pasted.accounts, tokens)
	}

	const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
	/** "Lines 2, 5 and 9", the first few of them. */
	const lineList = (lines: number[]) => {
		const few = lines.slice(0, 5).map((n) => n.toLocaleString('en-US'))
		const more = lines.length - few.length
		if (more) return `${few.join(', ')} and ${more.toLocaleString('en-US')} more`
		return few.length > 1 ? `${few.slice(0, -1).join(', ')} and ${few.at(-1)}` : few[0]
	}

	// --- The table ---
	let show = $state('all')
	let sort = $state<SortKey>('n')
	let ascending = $state(true)

	const tokens = $derived(check.tokens)
	const denoms = $derived(tokens.map((t) => t.denom))
	const worthOf = (row: CheckRow): number | undefined => {
		let sum: number | undefined
		for (const d of denoms) {
			const cell = row.cells[d]
			const usd = typeof cell === 'bigint' ? usdValue(d, cell) : undefined
			if (usd !== undefined) sum = (sum ?? 0) + usd
		}
		return sum
	}
	const all = $derived((void check.version, check.rows))
	const counts = $derived((void check.version, { full: all.filter((r) => hasBalance(r, denoms)).length, empty: all.filter((r) => isEmpty(r, denoms)).length }))
	const rows = $derived.by(() => {
		void check.version
		const kept = show === 'full' ? all.filter((r) => hasBalance(r, denoms)) : show === 'empty' ? all.filter((r) => isEmpty(r, denoms)) : all
		return sortRows(kept, sort, ascending, worthOf)
	})
	const sums = $derived(totals(rows, denoms))
	const total = $derived(rows.reduce<number | undefined>((sum, r) => {
		const w = worthOf(r)
		return w === undefined ? sum : (sum ?? 0) + w
	}, undefined))
	const failed = $derived((void check.version, check.failed))

	let sending = $state(false)
	const save = () => download('balances.csv', balancesCsv(rows, tokens, worthOf))
	const recipients = $derived(rows.map((r) => ({ address: r.injective, amount: typeof r.cells[denoms[0]] === 'bigint' ? (r.cells[denoms[0]] as bigint) : 0n })))
</script>

<svelte:head><title>Balance checker · Injective Tools</title></svelte:head>

<PageHeader title="Balance checker" />

<div class="mx-auto flex w-full max-w-7xl flex-col gap-3">
	<Card bodyClass="p-0">
		<textarea
			class="placeholder:text-muted-foreground block h-36 w-full resize-y bg-transparent px-3 py-2.5 font-mono text-xs leading-5 outline-none"
			spellcheck="false"
			aria-label="Addresses"
			placeholder="Paste up to 2,000 addresses: inj1… or 0x…, one per line, or a CSV"
			bind:value={check.input}
		></textarea>
		<div class="flex flex-wrap items-center gap-x-1.5 gap-y-2 border-t px-3 py-2 max-sm:gap-y-3 max-sm:py-3">
			{#each check.chosen as denom (denom)}
				{@const t = tokenOf(denom)}
				<span class="bg-foreground/[0.06] inline-flex h-7 items-center gap-1.5 rounded-md pr-1 pl-1.5 text-xs">
					<TokenIcon token={t} size="sm" />{t.symbol}
					<button
						type="button"
						class="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex size-5 items-center justify-center rounded-sm outline-none focus-visible:ring-2"
						aria-label="Remove {t.symbol}"
						onclick={() => (check.chosen = check.chosen.filter((d) => d !== denom))}
					>
						<CloseIcon class="size-3.5" aria-hidden="true" />
					</button>
				</span>
			{/each}
			{#if check.chosen.length < MAX_TOKENS}
				<TokenSelect label="Add a token" onchange={add}>
					{#snippet trigger({ props })}
						<Button {...props} variant="ghost" size="sm" class="text-muted-foreground"><AddIcon class="size-3.5" />Add token</Button>
					{/snippet}
				</TokenSelect>
			{/if}
			<span class="text-muted-foreground ml-auto text-xs tabular-nums">{count ? plural(count, 'address', 'addresses') : ''}</span>
			<Button class="w-28 max-sm:w-full" disabled={!!reason} onclick={start}>{reason && count ? reason : 'Check'}</Button>
		</div>
	</Card>

	{#if pasted.bad.length}
		<Notice tone="warning">
			{plural(pasted.bad.length, 'line isn’t an address', 'lines aren’t addresses')}: {pasted.bad.length === 1 ? 'line' : 'lines'} {lineList(pasted.bad.map((b) => b.line))}.
		</Notice>
	{/if}
	{#if pasted.merged || pasted.over}
		<Notice>
			{#if pasted.merged}{plural(pasted.merged, 'address was', 'addresses were')} given twice and {pasted.merged === 1 ? 'is' : 'are'} checked once.{/if}
			{#if pasted.over}Only the first {MAX_ADDRESSES.toLocaleString('en-US')} are checked.{/if}
		</Notice>
	{/if}
	{#if check.error}
		<Notice tone="destructive">
			{check.error}
			<button type="button" class="font-medium text-inherit underline underline-offset-2 hover:no-underline" onclick={() => void check.retry()}>Retry</button>
		</Notice>
	{/if}

	{#if all.length}
		<Section stack>
			{#snippet header()}
				<SegmentedTabs
					bind:value={show}
					size="text"
					label="Show"
					options={[
						{ value: 'all', label: 'All', count: all.length },
						{ value: 'full', label: 'With a balance', count: counts.full },
						{ value: 'empty', label: 'Empty', count: counts.empty },
					]}
				/>
			{/snippet}
			{#snippet actions()}
				{#if check.running}
					<span class="text-muted-foreground inline-flex items-center gap-1.5 text-xs tabular-nums">
						<Spinner class="size-3" /><Rolling value={check.read.toLocaleString('en-US')} /> of {check.total.toLocaleString('en-US')}
					</span>
				{:else if failed}
					<Button variant="outline" size="sm" onclick={() => void check.retry()}>Retry {failed.toLocaleString('en-US')} failed</Button>
				{/if}
				<Button variant="outline" size="sm" disabled={!rows.length} onclick={save}>Download CSV</Button>
				<Button size="sm" disabled={!rows.length} onclick={() => (sending = true)}>Send to these</Button>
			{/snippet}

			<BalanceTable {rows} {tokens} {sums} {worthOf} {total} bind:sort bind:ascending version={check.version} />
		</Section>
	{/if}
</div>

<SendDialog bind:open={sending} {recipients} by={tokens[0]?.symbol ?? ''} from="Balance checker" />
