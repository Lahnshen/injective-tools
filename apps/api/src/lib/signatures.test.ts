import { expect, test } from 'bun:test'
import { hashOf, parseHash, pickName, validSignature } from './signatures'

test('a selector and a topic are checked and lower-cased', () => {
	expect(parseHash('function', ' 0xAC9650D8 ')).toBe('0xac9650d8')
	expect(parseHash('function', '0xac9650d')).toBeUndefined()
	expect(parseHash('event', '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef')).toBe('0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef')
	expect(parseHash('event', '0xac9650d8')).toBeUndefined()
})

test('only exact Solidity signatures count', () => {
	expect(validSignature('multicall(bytes[])')).toBe(true)
	expect(validSignature('transfer(address,uint256)')).toBe(true)
	expect(validSignature('deposit()')).toBe(true)
	expect(validSignature('f((uint128,uint32),(bytes32,address,bytes)[2],uint8[][])')).toBe(true)
	expect(validSignature('transfer(address to,uint256)')).toBe(false)
	expect(validSignature('transfer(address, uint256)')).toBe(false)
	expect(validSignature('transfer(address,uint257)')).toBe(false)
	expect(validSignature('f(bytes33)')).toBe(false)
	expect(validSignature('f((uint256)')).toBe(false)
	expect(validSignature('f(uint256))')).toBe(false)
	expect(validSignature('f(uint256,)')).toBe(false)
	expect(validSignature('f(uint256[01])')).toBe(false)
	expect(validSignature('<script>(uint256)')).toBe(false)
	expect(validSignature(`f(${'uint256,'.repeat(60)}uint256)`)).toBe(false)
})

test('the hashes are keccak of the signature', () => {
	expect(hashOf('function', 'multicall(bytes[])')).toBe('0xac9650d8')
	expect(hashOf('event', 'Transfer(address,address,uint256)')).toBe('0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef')
})

test('a name is picked: not filtered, valid, hashing right, verified first', () => {
	const sel = '0xa9059cbb'
	expect(pickName('function', sel, undefined)).toBeUndefined()
	expect(pickName('function', sel, [])).toBeUndefined()
	expect(pickName('function', sel, [{ name: 'transfer(address,uint256)', filtered: true }])).toBeUndefined()
	// A name filed under the wrong selector, or not a signature, doesn't count.
	expect(pickName('function', sel, [{ name: 'multicall(bytes[])' }])).toBeUndefined()
	expect(pickName('function', sel, [{ name: 'transfer(address to, uint256 amount)' }])).toBeUndefined()
	expect(pickName('function', sel, [{ name: 'transfer(address,uint256)', hasVerifiedContract: false }])).toBe('transfer(address,uint256)')
	// 0x00000000 has several real names: the verified one wins over the first.
	const zero = '0x00000000'
	const a = 'wfjizxua(uint256,uint256[])'
	expect(hashOf('function', a)).toBe(zero)
	const b = 'relay0JqUC4ht0CQz()'
	expect(hashOf('function', b)).toBe(zero)
	expect(pickName('function', zero, [{ name: a, hasVerifiedContract: false }, { name: b, hasVerifiedContract: true }])).toBe(b)
	expect(pickName('function', zero, [{ name: a }, { name: b }])).toBe(a)
})
