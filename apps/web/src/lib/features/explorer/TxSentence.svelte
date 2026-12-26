<script lang="ts">
	import { untrack } from 'svelte'
	import type { ExplorerTx } from './api'
	import { sentenceFor } from './describe/registry'
	import type { Part } from './describe/types'
	import Parts from './parts/Parts.svelte'

	// What a transaction does, in one line for a list: its first message's sentence ("Send 5 INJ to inj1…"), its short
	// action until that is made (it may look up a market or a contract's name). Its links stay clickable in a row that is
	// a link. Props: tx, label (the short action), account? (whose list it is: a payment to it reads "Receive …"),
	// bind:title? (what it turned out to do, once it is known: "Sell meme coin" for what the label calls a contract call).
	let { tx, label, account, title = $bindable() }: { tx: ExplorerTx; label: string; account?: string; title?: string } = $props()

	let parts = $state.raw<Part[]>()
	$effect(() => {
		const [current, whose] = [tx, account]
		let live = true
		parts = undefined
		// untrack: a describer reading app state (the token list) must not make this effect run again.
		untrack(() => sentenceFor(current, whose)).then((found) => live && ({ title, parts } = found))
		return () => (live = false)
	})
</script>

<span class="[&_a]:relative [&_a]:z-10">{#if parts}<Parts {parts} />{:else}{label}{/if}</span>
