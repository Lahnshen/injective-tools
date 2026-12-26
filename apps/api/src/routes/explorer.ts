import { Hono } from 'hono'
import { UpstreamError } from '../lib/http'
import { namesOf, parseHash, type Kind } from '../lib/signatures'

// /api/explorer — what the explorer needs from elsewhere than the chain.
//   GET /signatures?functions=0x…,0x…&events=0x…   The names of EVM functions (4-byte selectors, at most 60) and events
//       (32-byte topics, at most 40): { functions: { "0xac9650d8": "multicall(bytes[])" }, events: { … } }; what nobody
//       knows is absent. From Sourcify's signature database, checked (lib/signatures.ts) and kept.
export const router = new Hono()

const LIMITS: Record<Kind, number> = { function: 60, event: 40 }

function hashes(kind: Kind, text: string | undefined): string[] {
	const list = (text ?? '').split(',').filter((s) => s.trim())
	if (list.length > LIMITS[kind]) throw new UpstreamError(`At most ${LIMITS[kind]} ${kind}s at once.`, 400)
	const out = new Set<string>()
	for (const item of list) {
		const hash = parseHash(kind, item)
		if (!hash) throw new UpstreamError(`Not a ${kind === 'function' ? '4-byte selector' : '32-byte topic'}: ${item.slice(0, 80)}`, 400)
		out.add(hash)
	}
	return [...out]
}

router.get('/signatures', async (c) => {
	const functions = hashes('function', c.req.query('functions'))
	const events = hashes('event', c.req.query('events'))
	if (!functions.length && !events.length) return c.json({ functions: {}, events: {} })
	return c.json(await namesOf(functions, events))
})
