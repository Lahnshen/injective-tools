// The page's title and actions, for the bar at the top of the window: PageHeader puts them here, the layout shows them.
import type { Snippet } from 'svelte'
import { MediaQuery } from 'svelte/reactivity'

export interface PageBar {
	title: string
	/** After the title: words, or a snippet (an account's addresses). */
	subtitle?: string | Snippet
	/** The page this one belongs to. */
	back?: { href: string; label: string }
	/** Before the title: a coin's picture. */
	lead?: Snippet
	/** On the right. */
	actions?: Snippet
}

/** The bar shows from `md` up; on a phone PageHeader shows itself, above the page. */
export const wide = new MediaQuery('(min-width: 48rem)')

class Bar {
	current = $state.raw<PageBar>()
	/**
	 * Whose the bar is, kept out of Svelte's state: a header that goes in the same update as another comes reads what the
	 * state was before that update, and would clear the new one's.
	 */
	#owner: PageBar | undefined

	take(bar: PageBar) {
		this.current = this.#owner = bar
	}
	/** Empties the bar, unless another header has taken it. */
	leave(bar: PageBar) {
		if (this.#owner === bar) this.current = this.#owner = undefined
	}
}
export const pageBar = new Bar()
