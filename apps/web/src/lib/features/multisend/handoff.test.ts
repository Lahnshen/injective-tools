// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { beforeEach, describe, expect, test } from 'bun:test'
import { stash, takeHandOver } from './handoff'
import { MAX_ROWS, newRow } from './rows'

class MemoryStorage {
	items = new Map()
	getItem = (k) => this.items.get(k) ?? null
	setItem = (k, v) => void this.items.set(k, String(v))
	removeItem = (k) => void this.items.delete(k)
}

const A = 'inj1l7r8u86xcq3alsgzv7hhv46yaauen78j07qz66'
const B = 'inj1zdj9kqnknztl2xclm5ssv25yre09f8908d4923'
const draftOf = () => ({ rows: [newRow({ address: 'old', amount: '1' })], mode: 'list', denom: 'inj', sameAmount: '' })

beforeEach(() => {
	globalThis.sessionStorage = new MemoryStorage()
	takeHandOver(draftOf()) // nothing left over from the last test
})

describe('hand-over', () => {
	test('nothing waiting: the draft stays', () => {
		const draft = draftOf()
		expect(takeHandOver(draft)).toBeUndefined()
		expect(draft.rows[0].address).toBe('old')
	})

	test('a list with amounts fills the draft once, and Undo puts the old one back', () => {
		stash({ rows: [{ address: A, amount: '1.5' }, { address: B, amount: '2' }], denom: 'peggy0xabc', mode: 'list', from: 'Token holders' })
		const draft = draftOf()
		const old = draft.rows
		const taken = takeHandOver(draft)
		expect(taken).toMatchObject({ count: 2, from: 'Token holders', dropped: 0 })
		expect(draft.rows.map((r) => [r.address, r.amount])).toEqual([
			[A, '1.5'],
			[B, '2'],
		])
		expect(new Set(draft.rows.map((r) => r.id)).size).toBe(2)
		expect(draft.mode).toBe('list')
		expect(draft.denom).toBe('peggy0xabc')
		expect(takeHandOver(draftOf())).toBeUndefined() // taken once
		taken.undo()
		expect(draft.rows).toBe(old)
		expect(draft.denom).toBe('inj')
	})

	test('the same amount each goes to sameAmount', () => {
		stash({ rows: [{ address: A, amount: '3' }, { address: B, amount: '3' }], denom: 'inj', mode: 'same', from: 'Balance checker' })
		const draft = draftOf()
		takeHandOver(draft)
		expect(draft.mode).toBe('same')
		expect(draft.sameAmount).toBe('3')
		expect(draft.rows.every((r) => r.amount === '')).toBe(true)
	})

	test('a reload keeps it: it comes back from sessionStorage', () => {
		stash({ rows: [{ address: A }], denom: 'inj', mode: 'same', from: 'Balance checker' })
		const saved = globalThis.sessionStorage.getItem('multisend-handoff')
		takeHandOver(draftOf()) // what a reload loses from memory
		globalThis.sessionStorage.setItem('multisend-handoff', saved)
		const draft = draftOf()
		expect(takeHandOver(draft)?.count).toBe(1)
		expect(draft.sameAmount).toBe('')
		expect(globalThis.sessionStorage.getItem('multisend-handoff')).toBeNull()
	})

	test('at most MAX_ROWS rows', () => {
		stash({ rows: Array.from({ length: MAX_ROWS + 5 }, () => ({ address: A, amount: '1' })), denom: 'inj', mode: 'list', from: 'Token holders' })
		const draft = draftOf()
		expect(takeHandOver(draft)).toMatchObject({ count: MAX_ROWS, dropped: 5 })
		expect(draft.rows.length).toBe(MAX_ROWS)
	})

	test('without storage it still works in memory', () => {
		globalThis.sessionStorage = undefined
		stash({ rows: [{ address: A, amount: '1' }], denom: 'inj', mode: 'list', from: 'Token holders' })
		expect(takeHandOver(draftOf())?.count).toBe(1)
	})
})
