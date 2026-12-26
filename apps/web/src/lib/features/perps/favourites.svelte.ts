// The perps markets starred in this browser (the star in the market bar and the selector), kept in localStorage.
import { SvelteSet } from 'svelte/reactivity'

const KEY = 'hub-perps-favourites'

function load(): string[] {
	try {
		const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
		return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : []
	} catch {
		return []
	}
}

export const favourites = new SvelteSet<string>(load())

export function toggleFavourite(marketId: string) {
	if (favourites.has(marketId)) favourites.delete(marketId)
	else favourites.add(marketId)
	try {
		localStorage.setItem(KEY, JSON.stringify([...favourites]))
	} catch {
		// Storage blocked: starred for this visit only.
	}
}
