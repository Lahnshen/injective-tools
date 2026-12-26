// What a component reads from a server, and reads again: its value, why it failed, and Retry. The last value of each key is
// kept while the app is open, so a page that is opened again shows what it had at once and refreshes behind it.
import { untrack } from 'svelte'
import { poll, withTimeout } from './poll'

const MAX_KEPT = 200
const kept = new Map<string, unknown>()

function keep(key: string, value: unknown) {
	kept.delete(key)
	kept.set(key, value)
	if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value!)
}

export interface Resource<T> {
	/** The newest value of the current key; the one from before while it is read again. Undefined until there is one. */
	readonly value: T | undefined
	/** Why the last read failed; '' when it didn't. With a value, that one still stands. */
	readonly error: string
	readonly loading: boolean
	refresh(): Promise<void>
}

/**
 * What an optional source says: undefined while it may still answer, null when it has nothing or couldn't be read.
 * (`r.value ?? …` takes its "nothing" for "not yet", and the page waits for ever.)
 */
export const settled = <T>(r: Pick<Resource<T | null>, 'value' | 'error'>): T | null | undefined => (r.value !== undefined ? r.value : r.error ? null : undefined)

/**
 * Reads `load()` now and, with `every`, again each so many ms while the tab is visible. Call it while a component
 * initialises. `key()` says what is read (and what the value is kept under): another key starts over with that one's last
 * value; undefined reads nothing.
 */
export function resource<T>(key: () => string | undefined, load: (signal: AbortSignal) => Promise<T>, { every, timeout = 20_000 }: { every?: number; timeout?: number } = {}): Resource<T> {
	let latest = $state.raw<{ key: string; value: T }>()
	let error = $state('')
	let loading = $state(false)
	let run: () => Promise<void> = async () => {}

	$effect(() => {
		const name = key()
		if (name === undefined) return
		const abort = new AbortController()
		run = async () => {
			loading = true
			try {
				const value = await withTimeout(load(abort.signal), timeout)
				if (abort.signal.aborted) return
				keep(name, value)
				latest = { key: name, value }
				error = ''
			} catch (err) {
				if (!abort.signal.aborted) error = err instanceof Error ? err.message : 'The request failed.'
			} finally {
				if (!abort.signal.aborted) loading = false
			}
		}
		untrack(() => (error = ''))
		// Off this effect: what `load` reads must not make it start over.
		const stop = every ? poll(run, every) : void untrack(run)
		return () => {
			abort.abort()
			stop?.()
		}
	})

	return {
		get value() {
			const name = key()
			if (name === undefined) return undefined
			return latest?.key === name ? latest.value : (kept.get(name) as T | undefined)
		},
		get error() {
			return error
		},
		get loading() {
			return loading
		},
		refresh: () => run(),
	}
}
