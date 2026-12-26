import { expect, test } from 'bun:test'
import { applyTransfers, tokenIdAt, type Owners, type Transfer } from './owners'

const MASK = '0x0f7be0e435c9286540b14e97e5322b56d824c487'
const ZERO = '0x0000000000000000000000000000000000000000'
const A = '0x000000000000000000000000000000000000000a'
const B = '0x000000000000000000000000000000000000000b'
const C = '0x000000000000000000000000000000000000000c'

const index = (owners: Record<string, string>): Owners => new Map([[MASK, new Map(Object.entries(owners))]])
const move = (tokenId: string, from: string, to: string, collection = MASK): Transfer => ({ collection, from, to, tokenId })

test('tokenIdAt shifts the index into the high bits', () => {
	expect(tokenIdAt(0)).toBe('0')
	expect(tokenIdAt(1)).toBe('4294967296')
	// "Mask #3987" is index 47.
	expect(tokenIdAt(47)).toBe('201863462912')
	expect(tokenIdAt(4_778)).toBe((4_778n << 32n).toString())
})

test('the last transfer wins', () => {
	const owners = index({ '1': A })
	expect(applyTransfers(owners, [move('1', A, B), move('1', B, C)])).toBe(1)
	expect(owners.get(MASK)!.get('1')).toBe(C)
})

test('a mint adds the token, a burn removes it', () => {
	const owners = index({ '1': A })
	expect(applyTransfers(owners, [move('2', ZERO, B), move('1', A, ZERO)])).toBe(2)
	expect([...owners.get(MASK)!]).toEqual([['2', B]])
})

test('a transfer and its way back change nothing', () => {
	const owners = index({ '1': A })
	expect(applyTransfers(owners, [move('1', A, B), move('1', B, A)])).toBe(0)
	expect(owners.get(MASK)!.get('1')).toBe(A)
})

test('collections that are not indexed are left alone', () => {
	const owners = index({ '1': A })
	expect(applyTransfers(owners, [move('1', A, B, '0x3afdcf99fff66d3030a3d89a5ebc43de9946d9bf')])).toBe(0)
	expect(owners.size).toBe(1)
	expect(owners.get(MASK)!.get('1')).toBe(A)
})

test('the same transfers applied twice give the same owners', () => {
	const transfers = [move('1', A, B), move('2', ZERO, C), move('1', B, C), move('3', A, ZERO)]
	const owners = index({ '1': A, '3': A })
	expect(applyTransfers(owners, transfers)).toBe(3)
	const once = [...owners.get(MASK)!]
	expect(applyTransfers(owners, transfers)).toBe(0)
	expect([...owners.get(MASK)!]).toEqual(once)
	expect(Object.fromEntries(owners.get(MASK)!)).toEqual({ '1': C, '2': C })
})
