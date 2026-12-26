// Small helpers for the token modules: bounded concurrency and stale-while-revalidate caching.

/** Runs `fn` over `items` with at most `limit` calls in flight; results keep the input order. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
	const results = new Array<R>(items.length)
	let next = 0
	async function worker() {
		while (next < items.length) {
			const i = next++
			results[i] = await fn(items[i])
		}
	}
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
	return results
}

type SwrEntry<T> = { value?: T; loadedAt: number; triedAt: number; error?: unknown; pending?: Promise<T> }
const swrStore = new Map<string, SwrEntry<unknown>>()

/**
 * Stale-while-revalidate: the first call waits for `load`; later calls get the last value at once, and when it is
 * older than `ttlMs` a refresh starts in the background. A failed refresh keeps the last value, until it is `maxAgeMs`
 * old: then calls wait for a new one, or fail. For a few fixed keys: entries are never dropped.
 */
export function swr<T>(key: string, ttlMs: number, load: () => Promise<T>, maxAgeMs = Infinity): Promise<T> {
	const now = Date.now()
	let entry = swrStore.get(key) as SwrEntry<T> | undefined
	if (!entry) swrStore.set(key, (entry = { loadedAt: 0, triedAt: 0 }))
	const e = entry
	if (now - e.triedAt >= ttlMs && !e.pending) {
		e.pending = load()
			.then((value) => {
				e.value = value
				e.loadedAt = e.triedAt = Date.now()
				return value
			})
			.catch((err) => {
				if (e.value !== undefined) console.warn(`refresh of ${key} failed, serving the last value:`, err instanceof Error ? err.message : err)
				e.error = err
				// With a value to serve, retry in 30 s (or one TTL if shorter) rather than on every request while the upstream is down.
				e.triedAt = e.value === undefined ? 0 : Date.now() - ttlMs + Math.min(ttlMs, 30_000)
				throw err
			})
			.finally(() => {
				e.pending = undefined
			})
		// The background refresh's failure is handled above; don't let it surface as an unhandled rejection.
		if (e.value !== undefined) e.pending.catch(() => {})
	}
	if (e.value !== undefined && now - e.loadedAt < maxAgeMs) return Promise.resolve(e.value)
	return e.pending ?? Promise.reject(e.error)
}
