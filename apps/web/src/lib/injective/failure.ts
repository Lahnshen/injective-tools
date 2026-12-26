// How every page says that a transaction didn't go through.
import { dismiss, toast, updateToast, type Toast } from '$lib/stores/toasts.svelte'
import { txUrl } from './config'
import { TxUnconfirmed, UserRejected } from './tx'

/**
 * A toast for the transaction called `what` ("Claim rewards") that didn't go through, in place of its pending one (`id`).
 * Someone who said no in the wallet knows it: that one just closes. One that was sent and may still get into a block
 * isn't called failed.
 */
export function toastFailure(what: string, err: unknown, id?: number) {
	if (err instanceof UserRejected) {
		if (id !== undefined) dismiss(id)
		return
	}
	const { txHash } = err as { txHash?: string }
	const href = txHash ? txUrl(txHash) : undefined
	const show = (t: Omit<Toast, 'id'>, ms: number) => void (id === undefined ? toast(t, ms) : updateToast(id, t, ms))
	if (err instanceof TxUnconfirmed) show({ kind: 'info', title: 'Not confirmed yet', body: 'It may still go through: check it before trying again.', href }, 60_000)
	else show({ kind: 'error', title: `${what} failed`, body: err instanceof Error ? err.message : String(err), href }, 10_000)
}
