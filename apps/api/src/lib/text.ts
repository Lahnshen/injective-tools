// Names and descriptions written by whoever made a token or launched a coin: anything can be in them.

// Control characters, characters that draw nothing (zero-width ones, blank Hangul letters), and the bidi overrides and
// isolates that can make a name read differently from what it is.
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u115f\u1160\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\u3164\ufeff\uffa0]/g

/** A string field as display text: other types are dropped, invisible characters removed, spaces collapsed, cut to `max`. */
export function text(value: unknown, max: number, { multiline = false } = {}): string | undefined {
	if (typeof value !== 'string') return undefined
	// Whitespace becomes plain spaces (descriptions keep their line breaks, at most one blank line in a row), then the
	// invisible characters go.
	const clean = (line: string) => line.replace(/\s+/g, ' ').replace(INVISIBLE, '').trim()
	const s = multiline
		? value
				.split(/\r\n?|\n/)
				.map(clean)
				.join('\n')
				.replace(/\n{3,}/g, '\n\n')
				.trim()
		: clean(value)
	if (!s) return undefined
	return s.length > max ? `${[...s].slice(0, max - 1).join('')}…` : s
}

/** Name, symbol and description limits: long enough for any real coin, short enough not to break a layout. */
export const MAX = { name: 64, symbol: 24, description: 600 } as const
