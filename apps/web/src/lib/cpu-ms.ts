// @ts-nocheck: for the unit tests only, where bun has `process`.

/** How much work `run` is: the milliseconds of processor time it took. Not the clock's, which on a busy machine is mostly waiting. */
export function cpuMs(run: () => void): number {
	const before = process.cpuUsage()
	run()
	const { user, system } = process.cpuUsage(before)
	return (user + system) / 1000
}
