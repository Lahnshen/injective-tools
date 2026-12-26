<script lang="ts">
	import FlashIcon from '$lib/icons/flashlight-line.svelte'
	import GasIcon from '$lib/icons/gas-station-line.svelte'
	import ShieldIcon from '$lib/icons/shield-check-line.svelte'
	import IconTile from '$lib/components/IconTile.svelte'
	import Modal from '$lib/components/Modal.svelte'
	import TxButton from '$lib/components/TxButton.svelte'
	import { SESSION_DAYS } from '../config'
	import { desk, enable } from '../desk.svelte'

	// What enabling one-click trading (the RFQ session) does, in plain words, before the wallet asks to sign it.
	// Props: bind:open, renew? (the current session's gas allowance ran out).
	let { open = $bindable(false), renew = false }: { open: boolean; renew?: boolean } = $props()

	// Each with the icon of what it's about: speed, the permissions, gas.
	const points = [
		'Quotes last about 2 seconds, too short for a wallet popup: a key kept in this browser accepts them instead. It can only trade through TrueCurrent’s RFQ, not take anything out, and spends at most 0.1 INJ on gas.',
		// The bank permission is a GenericAuthorization for MsgSend (config.ts CONTRACT_GRANTS): any token, any amount. Say so.
		'TrueCurrent’s RFQ contract gets the permissions it needs from every trader: to trade for you, and to send any token from your account (it moves your USDC margin with it). Its admin can upgrade it, so enable this only if you trust TrueCurrent.',
		'0.0001 INJ goes to the key’s address, so it exists on chain. “Turn off” removes the key and every permission in one transaction.',
	]
	const ICONS = [FlashIcon, ShieldIcon, GasIcon]
</script>

<Modal
	bind:open
	title={renew ? 'Renew one-click trading' : 'Enable one-click trading'}
	description="For {SESSION_DAYS} days, this browser accepts quotes for you."
	size="sm"
>
	<ul class="flex flex-col gap-3">
		{#each points as point, i (point)}
			<li class="flex gap-3">
				<IconTile icon={ICONS[i]!} size="sm" />
				<p class="text-muted-foreground min-w-0 pt-1 text-xs leading-4">{point}</p>
			</li>
		{/each}
	</ul>
	<TxButton
		class="mt-3"
		label={renew ? 'Renew one-click trading' : 'Enable one-click trading'}
		successTitle="One-click trading enabled"
		disabled={!desk.user}
		run={enable}
		onSuccess={() => (open = false)}
	/>
</Modal>
