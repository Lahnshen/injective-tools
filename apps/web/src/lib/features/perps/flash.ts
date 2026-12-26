// A number that flashes in its direction when it changes while you look: `{@attach flash(price)}` on its element. The
// class is taken off and put back, so the animation runs again on every change; app.css turns it off for reduced motion.
import type { Attachment } from 'svelte/attachments'
import { still } from '$lib/motion'

const last = new WeakMap<Element, number>()

export function flash(value: number | undefined): Attachment {
	return (el) => {
		const before = last.get(el)
		if (value === undefined || !Number.isFinite(value)) return
		last.set(el, value)
		if (before === undefined || before === value) return
		el.classList.remove('flash-up', 'flash-down')
		// Reading the layout restarts the animation when the same class comes back.
		void (el as HTMLElement).offsetWidth
		el.classList.add(value > before ? 'flash-up' : 'flash-down')
	}
}

/** A row whose value changed lights up for 300 ms: `{@attach blink(size)}` (a book level whose size moved). */
const sizes = new WeakMap<Element, number>()

export function blink(value: number): Attachment {
	return (el) => {
		const before = sizes.get(el)
		sizes.set(el, value)
		if (before === undefined || before === value || still()) return
		el.animate([{ backgroundColor: 'color-mix(in oklch, var(--foreground), transparent 90%)' }, { backgroundColor: 'transparent' }], { duration: 300, easing: 'ease-out' })
	}
}
