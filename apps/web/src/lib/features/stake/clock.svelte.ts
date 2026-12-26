// A clock that ticks once a second while a component that counts rewards is on the page (one timer for all of them).
let now = $state(Date.now())
let users = 0
let timer: ReturnType<typeof setInterval> | undefined

/** Call while a component initialises: the clock runs as long as it's mounted. */
export function useClock() {
	$effect(() => {
		if (users++ === 0) {
			now = Date.now()
			timer = setInterval(() => (now = Date.now()), 1000)
		}
		return () => {
			if (--users === 0) clearInterval(timer)
		}
	})
}

/** The time of the last tick (ms). */
export const clockNow = () => now
