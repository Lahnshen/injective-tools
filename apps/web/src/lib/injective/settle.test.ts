// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { beforeEach, describe, expect, mock, test } from 'bun:test'

/** The pretend node: its height at each question, and what it answers about the transaction then. */
let node
mock.module('$lib/injective/rpc', () => ({
	lcd: async (path) => {
		if (path.endsWith('/blocks/latest')) {
			node.height += node.step
			if (node.offline-- > 0) throw new TypeError('Failed to fetch')
			return { block: { header: { height: String(node.height) } } }
		}
		const known = node.known(node.asked++)
		if (!known) throw new Error('rpc error: code = NotFound desc = tx not found: HASH')
		return { tx_response: { code: known.code, raw_log: known.raw ?? '', height: '990' } }
	},
}))
const { fateOf } = await import('./settle')

// The waits between questions pass at once.
const { setTimeout: later } = globalThis
globalThis.setTimeout = (fn, _ms, ...rest) => later(fn, 0, ...rest)

const TX = { txHash: 'HASH', timeoutHeight: 1_000 }
beforeEach(() => (node = { height: 900, step: 50, offline: 0, asked: 0, known: () => undefined }))

describe('fateOf', () => {
	test('in a block, or failed in one', async () => {
		node.known = () => ({ code: 0 })
		expect(await fateOf(TX, 'node')).toEqual({ code: 0, raw: '', height: 990 })
		node.known = () => ({ code: 5, raw: 'insufficient funds' })
		expect(await fateOf(TX, 'node')).toEqual({ code: 5, raw: 'insufficient funds', height: 990 })
	})

	test('never in one: well past its timeout, three nodes in a row don\'t know it', async () => {
		expect(await fateOf(TX, 'node')).toBe('never')
		// 950, 1000, then 1050, 1100 and 1150, each past 1020.
		expect(node.asked).toBe(5)
	})

	test('one node behind the others is not enough', async () => {
		node.known = (n) => (n < 4 ? undefined : { code: 0 })
		expect(await fateOf(TX, 'node')).toMatchObject({ code: 0 })
	})

	test('asks through a lost connection, and gives up when told to', async () => {
		node.offline = 3
		node.known = () => ({ code: 0 })
		expect(await fateOf(TX, 'node')).toMatchObject({ code: 0 })
		node.offline = Infinity
		expect(await fateOf(TX, 'node', 30)).toBeUndefined()
	})
})
