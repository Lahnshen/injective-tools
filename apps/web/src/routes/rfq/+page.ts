import { redirect } from '@sveltejs/kit'
import { perpUrl } from '$lib/features/trade/links'
import type { PageLoad } from './$types'

// The old RFQ page: RFQ is now how /perps trades the markets TrueCurrent quotes.
export const load: PageLoad = ({ url }) => {
	const id = url.searchParams.get('m')
	redirect(307, id ? perpUrl(id) : '/perps')
}
