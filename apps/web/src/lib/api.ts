// The app's own API (apps/api, Hono). In development Vite proxies /api to it (see vite.config.ts).
import { deadline, timedOut } from './deadline'

const API_URL = ((import.meta.env.VITE_API_URL as string | undefined) || '/api').replace(/\/$/, '')

export class ApiError extends Error {
	constructor(message: string, readonly status: number) {
		super(message)
	}
}

/**
 * In how many ms to ask again after our server turned a request away for coming too often (429: several people behind
 * one address, or pages opened in a hurry). Nothing was done yet, so any request may be sent again. Undefined: it isn't
 * worth it (another answer, a wait that's too long, asked three times already). Not all at the same moment.
 */
export function againIn(status: number, retryAfter: string | null, tries: number): number | undefined {
	const seconds = Number(retryAfter)
	if (status !== 429 || !(seconds > 0 && seconds <= 8) || tries > 3) return
	return (seconds + Math.random() * 2 * tries) * 1000
}

async function call<T>(path: string, init?: RequestInit, timeoutMs = 30_000): Promise<T> {
	const signal = deadline(timeoutMs, init?.signal)
	let res: Response
	try {
		for (let tries = 1; ; tries++) {
			res = await fetch(API_URL + path, { ...init, signal })
			const wait = againIn(res.status, res.headers.get('Retry-After'), tries)
			if (wait === undefined) break
			await new Promise((go) => setTimeout(go, wait))
		}
	} catch (err) {
		// A caller's own abort stays an AbortError (callers ignore those); the rest gets words a page can show.
		if (err instanceof DOMException && err.name === 'AbortError') throw err
		throw new ApiError(timedOut(err) ? 'The server took too long to answer.' : 'Couldn’t reach the server. Check your connection.', 0)
	}
	const body = await res.json().catch(() => undefined)
	if (!res.ok) throw new ApiError((body as { error?: string } | undefined)?.error ?? `Request failed (${res.status})`, res.status)
	// A 200 that isn't JSON (a proxy's error page, index.html for a path the API doesn't have) is no answer.
	if (body === undefined) throw new ApiError('The server sent an unreadable answer.', res.status)
	return body as T
}

/** `timeoutMs`: for an answer that takes the server longer than the usual 30 seconds. */
export const apiGet = <T>(path: string, init?: RequestInit, timeoutMs?: number) => call<T>(path, init, timeoutMs)
export const apiPost = <T>(path: string, body: unknown, init?: RequestInit) =>
	call<T>(path, { ...init, method: 'POST', headers: { 'content-type': 'application/json', ...init?.headers }, body: JSON.stringify(body) })
