import { redirect } from '@sveltejs/kit'
import type { PageLoad } from './$types'

// The bridge had terms of its own; now there are some for the whole app. Old links keep working.
export const load: PageLoad = () => {
	redirect(307, '/terms')
}
