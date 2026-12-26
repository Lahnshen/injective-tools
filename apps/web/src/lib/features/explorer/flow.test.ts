// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { BURN, MINT, accountView, fitsFlow, flowGraph, netChanges, turnover } from './flow'
import { TRANSFER_TOPIC, logMoves, mergeMoves } from './flow-evm'

const plain = (nets) => nets.map((n) => [n.address, n.coins.map((c) => `${c.amount}${c.denom}`)])

describe('net changes', () => {
	test('a send: the signer loses what the recipient gains', () => {
		const moves = [{ from: 'alice', to: 'bob', denom: 'inj', amount: 2n }]
		expect(plain(netChanges(moves, { signers: ['alice'] }))).toEqual([
			['alice', ['-2inj']],
			['bob', ['2inj']],
		])
	})

	test('several transfers net out per token, and a pass-through contract is left out', () => {
		const moves = [
			{ from: 'alice', to: 'router', denom: 'usdt', amount: 10n },
			{ from: 'router', to: 'pool', denom: 'usdt', amount: 10n },
			{ from: 'pool', to: 'router', denom: 'inj', amount: 3n },
			{ from: 'router', to: 'alice', denom: 'inj', amount: 3n },
		]
		expect(plain(netChanges(moves, { signers: ['alice'] }))).toEqual([
			['alice', ['-10usdt', '3inj']],
			['pool', ['10usdt', '-3inj']],
		])
	})

	test('several signers come first, in their order; the rest by worth, then by moves', () => {
		const moves = [
			{ from: 'x', to: 'small', denom: 'inj', amount: 1n },
			{ from: 'x', to: 'big', denom: 'inj', amount: 100n },
			{ from: 'y', to: 'big', denom: 'inj', amount: 1n },
		]
		const worth = (_d, a) => Number(a)
		expect(netChanges(moves, { signers: ['y', 'x'], worth }).map((n) => n.address)).toEqual(['y', 'x', 'big', 'small'])
	})

	test('a multi-send to many recipients', () => {
		const moves = Array.from({ length: 120 }, (_, i) => ({ from: 'sender', to: `r${i}`, denom: 'inj', amount: 5n }))
		const nets = netChanges(moves, { signers: ['sender'] })
		expect(nets.length).toBe(121)
		expect(plain(nets)[0]).toEqual(['sender', ['-600inj']])
	})

	test('the two forms of an address are one, and a move to itself changes nothing', () => {
		const key = (a) => a.toLowerCase()
		const moves = [
			{ from: 'ALICE', to: 'bob', denom: 'inj', amount: 2n },
			{ from: 'alice', to: 'Alice', denom: 'inj', amount: 9n },
		]
		expect(plain(netChanges(moves, { key }))).toEqual([
			['alice', ['-2inj']],
			['bob', ['2inj']],
		])
	})

	test('mints add and burns take away, with no address on the other side', () => {
		const moves = [
			{ to: 'alice', denom: 'winj', amount: 5n },
			{ from: 'alice', denom: 'winj', amount: 2n },
		]
		expect(plain(netChanges(moves))).toEqual([['alice', ['3winj']]])
	})

	test('turnover: what changed hands of one token, a pass-through counted once', () => {
		const move = (from, to, amount) => ({ from, to, denom: 'usdc', amount })
		expect(turnover([move('alice', 'router', 10n), move('router', 'pool', 10n)])).toBe(10n)
		expect(turnover([move('alice', 'bob', 10n), move('alice', 'carol', 5n)])).toBe(15n)
		expect(turnover([move(undefined, 'bob', 7n)])).toBe(7n) // minted
		expect(turnover([move('bob', undefined, 7n), move('bob', 'carol', 1n)])).toBe(8n) // burned
		expect(turnover([move('alice', 'pool', 4n), move('pool', 'alice', 4n)])).toBe(0n) // a flash loan
		expect(turnover([])).toBe(0n)
	})
})

describe('an EVM swap with wINJ', () => {
	// Sell a token for INJ through an aggregator: wINJ is minted to the router and burned to release INJ.
	const bank = [
		{ from: 'user', to: 'agg', denom: 'meme', amount: 900n },
		{ from: 'agg', to: 'pool', denom: 'meme', amount: 900n },
		{ from: 'pool', to: 'agg', denom: 'winj', amount: 51n },
		{ from: 'agg', to: 'winj', denom: 'winj', amount: 51n },
		{ from: 'winj', denom: 'winj', amount: 51n },
		{ from: 'winj', to: 'agg', denom: 'inj', amount: 51n },
		{ from: 'agg', to: 'user', denom: 'inj', amount: 51n },
	]
	test('the user pays the token and gets INJ; the pool takes the token', () => {
		expect(plain(netChanges(bank, { signers: ['user'] }))).toEqual([
			['user', ['-900meme', '51inj']],
			// Without prices, by how often each moved something.
			['winj', ['-51inj']],
			['pool', ['900meme', '-51winj']],
		])
	})

	test('logs that repeat bank moves are not counted twice; a plain ERC-20 is added', () => {
		const pad = (a) => `0x${a.slice(2).padStart(64, '0')}`
		const amount = (n) => `0x${n.toString(16).padStart(64, '0')}`
		const U = '0x00000000000000000000000000000000000000aa'
		const A = '0x00000000000000000000000000000000000000bb'
		// The bank writes an ERC-20's denom with its checksummed address: so do the logs' moves, whatever their case.
		const [MEME, PURE] = ['0xa00C59fF5a080D2b954d0c75e46E22a0c371235a', '0x56457ed519D41f0eeEFA226AB4b29f40179Ec188']
		const logs = logMoves([
			{ address: MEME.toLowerCase(), topics: [TRANSFER_TOPIC, pad(U), pad(A)], data: amount(900n) },
			{ address: PURE.toLowerCase(), topics: [TRANSFER_TOPIC, pad(A), pad(U)], data: amount(7n) },
			// An NFT: a fourth topic. Left out.
			{ address: '0xNFT', topics: [TRANSFER_TOPIC, pad(A), pad(U), amount(1n)], data: '0x' },
		])
		expect(logs.map((m) => m.denom)).toEqual([`erc20:${MEME}`, `erc20:${PURE}`])
		const key = (a) => ({ user: U, agg: A })[a] ?? a.toLowerCase()
		const merged = mergeMoves([{ from: 'user', to: 'agg', denom: 'meme', amount: 900n }], logs, key)
		expect(merged.map((m) => m.denom)).toEqual(['meme', `erc20:${PURE}`])
		// A bank-backed token's logs are left out even when they don't mirror a bank move (wINJ burns from the router).
		const burn = logMoves([{ address: MEME, topics: [TRANSFER_TOPIC, pad(A), `0x${'0'.repeat(64)}`], data: amount(51n) }])
		expect(mergeMoves([], burn, key, (c) => c === MEME.toLowerCase())).toEqual([])
	})

	test('a Transfer from the zero address is a mint', () => {
		const [m] = logMoves([{ address: '0x56457ed519D41f0eeEFA226AB4b29f40179Ec188', topics: [TRANSFER_TOPIC, `0x${'0'.repeat(64)}`, `0x${'0'.repeat(62)}aa`], data: `0x${'0'.repeat(63)}5` }])
		expect(m.from).toBeUndefined()
		expect(m.to).toBe('0x00000000000000000000000000000000000000aa')
	})
})

describe('account view', () => {
	test('what one account gained or lost, and who it dealt with most', () => {
		const moves = [
			{ from: 'me', to: 'pool', denom: 'usdt', amount: 10n },
			{ from: 'pool', to: 'me', denom: 'inj', amount: 3n },
			{ from: 'other', to: 'pool', denom: 'inj', amount: 1n },
			{ from: 'me', to: 'fees', denom: 'inj', amount: 1n },
		]
		const view = accountView(moves, 'me')
		expect(view.coins.map((c) => `${c.amount}${c.denom}`)).toEqual(['-10usdt', '2inj'])
		expect(view.counterparty).toBe('pool')
	})

	test('nothing moved for it', () => {
		expect(accountView([{ from: 'a', to: 'b', denom: 'inj', amount: 1n }], 'me')).toEqual({ coins: [], counterparty: undefined })
	})
})

describe('flow graph', () => {
	const byId = (g) => Object.fromEntries(g.nodes.map((n) => [n.id, [n.layer, n.row]]))

	test('layers by the longest path from the signer', () => {
		const g = flowGraph(
			[
				{ from: 'me', to: 'router', denom: 'usdt', amount: 10n },
				{ from: 'router', to: 'pool', denom: 'usdt', amount: 10n },
				{ from: 'me', to: 'pool', denom: 'inj', amount: 1n },
			],
			{ root: 'me' },
		)
		expect(byId(g)).toEqual({ me: [0, 0], router: [1, 0], pool: [2, 0] })
		expect(g.layers).toBe(3)
		expect(g.edges.every((e) => !e.back)).toBe(true)
		// What goes straight to the pool passes beside the router, in a place of its own.
		expect(g.edges.map((e) => e.via)).toEqual([[], [], [{ layer: 1, row: 1 }]])
		expect(g.sizes).toEqual([1, 2, 1])
		expect(g.rows).toBe(2)
	})

	test('a signer that only receives stands at the end, not under a line that goes back', () => {
		const g = flowGraph(
			[
				{ from: 'module', to: 'me', denom: 'inj', amount: 3n },
				{ from: 'module', to: 'fees', denom: 'inj', amount: 1n },
			],
			{ root: 'me' },
		)
		expect(byId(g)).toEqual({ module: [0, 0], me: [1, 0], fees: [1, 1] })
		expect(g.edges.some((e) => e.back)).toBe(false)
	})

	test('what pays the signer before it spends stands before it', () => {
		const g = flowGraph(
			[
				{ from: 'rewards', to: 'me', denom: 'inj', amount: 3n },
				{ from: 'me', to: 'pool', denom: 'inj', amount: 3n },
			],
			{ root: 'me' },
		)
		expect(byId(g)).toEqual({ rewards: [0, 0], me: [1, 0], pool: [2, 0] })
		expect(g.edges.some((e) => e.back)).toBe(false)
	})

	test('what nobody paid stands right before what it pays', () => {
		const g = flowGraph(
			[
				{ from: 'me', to: 'router', denom: 'usdt', amount: 1n },
				{ from: 'router', to: 'pool', denom: 'usdt', amount: 1n },
				{ from: 'vault', to: 'pool', denom: 'inj', amount: 1n },
			],
			{ root: 'me' },
		)
		expect(byId(g)).toEqual({ me: [0, 0], router: [1, 0], vault: [1, 1], pool: [2, 0] })
		expect(g.edges.every((e) => !e.via.length)).toBe(true)
	})

	test('several transfers between two addresses merge into one edge, three amounts and a count', () => {
		const tokens = ['a', 'b', 'c', 'd', 'e']
		const g = flowGraph([...tokens.map((denom) => ({ from: 'me', to: 'you', denom, amount: 1n })), { from: 'me', to: 'you', denom: 'a', amount: 4n }], { root: 'me' })
		expect(g.edges.length).toBe(1)
		expect(g.edges[0].amounts).toEqual([
			{ denom: 'a', amount: 5n },
			{ denom: 'b', amount: 1n },
			{ denom: 'c', amount: 1n },
		])
		expect(g.edges[0].more).toBe(2)
	})

	test('a round trip is sent back below: the signer stays first', () => {
		const g = flowGraph(
			[
				{ from: 'me', to: 'pool', denom: 'usdt', amount: 10n },
				{ from: 'pool', to: 'me', denom: 'inj', amount: 3n },
			],
			{ root: 'me' },
		)
		expect(byId(g)).toEqual({ me: [0, 0], pool: [1, 0] })
		expect(g.edges.map((e) => [e.from, e.to, e.back])).toEqual([
			['me', 'pool', false],
			['pool', 'me', true],
		])
	})

	test('a cycle among others is broken by one back edge', () => {
		const g = flowGraph(
			[
				{ from: 'me', to: 'a', denom: 'x', amount: 1n },
				{ from: 'a', to: 'b', denom: 'x', amount: 1n },
				{ from: 'b', to: 'a', denom: 'y', amount: 1n },
			],
			{ root: 'me' },
		)
		expect(g.edges.filter((e) => e.back).map((e) => `${e.from}>${e.to}`)).toEqual(['b>a'])
		expect(byId(g)).toEqual({ me: [0, 0], a: [1, 0], b: [2, 0] })
	})

	test('mints and burns are nodes of their own', () => {
		const g = flowGraph(
			[
				{ to: 'me', denom: 'x', amount: 1n },
				{ from: 'me', denom: 'x', amount: 1n },
			],
			{ root: 'me' },
		)
		expect(g.nodes.map((n) => n.id).sort()).toEqual([BURN, MINT, 'me'].sort())
	})

	test('barycentre ordering uncrosses edges', () => {
		// me pays b then a; a pays y, b pays x. Columns: [me] [b a] [y x] would cross; ordered they don't.
		const g = flowGraph(
			[
				{ from: 'me', to: 'b', denom: 'x', amount: 1n },
				{ from: 'me', to: 'a', denom: 'x', amount: 1n },
				{ from: 'a', to: 'y', denom: 'x', amount: 1n },
				{ from: 'b', to: 'x', denom: 'x', amount: 1n },
			],
			{ root: 'me' },
		)
		const at = byId(g)
		// Whatever the order, each node sits in the row of what feeds it.
		expect(at.x[1]).toBe(at.b[1])
		expect(at.y[1]).toBe(at.a[1])
		expect(g.rows).toBe(2)
	})

	test('what fits a drawing', () => {
		const few = flowGraph([{ from: 'a', to: 'b', denom: 'x', amount: 1n }])
		const many = flowGraph(Array.from({ length: 12 }, (_, i) => ({ from: 'a', to: `r${i}`, denom: 'x', amount: 1n })))
		expect(fitsFlow(few)).toBe(true)
		expect(fitsFlow(many)).toBe(false)
	})
})
