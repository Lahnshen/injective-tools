// The /dev pages (the UI kit and the charts, to look at) are for `vite dev` only: in a production build every /dev route is a 404.
// import.meta.env.DEV is replaced at build time, so the check can't be switched off from the browser.
import { error } from '@sveltejs/kit'

export function load() {
	if (!import.meta.env.DEV) error(404, 'Not found')
}
