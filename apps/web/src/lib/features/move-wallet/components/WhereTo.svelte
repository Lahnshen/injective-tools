<script lang="ts">
	import { Button } from '$lib/components/ui/button'
	import { fmtAge } from '$lib/dates'
	import RecipientField from '$lib/features/portfolio/components/RecipientField.svelte'
	import { parseRecipient, type Recipient } from '$lib/features/portfolio/address'
	import { resource } from '$lib/resource.svelte'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import { checkRecipient, confirms } from '../recipient'
	import CheckLine from './CheckLine.svelte'

	// Step 1: where everything goes. The address is checked (valid, not this wallet, not a contract, used before or not),
	// then confirmed by typing its last 4 characters again: a wrong address here loses everything.
	// Props: bind:text, bind:confirm, oncontinue(recipient).
	let { text = $bindable(''), confirm = $bindable(''), oncontinue }: { text: string; confirm: string; oncontinue: (r: Recipient) => void } = $props()

	const typed = $derived(text.trim())
	const parsed = $derived(typed ? parseRecipient(typed) : undefined)
	const recipient = $derived(parsed && typeof parsed !== 'string' ? parsed : undefined)
	const self = $derived(!!recipient && recipient.inj === wallet.injectiveAddress)
	const check = resource(
		() => (recipient && !self ? `move:recipient:${recipient.inj}` : undefined),
		(signal) => checkRecipient(recipient!, signal),
	)
	// The answer for this address only: another one typed meanwhile shows "checking", not the last one's answer.
	const known = $derived(recipient && !self && check.value && !check.loading ? check.value : undefined)
	const contract = $derived(known?.kind === 'contract' || (!!recipient && !recipient.evm))
	const confirmed = $derived(!!recipient && confirms(confirm, typed))

	const blocked = $derived(
		!recipient ? 'Enter an address'
		: self ? 'That’s this wallet'
		: contract ? 'Not to a contract'
		: !known && !check.error ? 'Checking…'
		: !confirmed ? 'Type the last 4 characters'
		: undefined,
	)
</script>

<div class="flex flex-col gap-3 p-3">
	<RecipientField bind:text refused={self ? 'That’s this wallet' : undefined} />

	{#if recipient && !self}
		<ul class="flex flex-col gap-1">
			<CheckLine tone="ok">A valid Injective address</CheckLine>
			<CheckLine tone="ok">Not this wallet</CheckLine>
			{#if !recipient.evm}
				<CheckLine tone="bad">A contract: its tokens can only be moved by its own code</CheckLine>
			{:else if known}
				{#if known.kind === 'contract'}
					<CheckLine tone="bad">A contract: its tokens can only be moved by its own code</CheckLine>
				{:else if known.kind === 'unknown'}
					<CheckLine tone="warn">Couldn’t check whether it’s a contract</CheckLine>
				{:else}
					<CheckLine tone="ok">An account, not a contract</CheckLine>
				{/if}
				{#if known.kind !== 'contract'}
					{#if known.lastTxAt}
						<CheckLine tone="ok">Used before: its last transaction was {fmtAge(known.lastTxAt)} ago</CheckLine>
					{:else if known.exists === false || known.txs === 0}
						<CheckLine tone="warn">This address has never been used: make sure you have its keys</CheckLine>
					{:else}
						<CheckLine tone="warn">Couldn’t check its history: make sure you have its keys</CheckLine>
					{/if}
				{/if}
			{:else if check.error}
				<CheckLine tone="warn">
					Couldn’t check it.
					<button type="button" class="hover:text-foreground underline underline-offset-2" onclick={check.refresh}>Retry</button>
				</CheckLine>
			{:else}
				<CheckLine tone="busy">Checking the address…</CheckLine>
			{/if}
		</ul>
	{/if}

	{#if recipient && !self && !contract}
		<label class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 -mx-3 border-t px-3 pt-3">
			<span class="text-xs">Type the last 4 characters of the address</span>
			<input
				class={['field w-28 font-mono text-[13px]', confirm.length === 4 && !confirmed && 'border-destructive']}
				maxlength="4"
				autocomplete="off"
				autocapitalize="off"
				spellcheck="false"
				aria-invalid={confirm.length === 4 && !confirmed}
				bind:value={confirm}
			/>
		</label>
	{/if}

	<Button size="lg" class="w-full" disabled={!!blocked} onclick={() => recipient && oncontinue(recipient)}>{blocked ?? 'Continue'}</Button>
</div>
