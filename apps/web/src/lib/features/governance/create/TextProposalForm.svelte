<script lang="ts">
	import { goto } from '$app/navigation'
	import Card from '$lib/components/Card.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { broadcast } from '$lib/injective/tx'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { newProposalBy } from '../api'
	import type { GovParams } from '../types'
	import { basicsProblem } from './basics'
	import DepositField from './DepositField.svelte'
	import ProposalBasics from './ProposalBasics.svelte'

	// A text proposal: a title, a Markdown description and the initial deposit. Once it is on chain, the page opens it.
	// Props: params (gov parameters; undefined while loading, null when they couldn't be).
	let { params }: { params: GovParams | null | undefined } = $props()

	let title = $state('')
	let description = $state('')
	let deposit = $state(0n)
	let depositError = $state('')
	/** Looking up the new proposal's id after the tx, before leaving the page. */
	let opening = $state(false)

	const problem = $derived(opening ? 'Opening proposal…' : (basicsProblem(title, description) ?? (depositError || undefined)))

	/** Who sent the proposal and when (ms, taken before signing), to find it afterwards. */
	let sent: { proposer: string; at: number } | undefined

	// The message builder (sdk-ts) loads with the first press, not with the page.
	async function run() {
		const { textProposalMsg } = await import('./text-msgs')
		const proposer = wallet.injectiveAddress
		if (!proposer || problem) throw new Error(problem ?? 'Connect a wallet first.')
		sent = { proposer, at: Date.now() }
		return broadcast(textProposalMsg(proposer, title.trim(), description.trim(), deposit))
	}

	// The LCD can lag a block behind the tx, so a miss is tried once more before falling back to the list.
	async function openProposal() {
		if (!sent) return
		opening = true
		let id: number | undefined
		for (let attempt = 0; attempt < 2 && id === undefined; attempt++) {
			if (attempt) await new Promise((resolve) => setTimeout(resolve, 2_000))
			id = await newProposalBy(sent.proposer, sent.at).catch(() => undefined)
		}
		await goto(id === undefined ? '/governance' : `/governance/${id}`)
	}
</script>

<Card bodyClass="pt-2.5">
	<ProposalBasics bind:title bind:description />
	<div class="-mx-3 mt-3 border-t px-3 pt-3"><DepositField {params} bind:value={deposit} bind:error={depositError} /></div>
	<TxButton class="mt-3" label="Submit proposal" {run} disabled={!!problem} disabledReason={problem} successTitle="Proposal submitted" onSuccess={() => void openProposal()} />
</Card>
