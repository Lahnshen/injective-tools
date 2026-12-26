<script lang="ts">
	import Modal from '$lib/components/Modal.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { broadcast, canSendEvm, sendEvmTx } from '$lib/injective/tx'
	import { wallet } from '$lib/wallet/wallet.svelte'
	import RecipientField from '$lib/features/portfolio/components/RecipientField.svelte'
	import { noteTransfer, safeImage } from './api'
	import NftThumb from './NftThumb.svelte'
	import { NftRecipient } from './recipient.svelte'
	import RecipientNotices from './RecipientNotices.svelte'
	import { evmTransferTx, simulateEvm } from './transfer'
	import type { OwnedNft } from './types'

	// Sends one NFT the connected account holds to another account (from the portfolio's NFT grid). EVM collections
	// need an EVM wallet (safeTransferFrom on Injective EVM); CW721 ones work with any wallet. ERC-1155 asks how many of
	// the held copies to send. Warns before sending to a contract or to yourself, refuses burn addresses, and dry-runs EVM
	// transfers before the wallet opens.
	// Props: bind:open, item, onDone(gone) (after the transfer is confirmed; gone: the account holds none of it any more).
	interface Props {
		open: boolean
		item: OwnedNft
		onDone: (gone: boolean) => void
	}
	let { open = $bindable(false), item, onDone }: Props = $props()

	const cw = $derived(item.standard === 'cw721')
	const multi = $derived(item.standard === 'erc1155')
	const to = new NftRecipient(() => cw)
	let amountText = $state('1')

	// ERC-1155: a whole number of copies, at least 1 and at most what the account holds.
	const held = $derived(BigInt(item.amount))
	const amount = $derived(/^\d{1,30}$/.test(amountText.trim()) ? BigInt(amountText.trim()) : undefined)
	const amountError = $derived(
		!multi ? undefined : amount === undefined || amount < 1n ? 'Enter a whole number of copies' : amount > held ? `You hold ${held} ${held === 1n ? 'copy' : 'copies'}` : undefined,
	)

	$effect(() => {
		if (!open) {
			to.reset()
			amountText = '1'
		}
	})

	const evmBlocked = $derived(!cw && !canSendEvm())
	const disabledReason = $derived(evmBlocked ? 'Needs an EVM wallet' : (to.entry ?? (amountError ? 'Enter a valid amount' : to.pending)))

	/** The last send left none of it here (one to yourself keeps it). */
	let gone = false

	async function run() {
		const recipient = to.recipient!
		const sender = wallet.injectiveAddress!
		const count = multi ? amount! : 1n
		gone = !to.self && count >= held
		let result
		if (cw) {
			// The message builder (sdk-ts) loads with the first CW721 transfer, not with the page.
			const { cw721TransferMsg } = await import('./transfer-msgs')
			result = await broadcast(cw721TransferMsg(sender, item.collection, recipient.inj, item.tokenId))
		} else {
			const from = wallet.evmAddress!
			const tx = evmTransferTx(item.standard as 'erc721' | 'erc1155', item.collection, from, recipient.evm!, [{ tokenId: item.tokenId, amount: count }])
			await simulateEvm(from, tx)
			result = await sendEvmTx(tx)
		}
		// The portfolio reloads fresh, and hides this NFT if it's gone.
		noteTransfer(sender, item.collection, item.tokenId, gone)
		return result
	}
</script>

<Modal bind:open title="Transfer {item.name}">
	<div class="flex flex-col gap-3">
		<!-- What is sent: its picture and name, in a tile. -->
		<div class="tile flex min-w-0 items-center gap-3 p-1.5 pr-3">
			<span class="block size-14 shrink-0"><NftThumb image={safeImage(item.image)} eager /></span>
			<div class="min-w-0">
				<p class="truncate leading-5 font-medium" title={item.name}>{item.name}</p>
				<p class="text-muted-foreground truncate text-xs leading-4" title={item.collectionName}>{item.collectionName}</p>
			</div>
		</div>

		<RecipientField bind:text={to.text} refused={to.refused} />

		{#if multi}
			<!-- A tile like the recipient's: the label and what's held, the number, then what's wrong. -->
			<label class={['tile block p-3 inset-ring transition-shadow', amountText.trim() !== '' && amountError ? 'inset-ring-destructive' : 'has-[input:focus]:inset-ring-ring inset-ring-transparent']}>
				<span class="text-muted-foreground flex h-4 items-center justify-between gap-2 text-xs leading-4">
					Copies to send
					<span class="tabular-nums">
						You hold {held}
						<button type="button" class="text-foreground/80 hover:text-foreground ml-1 font-medium" onclick={() => (amountText = held.toString())}>Max</button>
					</span>
				</span>
				<input class="mt-1.5 block h-8 w-full min-w-0 bg-transparent text-2xl tracking-[-0.02em] tabular-nums outline-none" inputmode="numeric" autocomplete="off" aria-label="Copies to send" aria-invalid={!!amountError} bind:value={amountText} />
				{#if amountText.trim() !== '' && amountError}<span class="text-destructive mt-1.5 block text-xs leading-4">{amountError}</span>{/if}
			</label>
		{/if}

		<RecipientNotices {to} {evmBlocked} />

		<TxButton
			label="Send NFT"
			successTitle="NFT sent"
			{run}
			disabled={!!disabledReason}
			{disabledReason}
			onSuccess={() => {
				onDone(gone)
				open = false
			}}
		/>
	</div>
</Modal>
