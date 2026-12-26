// The token being made, kept while the app is open: switching to "Yours" and back, or to another page, doesn't lose it.
import { DEFAULT_DECIMALS } from './token'

export const draft = $state({
	name: '',
	symbol: '',
	logo: '',
	description: '',
	/** As typed, grouped by thousands. */
	supply: '',
	decimals: DEFAULT_DECIMALS,
	/** '' while it follows the symbol. */
	subdenom: '',
	keepControl: true,
	adminBurn: false,
})

export function resetDraft() {
	Object.assign(draft, { name: '', symbol: '', logo: '', description: '', supply: '', decimals: DEFAULT_DECIMALS, subdenom: '', keepControl: true, adminBurn: false })
}
