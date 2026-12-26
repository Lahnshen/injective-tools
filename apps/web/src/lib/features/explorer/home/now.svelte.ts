/**
 * The current time, ticking every `every` ms while the calling component is mounted: what "0.4 s ago" and a count that
 * climbs are worked out from. Call it while a component initialises; read `.now`.
 */
export function ticking(every: number): { readonly now: number } {
	let now = $state(Date.now())
	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), every)
		return () => clearInterval(timer)
	})
	return {
		get now() {
			return now
		},
	}
}
