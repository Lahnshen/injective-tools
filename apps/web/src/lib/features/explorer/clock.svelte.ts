/**
 * The current time, ticking every second while the calling component is mounted, so "12s ago" stays true between
 * refreshes. Call it while a component initialises; read `.now`.
 */
export function clock(): { readonly now: number } {
	let now = $state(Date.now())
	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 1000)
		return () => clearInterval(timer)
	})
	return {
		get now() {
			return now
		},
	}
}
