// Who NFTs go to, as the dialogs for one NFT and for several check it: a good address, never a burn address, an account
// (not a CosmWasm contract) for EVM NFTs, and a warning to confirm before sending to a contract or to yourself. Whether
// the address holds code is checked a moment after typing stops. Make it while a component starts (it runs an effect).
import { parseRecipient } from '$lib/features/portfolio/address'
import { wallet } from '$lib/wallet/wallet.svelte'
import { addressKind, isBurnAddress } from './transfer'

export class NftRecipient {
	text = $state('')
	understood = $state(false)
	/** Whether the address holds contract code; undefined while it's being checked. */
	kind = $state<'contract' | 'account' | 'unknown' | undefined>()

	#onlyCw721: () => boolean = () => false

	/** `onlyCw721`: every NFT is a CW721, which a CosmWasm contract may take too. */
	constructor(onlyCw721: () => boolean) {
		this.#onlyCw721 = onlyCw721
		$effect(() => {
			const r = this.recipient
			this.kind = undefined
			this.understood = false
			if (!r) return
			const timer = setTimeout(() => {
				void addressKind(r).then((k) => {
					if (r === this.recipient) this.kind = k
				})
			}, 300)
			return () => clearTimeout(timer)
		})
	}

	recipient = $derived.by(() => {
		const parsed = parseRecipient(this.text)
		return typeof parsed === 'string' ? undefined : parsed
	})
	/** Why this good address can't have them (shown in the field). */
	refused = $derived(
		!this.recipient ? undefined
		: isBurnAddress(this.recipient) ? 'A burn address'
		: !this.#onlyCw721() && !this.recipient.evm ? 'Needs an account, not a CosmWasm contract'
		: undefined,
	)
	self = $derived(!!this.recipient && this.recipient.inj === wallet.injectiveAddress)
	warning = $derived(
		this.self ? 'Your own address: nothing moves, but you still pay the fee.'
		: this.kind === 'contract' ? 'A contract: send only if it can hold and give back NFTs, or it may be lost.'
		: undefined,
	)
	/** What's wrong with what was typed, for the button. */
	entry = $derived(!this.text.trim() ? 'Enter a recipient' : !this.recipient || this.refused ? 'Check the recipient' : undefined)
	/** What's still to happen before it may go: the check, the warning confirmed. */
	pending = $derived(this.kind === undefined ? 'Checking the address…' : this.warning && !this.understood ? 'Confirm the warning above' : undefined)

	reset() {
		this.text = ''
		this.understood = false
	}
}
