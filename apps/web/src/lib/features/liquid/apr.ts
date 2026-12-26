// What a year of hINJ and yINJ pays in INJ, as the chain pays it (lsdApr), with everything that takes: for a page that
// shows nothing else of theirs (Lend & Borrow).
import { apiGet } from '$lib/api'
import type { StakeOverview, Validator } from '$lib/features/stake/types'
import { hinjState, HYDRO, lsdApr, yinjState, type Product } from './hydro'

export async function loadLsdAprs(): Promise<Record<Product, number>> {
	const [overview, validators, hinj, yinj] = await Promise.all([apiGet<StakeOverview>('/stake/overview'), apiGet<Validator[]>('/stake/validators'), hinjState(), yinjState()])
	const commission = validators.find((v) => v.operatorAddress === HYDRO.validator)?.commission
	if (commission === undefined) throw new Error('Hydro’s validator isn’t in the active set.')
	return { hinj: lsdApr('hinj', overview.apr, commission, hinj), yinj: lsdApr('yinj', overview.apr, commission, yinj) }
}
