// Gathers the keys asked for in the same turn of the event loop into one upstream request (or a few, when the upstream
// takes only so many at once): each token's history is cached on its own, yet the tokens missing from the cache are
// fetched together.

/**
 * A function that takes one key and answers its value, calling `run` once for all the keys asked before the next
 * timer tick, in chunks of at most `maxPerCall`. A chunk that fails fails only its own keys.
 */
export function batcher<K, V>(run: (keys: K[]) => Promise<Map<K, V>>, maxPerCall = Infinity): (key: K) => Promise<V | undefined> {
	let waiting: Map<K, PromiseWithResolvers<V | undefined>> | undefined
	return (key) => {
		if (!waiting) {
			const batch = (waiting = new Map())
			setTimeout(() => {
				waiting = undefined
				const keys = [...batch.keys()]
				for (let i = 0; i < keys.length; i += maxPerCall) {
					const chunk = keys.slice(i, i + maxPerCall)
					run(chunk).then(
						(values) => chunk.forEach((k) => batch.get(k)!.resolve(values.get(k))),
						(err) => chunk.forEach((k) => batch.get(k)!.reject(err)),
					)
				}
			}, 0)
		}
		let entry = waiting.get(key)
		if (!entry) waiting.set(key, (entry = Promise.withResolvers()))
		return entry.promise
	}
}
