// Polling instead of streams: runs `load` soon after the call, then every `ms` while the tab is visible, and again as
// soon as a hidden tab comes back. A run never overlaps the previous one. Returns a stop function ($effect cleanup).
export function poll(load: () => Promise<unknown>, ms: number): () => void {
	let timer: ReturnType<typeof setTimeout> | undefined
	let running = false
	let stopped = false

	async function tick() {
		clearTimeout(timer)
		if (stopped) return
		if (document.visibilityState === 'visible' && !running) {
			running = true
			try {
				await load()
			} catch {
				// Loaders keep their own error state; the next run tries again.
			} finally {
				running = false
			}
		}
		if (!stopped) timer = setTimeout(tick, ms)
	}

	const onVisibility = () => {
		if (document.visibilityState === 'visible') void tick()
	}
	document.addEventListener('visibilitychange', onVisibility)
	// Started on the next task, so an $effect that calls poll() doesn't track what `load` reads.
	timer = setTimeout(tick, 0)

	return () => {
		stopped = true
		clearTimeout(timer)
		document.removeEventListener('visibilitychange', onVisibility)
	}
}

/** Rejects when `promise` hasn't settled within `ms`, so a request that hangs can't hold a poll (or a skeleton) forever. */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined
	const timeout = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('The request took too long.')), ms)))
	return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

/**
 * Reads what a transaction changed: now, then 1.5 s and 4 s later, since the node that answers can be a block or two behind
 * the one that confirmed it. Returns a stop function.
 */
export function afterTx(load: () => unknown): () => void {
	const timers = [0, 1_500, 4_000].map((ms) => setTimeout(load, ms))
	return () => timers.forEach(clearTimeout)
}
