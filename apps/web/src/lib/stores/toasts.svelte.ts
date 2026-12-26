// Small notifications at the corner of the screen: tx sent, failed, copied…
export type Toast = { id: number; kind: 'success' | 'error' | 'info' | 'pending'; title: string; body?: string; href?: string; linkLabel?: string }

export const toasts = $state<Toast[]>([])
let next = 1

/** Shows a toast; returns its id. Pending toasts stay until updated; others close after `ms`. */
export function toast(t: Omit<Toast, 'id'>, ms = 6000): number {
	const id = next++
	toasts.push({ id, ...t })
	if (t.kind !== 'pending') setTimeout(() => dismiss(id), ms)
	return id
}

/** Replaces a toast's content (e.g. pending → success), closing it later unless still pending. */
export function updateToast(id: number, t: Omit<Toast, 'id'>, ms = 6000) {
	const i = toasts.findIndex((x) => x.id === id)
	if (i === -1) return void toast(t, ms)
	toasts[i] = { id, ...t }
	if (t.kind !== 'pending') setTimeout(() => dismiss(id), ms)
}

export function dismiss(id: number) {
	const i = toasts.findIndex((x) => x.id === id)
	if (i !== -1) toasts.splice(i, 1)
}
