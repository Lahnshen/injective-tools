// What moved in a transaction, three ways: each address's net change per token (Changes), the moves drawn as a graph
// from the signer outwards (Flow), and what one account gained or lost with whom (a row of its list). Pure, amounts are
// integers in base units, signed where they are a change.

/** One token movement. A mint has no `from`, a burn no `to`. */
export type Move = { from?: string; to?: string; denom: string; amount: bigint }

export type Coin = { denom: string; amount: bigint }

/** An address's net change: a coin per token, + received, − sent; none of them zero. */
export type Net = { address: string; coins: Coin[] }

/** The graph's nodes for where minted tokens come from and burned ones go. */
export const MINT = '#mint'
export const BURN = '#burn'

type Key = (address: string) => string
const same: Key = (a) => a

/** Adds `amount` of `denom` to a list of coins, keeping the order tokens first came in. */
function add(coins: Coin[], denom: string, amount: bigint) {
	const found = coins.find((c) => c.denom === denom)
	if (found) found.amount += amount
	else coins.push({ denom, amount })
}

/**
 * Every address's net change. `key` makes the two forms of an address one (inj1… and 0x…), `signers` come first (in their
 * order), then the rest by what their change is worth (`worth`: USD of an amount, undefined when unknown), then by how
 * often they moved something. Addresses whose moves cancel out (a contract that passes tokens on) are left out.
 */
export function netChanges(moves: Move[], opts: { signers?: string[]; key?: Key; worth?: (denom: string, amount: bigint) => number | undefined } = {}): Net[] {
	const key = opts.key ?? same
	const byAddress = new Map<string, { coins: Coin[]; moves: number; first: number }>()
	const entry = (address: string, i: number) => {
		let e = byAddress.get(address)
		if (!e) byAddress.set(address, (e = { coins: [], moves: 0, first: i }))
		e.moves++
		return e
	}
	moves.forEach((m, i) => {
		if (m.amount === 0n) return
		const from = m.from === undefined ? undefined : key(m.from)
		const to = m.to === undefined ? undefined : key(m.to)
		if (from !== undefined && from === to) return // to itself: nothing changes
		if (from !== undefined) add(entry(from, i).coins, m.denom, -m.amount)
		if (to !== undefined) add(entry(to, i).coins, m.denom, m.amount)
	})
	const signers = (opts.signers ?? []).map(key)
	const size = (coins: Coin[]) => coins.reduce((sum, c) => sum + Math.abs(opts.worth?.(c.denom, c.amount < 0n ? -c.amount : c.amount) ?? 0), 0)
	return [...byAddress]
		.map(([address, e]) => ({ address, coins: e.coins.filter((c) => c.amount !== 0n), moves: e.moves, first: e.first }))
		.filter((e) => e.coins.length > 0)
		.map((e) => ({ ...e, size: size(e.coins), signer: signers.indexOf(e.address) }))
		.sort((a, b) => {
			if (a.signer !== b.signer) return a.signer === -1 ? 1 : b.signer === -1 ? -1 : a.signer - b.signer
			return b.size - a.size || b.moves - a.moves || a.first - b.first
		})
		.map(({ address, coins }) => ({ address, coins }))
}

/**
 * How much of one token changed hands: what those who ended up with more of it got (or what was given, when it was
 * burned). A router that takes it and passes it on doesn't count it twice. `moves`: that token's.
 */
export function turnover(moves: Move[], key: Key = same): bigint {
	let [got, given] = [0n, 0n]
	for (const { coins } of netChanges(moves, { key })) for (const { amount } of coins) amount > 0n ? (got += amount) : (given -= amount)
	return got > given ? got : given
}

/**
 * What a transaction did for one account: its net change per token, and who it dealt with most (the other side of most
 * of its moves; undefined when it moved nothing). Mints and burns have no other side.
 */
export function accountView(moves: Move[], account: string, key: Key = same): { coins: Coin[]; counterparty?: string } {
	const self = key(account)
	const coins: Coin[] = []
	const others = new Map<string, number>()
	for (const m of moves) {
		const from = m.from === undefined ? undefined : key(m.from)
		const to = m.to === undefined ? undefined : key(m.to)
		if (from === to || m.amount === 0n) continue
		if (from === self) add(coins, m.denom, -m.amount)
		else if (to === self) add(coins, m.denom, m.amount)
		else continue
		const other = from === self ? to : from
		if (other !== undefined) others.set(other, (others.get(other) ?? 0) + 1)
	}
	let counterparty: string | undefined
	let most = 0
	for (const [address, n] of others) if (n > most) [counterparty, most] = [address, n]
	return { coins: coins.filter((c) => c.amount !== 0n), counterparty }
}

/**
 * Several moves between the same two addresses, as one edge: up to three amounts, and how many more there are. `via`: the
 * places it passes in the columns it skips, kept free for it (where its line runs, and its label stands).
 */
export type FlowEdge = { from: string; to: string; amounts: Coin[]; more: number; order: number; back: boolean; via: Place[] }
type Place = { layer: number; row: number }
/** A node's column (its longest path from where the money starts) and its place in that column. */
export type FlowNode = { id: string } & Place
/** `sizes`: how many places each column has (nodes, and lines passing through); `rows`: the most of them. */
export type FlowGraph = { nodes: FlowNode[]; edges: FlowEdge[]; layers: number; rows: number; sizes: number[] }

const SHOWN_AMOUNTS = 3

/** Whether a graph is small enough to draw: more is clearer as a list of changes. */
export const fitsFlow = (g: FlowGraph) => g.nodes.length > 1 && g.nodes.length <= 8 && g.edges.length <= 14

/**
 * The moves as a graph, left to right. Moves between the same two nodes merge into one edge (amounts added up per token, in
 * the order the money moved: `order`). It starts from `root` (the signer), or from what paid the signer first (rewards
 * claimed and staked again: the module, the signer, the pool). Columns by the longest path; money that comes back (a cycle)
 * is marked `back`, drawn below. An edge that skips columns gets a place of its own in each, so that it doesn't run behind
 * a node. Within a column places are ordered by the average place of their neighbours (barycentre: one pass down, one up),
 * so fewer edges cross.
 */
export function flowGraph(moves: Move[], opts: { root?: string; key?: Key } = {}): FlowGraph {
	const key = opts.key ?? same
	const ids: string[] = []
	const seen = (id: string) => {
		if (!ids.includes(id)) ids.push(id)
		return id
	}
	const merged = new Map<string, { from: string; to: string; coins: Coin[]; order: number }>()
	moves.forEach((m, i) => {
		if (m.amount === 0n) return
		const from = m.from === undefined ? MINT : key(m.from)
		const to = m.to === undefined ? BURN : key(m.to)
		if (from === to) return
		seen(from)
		seen(to)
		const k = `${from}\n${to}`
		let e = merged.get(k)
		if (!e) merged.set(k, (e = { from, to, coins: [], order: i }))
		add(e.coins, m.denom, m.amount)
	})
	const root = opts.root === undefined ? undefined : key(opts.root)
	// The root first, so it is where the search for cycles starts: money that comes back to it goes back.
	if (root !== undefined && ids.includes(root)) ids.splice(0, ids.length, root, ...ids.filter((id) => id !== root))

	const list = [...merged.values()].sort((a, b) => a.order - b.order)
	const out = new Map<string, typeof list>(ids.map((id) => [id, []]))
	for (const e of list) out.get(e.from)!.push(e)

	// Back edges: to a node still on the search's path (a cycle).
	const back = new Set<(typeof list)[number]>()
	const state = new Map<string, 'open' | 'done'>()
	const visit = (id: string) => {
		state.set(id, 'open')
		for (const e of out.get(id)!) {
			if (state.get(e.to) === 'open') back.add(e)
			else if (!state.has(e.to)) visit(e.to)
		}
		state.set(id, 'done')
	}
	const hasIn = new Set(list.map((e) => e.to))
	for (const id of ids) if (!state.has(id) && (id === root || !hasIn.has(id))) visit(id)
	for (const id of ids) if (!state.has(id)) visit(id) // what only a cycle reaches

	// Longest path: relax forward edges in topological order (forward edges form no cycle).
	const forward = list.filter((e) => !back.has(e))
	const layer = new Map(ids.map((id) => [id, 0]))
	const indegree = new Map(ids.map((id) => [id, 0]))
	for (const e of forward) indegree.set(e.to, indegree.get(e.to)! + 1)
	const sources = ids.filter((id) => indegree.get(id) === 0)
	const queue = [...sources]
	while (queue.length) {
		const id = queue.shift()!
		for (const e of forward) {
			if (e.from !== id) continue
			layer.set(e.to, Math.max(layer.get(e.to)!, layer.get(id)! + 1))
			indegree.set(e.to, indegree.get(e.to)! - 1)
			if (indegree.get(e.to) === 0) queue.push(e.to)
		}
	}
	// What nobody paid stands right before the first it pays, not at the far left (the signer apart: it starts there).
	for (const id of sources) {
		const pays = forward.filter((e) => e.from === id).map((e) => layer.get(e.to)!)
		if (id !== root && pays.length) layer.set(id, Math.min(...pays) - 1)
	}

	const layers = Math.max(0, ...layer.values()) + 1
	const columns: string[][] = Array.from({ length: layers }, () => [])
	for (const id of ids) columns[layer.get(id)!].push(id)
	// Edges as steps from one column to the next: one that skips columns passes a place of its own in each.
	const steps: { from: string; to: string }[] = []
	const passes = new Map<(typeof list)[number], string[]>()
	for (const e of forward) {
		const through: string[] = []
		for (let l = layer.get(e.from)! + 1; l < layer.get(e.to)!; l++) {
			const place = `${e.from}\n${e.to}\n${l}`
			columns[l].push(place)
			through.push(place)
		}
		passes.set(e, through)
		const stops = [e.from, ...through, e.to]
		for (let i = 1; i < stops.length; i++) steps.push({ from: stops[i - 1], to: stops[i] })
	}

	const row = new Map<string, number>()
	columns.forEach((col) => col.forEach((id, i) => row.set(id, i)))
	/** Reorders a column by its places' neighbours' rows; one without neighbours keeps its place. */
	const reorder = (col: string[], neighbours: (id: string) => string[]) => {
		const centre = new Map(
			col.map((id, i) => {
				const ns = neighbours(id)
				return [id, ns.length ? ns.reduce((sum, n) => sum + row.get(n)!, 0) / ns.length : i]
			}),
		)
		col.sort((a, b) => centre.get(a)! - centre.get(b)! || row.get(a)! - row.get(b)!)
		col.forEach((id, i) => row.set(id, i))
	}
	const before = (id: string) => steps.filter((e) => e.to === id).map((e) => e.from)
	const after = (id: string) => steps.filter((e) => e.from === id).map((e) => e.to)
	for (let l = 1; l < layers; l++) reorder(columns[l], before)
	for (let l = layers - 2; l >= 0; l--) reorder(columns[l], after)

	return {
		nodes: ids.map((id) => ({ id, layer: layer.get(id)!, row: row.get(id)! })),
		edges: list.map((e) => ({
			from: e.from,
			to: e.to,
			amounts: e.coins.slice(0, SHOWN_AMOUNTS),
			more: Math.max(0, e.coins.length - SHOWN_AMOUNTS),
			order: e.order,
			back: back.has(e),
			via: (passes.get(e) ?? []).map((place, i) => ({ layer: layer.get(e.from)! + 1 + i, row: row.get(place)! })),
		})),
		layers,
		rows: Math.max(0, ...columns.map((c) => c.length)),
		sizes: columns.map((c) => c.length),
	}
}
