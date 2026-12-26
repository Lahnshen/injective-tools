import { describe, expect, test } from 'bun:test'
import { candidateKey, candidateOf, isUnlimited, PERMIT2, TOPICS, transferredToken } from './events'
import { expiryMs } from './cw20'

const OWNER = '0xff867E1F46c023DFc10267Af765744eF7999F8F2'
const OTHER = '0xF327cF32cd32647bfA09d092Aee5f392464f9888'
const TOKEN = '0xa00C59fF5a080D2b954d0c75e46E22a0c371235a'
const topic = (address: string) => `0x${address.slice(2).toLowerCase().padStart(64, '0')}`
const log = (address: string, topics: string[], data = '0x') => ({ address, topics, data: data as `0x${string}` })

describe('candidateOf', () => {
	test('an ERC-20 approval from the owner', () => {
		expect(candidateOf(log(TOKEN, [TOPICS.approval, topic(OWNER), topic(OTHER)]), OWNER)).toEqual({ kind: 'erc20', token: TOKEN, spender: OTHER })
	})

	test('an approval by someone else does not count', () => {
		expect(candidateOf(log(TOKEN, [TOPICS.approval, topic(OTHER), topic(OWNER)]), OWNER)).toBeUndefined()
	})

	test('an ERC-721 approval names its item; one to the zero address clears and is skipped', () => {
		const id = `0x${(42n).toString(16).padStart(64, '0')}`
		expect(candidateOf(log(TOKEN, [TOPICS.approval, topic(OWNER), topic(OTHER), id]), OWNER)).toEqual({ kind: 'operator', token: TOKEN, spender: OTHER, tokenId: '42' })
		expect(candidateOf(log(TOKEN, [TOPICS.approval, topic(OWNER), topic('0x' + '0'.repeat(40)), id]), OWNER)).toBeUndefined()
	})

	test('ApprovalForAll, either way: what it allows now is read later', () => {
		expect(candidateOf(log(TOKEN, [TOPICS.approvalForAll, topic(OWNER), topic(OTHER)], `0x${'0'.repeat(64)}`), OWNER)).toEqual({ kind: 'operator', token: TOKEN, spender: OTHER })
	})

	test('Permit2 approvals and permits, only from Permit2 itself', () => {
		const topics = [TOPICS.permit2Approval, topic(OWNER), topic(TOKEN), topic(OTHER)]
		expect(candidateOf(log(PERMIT2, topics), OWNER)).toEqual({ kind: 'permit2', token: TOKEN, spender: OTHER })
		expect(candidateOf(log(PERMIT2, [TOPICS.permit2Permit, ...topics.slice(1)]), OWNER)).toEqual({ kind: 'permit2', token: TOKEN, spender: OTHER })
		expect(candidateOf(log(TOKEN, topics), OWNER)).toBeUndefined()
	})

	test('a Transfer is no approval, but names a token the owner holds or held', () => {
		const transfer = log(TOKEN, [TOPICS.transfer, topic(OTHER), topic(OWNER)])
		expect(candidateOf(transfer, OWNER)).toBeUndefined()
		expect(transferredToken(transfer, OWNER)).toBe(TOKEN)
		expect(transferredToken(log(TOKEN, [TOPICS.transfer, topic(OTHER), topic(OTHER)]), OWNER)).toBeUndefined()
	})

	test('one key per right, whatever the case of the addresses', () => {
		expect(candidateKey({ kind: 'erc20', token: TOKEN, spender: OTHER })).toBe(candidateKey({ kind: 'erc20', token: TOKEN.toLowerCase() as `0x${string}`, spender: OTHER.toLowerCase() as `0x${string}` }))
		expect(candidateKey({ kind: 'erc20', token: TOKEN, spender: OTHER })).not.toBe(candidateKey({ kind: 'permit2', token: TOKEN, spender: OTHER }))
	})
})

describe('isUnlimited', () => {
	test('max uint and Permit2 max uint160 are unlimited', () => {
		expect(isUnlimited(2n ** 256n - 1n)).toBe(true)
		expect(isUnlimited(2n ** 160n - 1n)).toBe(true)
	})
	test('at 2^96, or past 1,000 times the supply', () => {
		expect(isUnlimited(2n ** 96n)).toBe(true)
		expect(isUnlimited(2n ** 96n - 1n)).toBe(false)
		expect(isUnlimited(1_000_001n, 1_000n)).toBe(true)
		expect(isUnlimited(1_000_000n, 1_000n)).toBe(false)
		expect(isUnlimited(5n, 0n)).toBe(false)
	})
})

describe('expiryMs', () => {
	test('at_time is nanoseconds; never and heights have no time', () => {
		expect(expiryMs({ at_time: '1798200000000000000' })).toBe(1798200000000)
		expect(expiryMs({ never: {} })).toBeUndefined()
		expect(expiryMs({ at_height: 5 })).toBeUndefined()
		expect(expiryMs(undefined)).toBeUndefined()
	})
})
