import { redirect } from '@sveltejs/kit'
import type { PageLoad } from './$types'

// Onboard is now Consolidate: old links keep working, query string included.
export const load: PageLoad = ({ url }) => {
	redirect(307, `/consolidate${url.search}`)
}
