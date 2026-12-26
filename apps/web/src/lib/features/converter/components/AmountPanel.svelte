<script lang="ts">
	import { untrack } from 'svelte'
	import TokenSelect from '$lib/components/TokenSelect.svelte'
	import { fmtUsd, toBase, toHuman } from '$lib/format'
	import { INJ_DENOM } from '$lib/injective/config'
	import { tokenOf, tokens, usdValue } from '$lib/tokens/tokens.svelte'
	import { amountRows, type Row } from '../forms'
	import { readAs } from '../numbers'
	import CopyButton from './CopyButton.svelte'
	import Rows from './Rows.svelte'

	// An amount in whole tokens and in base units, both editable and exact (bigint), and what else it is: USD at today's
	// price, hex, gwei for INJ. `number` is what was typed (an exact decimal), `token` the word after it ("usdc"), if any.
	let { number, token }: { number: string; token?: string } = $props()

	/** The token a word names: a denom, or a symbol (a verified token first, then the one worth most). */
	function find(word: string | undefined): string | undefined {
		if (!word) return INJ_DENOM
		const lower = word.toLowerCase()
		if (tokens.byDenom[word]) return word
		const named = tokens.list.filter((t) => t.symbol.toLowerCase() === lower)
		named.sort((a, b) => Number(b.verified) - Number(a.verified) || (tokens.prices[b.denom] ?? 0) - (tokens.prices[a.denom] ?? 0))
		return named[0]?.denom
	}

	let denom = $state(INJ_DENOM)
	let human = $state('')
	let raw = $state('')
	const unknown = $derived(token && !find(token) ? token : undefined)

	// A new number or token typed above starts over: the token it names, the number in the field it most likely belongs to.
	// (Again once the token list is in; a price that moves doesn't undo what was typed below.)
	$effect(() => {
		const [typed, word] = [number, token]
		void tokens.loaded
		untrack(() => {
			const picked = find(word) ?? INJ_DENOM
			const decimals = tokenOf(picked).decimals
			denom = picked
			if (readAs(typed, decimals) === 'base') {
				raw = typed
				human = toHuman(raw, decimals)
			} else {
				human = typed
				raw = toBase(typed, decimals)?.toString() ?? ''
			}
		})
	})

	const decimals = $derived(tokenOf(denom).decimals)
	const base = $derived(/^\d+$/.test(raw) ? BigInt(raw) : undefined)
	const usd = $derived(base === undefined ? undefined : usdValue(denom, base))
	const rows = $derived.by((): Row[] => {
		if (base === undefined) return []
		const list = amountRows(base, decimals, denom === INJ_DENOM)
		if (usd !== undefined) list.unshift({ label: 'USD', value: fmtUsd(usd), plain: true, info: 'At today’s price' })
		return list
	})

	function typedHuman(text: string) {
		human = text
		raw = toBase(text, decimals)?.toString() ?? ''
	}
	function typedRaw(text: string) {
		raw = text.replace(/[\s,_]/g, '')
		human = /^\d+$/.test(raw) ? toHuman(raw, decimals) : ''
	}
	function picked(next: string) {
		// Another token keeps the amount in tokens: "1.5" stays 1.5, in the new token's base units.
		denom = next
		raw = toBase(human, tokenOf(next).decimals)?.toString() ?? ''
	}
</script>

<div class="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-2 gap-y-1 border-b px-3 pt-2.5 pb-3 max-sm:grid-cols-1">
	<label class="flex min-w-0 flex-col gap-1">
		<span class="text-muted-foreground text-xs leading-4">In tokens</span>
		<span class="flex min-w-0 items-center gap-1.5">
			<input class="field font-mono text-xs" inputmode="decimal" autocomplete="off" spellcheck="false" value={human} oninput={(e) => typedHuman(e.currentTarget.value)} />
			<TokenSelect value={denom} label="Token" onchange={picked} />
		</span>
	</label>
	<label class="flex min-w-0 flex-col gap-1">
		<span class="text-muted-foreground flex items-center justify-between text-xs leading-4">
			<span>In base units</span>
			<span class="tabular-nums">{decimals} decimals</span>
		</span>
		<span class="flex min-w-0 items-center gap-0.5">
			<input class="field font-mono text-xs" inputmode="numeric" autocomplete="off" spellcheck="false" value={raw} oninput={(e) => typedRaw(e.currentTarget.value)} />
			<CopyButton text={raw} label="base units" />
		</span>
	</label>
	{#if unknown}<p class="text-muted-foreground col-span-full text-xs leading-4">No listed token is called “{unknown}”: pick one.</p>{/if}
</div>
{#if rows.length}
	<Rows {rows} />
{:else}
	<p class="text-muted-foreground px-3 py-2.5 text-xs leading-4">Type a whole number of base units, or an amount in tokens.</p>
{/if}
