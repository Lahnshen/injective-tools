/**
 * A signal for fetch that aborts after `ms`, or as soon as `signal` does. Every request gets one: a server that hangs
 * would otherwise leave its page loading forever. (For what isn't a fetch: poll.ts withTimeout.)
 */
export const deadline = (ms: number, signal?: AbortSignal | null): AbortSignal => (signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms))

/** The error of a request that ran into its deadline. */
export const timedOut = (err: unknown): boolean => err instanceof DOMException && err.name === 'TimeoutError'
