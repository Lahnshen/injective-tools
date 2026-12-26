<script lang="ts">
	import { onMount } from 'svelte'
	import { fade } from 'svelte/transition'
	import { replaceState } from '$app/navigation'
	import Notice from '$lib/components/Notice.svelte'
	import PageHeader from '$lib/components/PageHeader.svelte'
	import Section from '$lib/components/Section.svelte'
	import SegmentedTabs from '$lib/components/SegmentedTabs.svelte'
	import { Button } from '$lib/components/ui/button'
	import { bech32Encode } from '$lib/bridge/bech32'
	import { accountUrl, txUrl } from '$lib/injective/config'
	import { ms } from '$lib/motion'
	import { loadTokens } from '$lib/tokens/tokens.svelte'
	import { detect, type Detection } from '../detect'
	import { addressRows, bytesRows, calldataOf, dateRows, hashRows, subaccountRows } from '../forms'
	import AmountPanel from './AmountPanel.svelte'
	import BlockPanel from './BlockPanel.svelte'
	import DenomPanel from './DenomPanel.svelte'
	import Rows from './Rows.svelte'

	// One field: whatever is pasted in it is recognised and shown in every form it has, a row each. Nothing leaves the
	// browser except where a part says so (a token's ERC-20, an IBC path, the latest block). The text is kept in the
	// address's #, which no server sees, so a reload or a shared link shows the same.

	const EXAMPLES = [
		{ label: 'An address', text: 'inj14ejqjyq8um4p3xfqj74yld5waqljf88f9eneuk' },
		{ label: '1500000', text: '1500000' },
		{ label: 'A hash', text: '0xa9ee531ae5d13888f2e5b8a777b72dc95fb1b76e0627f327638cbc8866fbc287' },
		{ label: 'A date', text: '25 Dec 2026 14:00' },
	]

	let text = $state('')
	let field = $state<HTMLInputElement>()
	let chosen = $state('0')

	onMount(() => {
		// Amounts and denoms name tokens: the list is there by the time one is typed.
		void loadTokens()
		const kept = decodeHash(location.hash)
		if (kept) text = kept
		field?.focus()
	})

	function decodeHash(hash: string) {
		try {
			return decodeURIComponent(hash.replace(/^#/, ''))
		} catch {
			return ''
		}
	}

	function keep(next: string) {
		// In the #, never the query: what's pasted here (an address, a key's bytes) stays out of every server's log.
		replaceState(next ? `#${encodeURIComponent(next)}` : location.pathname, {})
	}

	function typed(next: string) {
		text = next
		chosen = '0'
		keep(next)
	}

	const found = $derived(detect(text))
	const mistake = $derived(found.find((d) => d.kind === 'mistake'))
	const readings = $derived(found.filter((d) => d.kind !== 'mistake'))
	const current = $derived(readings[Number(chosen)] ?? readings[0])

	const NAMES: Record<string, string> = { inj: 'Injective address', evm: 'EVM address', valoper: 'Validator address', valcons: 'Consensus address', contract: 'Contract address' }
	const BYTES: Record<string, string> = { hex: 'Hex', base64: 'Base64', json: 'JSON', text: 'Text' }
	function nameOf(d: Detection): string {
		switch (d.kind) {
			case 'address':
				return NAMES[d.from] ?? `${d.prefix} address`
			case 'subaccount':
				return 'Subaccount'
			case 'amount':
				return 'Amount'
			case 'hash':
				return 'Hash'
			case 'date':
				return 'Date'
			case 'block':
				return 'Block'
			case 'denom':
				return 'Denom'
			case 'bytes':
				return BYTES[d.from]!
			default:
				return ''
		}
	}
	const options = $derived(readings.map((d, i) => ({ value: String(i), label: nameOf(d) })))

	/** The account an address reading leads to in the explorer and the portfolio (a validator's key has none). */
	const account = $derived.by(() => {
		if (current?.kind !== 'address' || current.from === 'valcons') return
		const inj = bech32Encode('inj', current.bytes)
		return { inj, explorer: accountUrl(current.from === 'valoper' ? bech32Encode('injvaloper', current.bytes) : inj), portfolio: current.bytes.length === 20 }
	})
	const calldata = $derived(current?.kind === 'bytes' && current.from === 'hex' ? calldataOf(current.bytes) : undefined)
</script>

<svelte:head><title>Converter · Injective Tools</title></svelte:head>

<PageHeader title="Converter" />

<div class="mx-auto flex w-full max-w-3xl flex-col gap-3">
	<input
		bind:this={field}
		class="field h-10 font-mono text-[13px]"
		placeholder="Address, number, hash, text or date"
		aria-label="Text to convert"
		autocomplete="off"
		autocapitalize="off"
		spellcheck="false"
		value={text}
		oninput={(e) => typed(e.currentTarget.value)}
	/>

	{#if mistake?.kind === 'mistake'}<Notice tone="warning">{mistake.text}</Notice>{/if}

	{#if !current}
		<div class="flex flex-wrap items-center gap-1.5">
			<span class="text-muted-foreground mr-1 text-xs">Try</span>
			{#each EXAMPLES as example (example.label)}
				<Button variant="outline" size="xs" onclick={() => typed(example.text)}>{example.label}</Button>
			{/each}
		</div>
	{:else}
		<Section>
			{#snippet header()}
				{#if options.length > 1}
					<SegmentedTabs size="text" label="What it is" options={options} bind:value={chosen} />
				{:else}
					<h2 class="py-2 font-medium">{options[0]?.label}</h2>
				{/if}
			{/snippet}
			{#snippet actions()}
				{#if account}
					<div class="flex items-center gap-1.5 py-1.5">
						<Button href={account.explorer} variant="outline" size="xs">Open in explorer</Button>
						{#if account.portfolio}<Button href="/?address={account.inj}" variant="outline" size="xs">Portfolio</Button>{/if}
					</div>
				{:else if current.kind === 'hash'}
					<Button href={txUrl(current.hex)} variant="outline" size="xs" class="my-1.5">Open in explorer</Button>
				{:else if current.kind === 'subaccount'}
					<Button href={accountUrl(current.owner)} variant="outline" size="xs" class="my-1.5">Open owner</Button>
				{/if}
			{/snippet}

			{#key `${text}|${chosen}`}
				<div in:fade={{ duration: ms(120) }}>
					{#if current.kind === 'address'}
						{#if current.badChecksum}<Notice tone="warning" class="m-3 mb-0">Its capitals don’t match its checksum: it may have been mistyped.</Notice>{/if}
						<Rows rows={addressRows(current.from, current.prefix, current.bytes)} />
					{:else if current.kind === 'subaccount'}
						<Rows rows={subaccountRows(current.owner, current.number)} />
					{:else if current.kind === 'amount'}
						<AmountPanel number={current.number} token={current.token} />
					{:else if current.kind === 'hash'}
						<Rows rows={hashRows(current.hex)} />
					{:else if current.kind === 'date'}
						<Rows rows={dateRows(current.ms, Date.now())} />
					{:else if current.kind === 'block'}
						<BlockPanel height={current.height} />
					{:else if current.kind === 'denom'}
						<DenomPanel denom={current.denom} />
					{:else if current.kind === 'bytes'}
						<Rows rows={bytesRows(current.bytes, current.from)} />
						{#if calldata}
							<div class="bg-band text-muted-foreground flex h-8 items-center border-y px-3 text-xs">As calldata</div>
							<Rows rows={[{ label: 'Selector', value: calldata.selector }, ...calldata.words.map((w, i) => ({ label: `Word ${i}`, value: w }))]} />
						{/if}
					{/if}
				</div>
			{/key}
		</Section>
	{/if}
</div>
