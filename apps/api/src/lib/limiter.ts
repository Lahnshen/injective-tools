/** Runs at most `max` tasks at once; the rest wait in order. */
export function limiter(max: number) {
	let active = 0
	const queue: (() => void)[] = []
	return async function run<T>(task: () => Promise<T>): Promise<T> {
		if (active < max) active++
		else await new Promise<void>((resolve) => queue.push(resolve)) // a finished task hands its place over
		try {
			return await task()
		} finally {
			const next = queue.shift()
			if (next) next()
			else active--
		}
	}
}
