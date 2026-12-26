// NFTs whose names and pictures the API is still reading (`unread`) come with a later answer. While some are shown, the
// NFT list is asked for again, less and less often, and only while the page is visible: a hidden tab asks once it's back.

/** When to ask again, in seconds after the list first showed something unread. */
const AT_S = [6, 12, 20, 30, 45, 60]

/** Calls `refresh` on that schedule; the returned function stops it. */
export function followUnread(refresh: () => void): () => void {
	let step = 0
	let timer: ReturnType<typeof setTimeout> | undefined
	const visible = () => {
		document.removeEventListener('visibilitychange', visible)
		if (document.visibilityState === 'visible') ask()
		else document.addEventListener('visibilitychange', visible)
	}
	const ask = () => {
		refresh()
		next()
	}
	const next = () => {
		if (step >= AT_S.length) return
		const wait = (AT_S[step]! - (AT_S[step - 1] ?? 0)) * 1000
		step++
		timer = setTimeout(visible, wait)
	}
	next()
	return () => {
		clearTimeout(timer)
		document.removeEventListener('visibilitychange', visible)
	}
}
