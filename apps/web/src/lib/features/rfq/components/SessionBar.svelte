<script lang="ts">
	import Badge from '$lib/components/Badge.svelte'
	import { Spinner } from '$lib/components/ui/spinner'
	import { fmtRaw } from '$lib/format'
	import { INJ_DECIMALS, txUrl } from '$lib/injective/config'
	import { toastFailure } from '$lib/injective/failure'
	import { toast, updateToast } from '$lib/stores/toasts.svelte'
	import { desk, disable, gasEnough, streamState } from '../desk.svelte'

	// One quiet line, as tall as the account's rows above it, while one-click trading (the RFQ session) is on or has run out of gas: the days and gas left in its
	// title, and Turn off (revokes the key's grant and fee allowance, then deletes it from this browser). Turning it on or
	// renewing it is the order button's job, so nothing shows while it's off.

	let busy = $state(false)
	const daysLeft = $derived(desk.session ? Math.max(0, Math.ceil((desk.session.expiresAt - Date.now()) / 86_400_000)) : 0)
	const connection = $derived(streamState())
	const offline = $derived(!!connection && connection !== 'connected' && connection !== 'idle')

	async function off() {
		if (busy) return
		busy = true
		const id = toast({ kind: 'pending', title: 'Turn off one-click trading', body: 'Confirm in your wallet…' })
		try {
			const result = await disable()
			updateToast(id, { kind: 'success', title: 'One-click trading off', body: 'The key is deleted from this browser.', href: result ? txUrl(result.txHash) : undefined })
		} catch (err) {
			toastFailure('Turning it off', err, id)
		} finally {
			busy = false
		}
	}
</script>

{#if desk.session && !desk.checking}
	<p class="text-muted-foreground flex h-6 items-center justify-between gap-3 text-xs">
		<span class="flex min-w-0 items-center gap-1.5" title="{daysLeft} days{desk.gasLeft === undefined ? '' : ` and ${fmtRaw(desk.gasLeft, INJ_DECIMALS, 3)} INJ of gas`} left">
			One-click trading
			{#if gasEnough()}<Badge tone="success">On</Badge>{:else}<Badge tone="warning">Out of gas</Badge>{/if}
			{#if offline}<span class="text-warning">Reconnecting…</span>{/if}
		</span>
		<button
			type="button"
			class="hover:text-foreground inline-flex shrink-0 items-center gap-1 underline-offset-2 transition-colors hover:underline disabled:opacity-50"
			disabled={busy || desk.busy}
			onclick={off}
		>
			{#if busy}<Spinner class="size-3" />{/if}Turn off
		</button>
	</p>
{/if}
