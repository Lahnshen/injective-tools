// Choosing several of the portfolio's NFTs to send together. The portfolio owns it (sending ends it), its NFT box draws it:
// "Select" in the title bar starts it, a click on a tile chooses or not, the bar at the bottom sends.
import { SvelteSet } from 'svelte/reactivity'

export class NftPicker {
	active = $state(false)
	/** The chosen NFTs, by their holding's id. */
	chosen = new SvelteSet<string>()

	start() {
		this.chosen.clear()
		this.active = true
	}

	cancel() {
		this.active = false
		this.chosen.clear()
	}

	toggle(id: string) {
		if (!this.chosen.delete(id)) this.chosen.add(id)
	}

	/** All of these, or none of them. */
	set(ids: string[], on: boolean) {
		for (const id of ids) {
			if (on) this.chosen.add(id)
			else this.chosen.delete(id)
		}
	}
}
