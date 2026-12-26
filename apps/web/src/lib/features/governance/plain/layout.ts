// How the settings a proposal changes are laid out: the same change made to many markets is said once, with the markets
// it's made to; one setting that gets a value of its own on each market becomes a list of markets under that setting.
import type { Change } from './types'

/**
 * Rows under a heading: the markets they're about (`names`), or the setting they all change (`setting`). `kind` is what
 * the markets are when they're all the same ("USDC perpetuals"): their names then leave it out.
 */
export type Block = { names?: string[]; setting?: { what: string; why?: string }; kind?: string; rows: Change[] }

const said = (c: Change) => `${c.what}\n${c.from ?? ''}\n${c.to}`

/** "/USDC PERP", when there are several markets and they all end in it. */
function sharedEnd(names: string[]): string | undefined {
	const end = names.length > 1 ? /\/\S+ PERP$/.exec(names[0])?.[0] : undefined
	return end && names.every((n) => n.endsWith(end)) ? end : undefined
}
const kindOf = (end: string) => `${end.slice(1, -' PERP'.length)} perpetuals`
const without = (names: string[], end: string) => names.map((n) => n.slice(0, -end.length))

export function layout(changes: Change[]): Block[] {
	const groups: { name?: string; rows: Change[] }[] = []
	for (const c of changes) {
		const last = groups.at(-1)
		if (last && last.name === c.group) last.rows.push(c)
		else groups.push({ name: c.group, rows: [c] })
	}

	const blocks: { names: string[]; rows: Change[] }[] = []
	const bySame = new Map<string, { names: string[] }>()
	for (const g of groups) {
		const key = g.rows.map(said).join('\n\n')
		const same = g.name !== undefined ? bySame.get(key) : undefined
		if (same) {
			if (!same.names.includes(g.name!)) same.names.push(g.name!)
			continue
		}
		const block = { names: g.name !== undefined ? [g.name] : [], rows: g.rows }
		blocks.push(block)
		if (g.name !== undefined) bySame.set(key, block)
	}

	const setting = blocks[0]?.rows[0]
	if (blocks.length > 1 && blocks.every((b) => b.names.length > 0 && b.rows.length === 1 && b.rows[0].what === setting.what)) {
		const end = sharedEnd(blocks.flatMap((b) => b.names))
		return [
			{
				setting: { what: setting.what, ...(setting.why ? { why: setting.why } : {}) },
				...(end ? { kind: kindOf(end) } : {}),
				rows: blocks.map(({ names, rows: [{ from, to }] }) => ({ what: (end ? without(names, end) : names).join(', '), ...(from !== undefined ? { from } : {}), to })),
			},
		]
	}
	return blocks.map(({ names, rows }) => {
		if (!names.length) return { rows }
		const end = sharedEnd(names)
		return end ? { names: without(names, end), kind: kindOf(end), rows } : { names, rows }
	})
}
