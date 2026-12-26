// In-memory cache with in-flight de-duplication: concurrent callers share one upstream request, and a failed refresh
// keeps serving the last good value (stale) instead of failing, until it is `maxStaleMs` past its ttl.
// Entries remember how long they may be served (ttl + maxStale); a sweep drops expired ones so per-address and
// per-denom keys don't grow without bound. Expiry alone isn't enough (a loop over made-up addresses adds keys faster
// than they expire), so the store also holds at most MAX_ENTRIES.
type Entry<T> = { value?: T; at: number; keepMs: number; pending?: Promise<T> }
const store = new Map<string, Entry<unknown>>()

const MAX_ENTRIES = 50_000
// Past the cap, 1% goes at once: a Map iteration walks over the slots of deleted entries until the table is rebuilt,
// so dropping one entry per write costs ~25 µs each (measured in Bun) where a batch costs ~0.25 µs per write.
const EVICT_BATCH = 500
const SWEEP_MS = 5 * 60_000
setInterval(() => {
	const now = Date.now()
	for (const [key, e] of store) if (!e.pending && now - e.at > e.keepMs) store.delete(key)
}, SWEEP_MS).unref?.()

/**
 * Writes an entry at the end of the store: a Map keeps insertion order, and re-setting a key would keep its old place,
 * so it is deleted first. The front then holds the entries written longest ago; past the cap, those are dropped,
 * except the ones with a request in flight (their callers are waiting on them).
 */
function put(key: string, entry: Entry<unknown>) {
	store.delete(key)
	store.set(key, entry)
	if (store.size <= MAX_ENTRIES) return
	for (const [k, e] of store) {
		if (store.size <= MAX_ENTRIES - EVICT_BATCH) break
		if (!e.pending) store.delete(k)
	}
}

export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>, maxStaleMs = 10 * 60_000): Promise<T> {
	const entry = store.get(key) as Entry<T> | undefined
	const now = Date.now()
	const keepMs = ttlMs + maxStaleMs
	if (entry?.value !== undefined && now - entry.at < ttlMs) return entry.value
	if (entry?.pending) return entry.pending
	// `current` guards against a request that was invalidated while in flight overwriting a newer entry.
	const current = () => (store.get(key) as Entry<T> | undefined)?.pending === pending
	const pending: Promise<T> = load()
		.then((value) => {
			if (current()) put(key, { value, at: Date.now(), keepMs })
			return value
		})
		.catch((err) => {
			const old = store.get(key) as Entry<T> | undefined
			if (old?.value !== undefined && Date.now() - old.at < maxStaleMs) {
				if (current()) put(key, { value: old.value, at: old.at, keepMs })
				return old.value
			}
			if (current()) store.delete(key)
			throw err
		})
	put(key, { ...entry, at: entry?.at ?? 0, keepMs, pending })
	return pending
}

/** Forgets a key, so the next cached() call loads it again (e.g. an account read right after a tx). */
export function invalidate(key: string) {
	store.delete(key)
}

/**
 * True at most once in `ms` for a key: what a visitor may ask for again and again (a fresh read of an account) can't turn
 * every request into upstream calls. Kept with the entries above, so it's forgotten like them.
 */
export function firstIn(ms: number, key: string): boolean {
	const last = store.get(key)
	if (last && Date.now() - last.at < ms) return false
	put(key, { value: true, at: Date.now(), keepMs: ms })
	return true
}
