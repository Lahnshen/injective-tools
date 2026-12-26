// Asking several servers the same thing without waiting out the ones that hang, and without asking all of them each time.

/** The first answer of `tasks`: each starts when the one before it failed, or hasn't answered within `ms`. Throws the last failure when all do. */
export function firstOf<T>(tasks: (() => Promise<T>)[], ms: number): Promise<T> {
	return new Promise((resolve, reject) => {
		let next = 0
		let running = 0
		let settled = false
		let timer: ReturnType<typeof setTimeout> | undefined
		const start = () => {
			clearTimeout(timer)
			if (settled) return
			const task = tasks[next++]
			if (!task) return
			running++
			if (next < tasks.length) timer = setTimeout(start, ms)
			task().then(
				(value) => {
					settled = true
					clearTimeout(timer)
					resolve(value)
				},
				(err) => {
					running--
					if (next < tasks.length) start()
					else if (!running) reject(err)
				},
			)
		}
		if (tasks.length) start()
		else reject(new Error('Nobody to ask.'))
	})
}
