import { acceptedAt, KEY, stamp } from './accepted'

// Whether the terms are accepted, once per browser. The root layout asks (TermsDialog) before anything can be used.

function stored(): number | undefined {
	try {
		return acceptedAt(localStorage.getItem(KEY))
	} catch {
		return undefined // Storage is blocked: asked on every visit.
	}
}

let at = $state(stored())

export const terms = {
	/** When this browser accepted them (ms), undefined while it hasn't. */
	get acceptedAt() {
		return at
	},
}

export function acceptTerms() {
	at = Date.now()
	try {
		localStorage.setItem(KEY, stamp(at))
	} catch {
		// Storage is blocked: it holds until the page is closed.
	}
}

// The dialog's link opens the terms in a tab of their own, where they can be accepted too. A wallet's browser has no tabs:
// there the way back leads to this page as it was left.
const acceptedElsewhere = () => (at ??= stored())
addEventListener('storage', acceptedElsewhere)
addEventListener('pageshow', acceptedElsewhere)
