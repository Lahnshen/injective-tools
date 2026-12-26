// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { expect, test } from 'bun:test'
import { erc20Abi, toFunctionSelector } from 'viem'
import { bytecodeSelectors, cloneTarget, standardAbi, wordAddress } from './selectors'

test('a dispatcher: PUSH4 then EQ, DUP2 EQ, SUB, XOR; PUSH3 has a leading zero', () => {
	const code =
		'0x' +
		'80' + '63a9059cbb' + '14' + '61' + '0042' + '57' + // DUP1 PUSH4 transfer EQ PUSH2 JUMPI
		'63095ea7b3' + '81' + '14' + // PUSH4 approve DUP2 EQ
		'6318160ddd' + '03' + // PUSH4 totalSupply SUB
		'6370a08231' + '18' + // PUSH4 balanceOf XOR
		'62' + '123456' + '14' + // PUSH3 → 0x00123456
		'63ffffffff' + '16' + // a mask: PUSH4 0xffffffff AND
		'63deadbeef' + '80' + '80' + '14' + // compared three opcodes later: not a selector
		'7f' + '63cafebabe14'.padEnd(64, '0') + // the same bytes inside PUSH32 data: skipped
		'63a9059cbb14' // twice: once
	expect(bytecodeSelectors(code)).toEqual(['0xa9059cbb', '0x095ea7b3', '0x18160ddd', '0x70a08231', '0x00123456'])
	expect(bytecodeSelectors('0x')).toEqual([])
	// A PUSH4 cut off at the end.
	expect(bytecodeSelectors('0x63a905')).toEqual([])
})

test('an EIP-1167 clone and an address in a slot', () => {
	const target = '0x60527d7a8f8fbc447aaec48c02c989d18fe49da1'
	expect(cloneTarget(`0x363d3d373d3d3d363d73${target.slice(2)}5af43d82803e903d91602b57fd5bf3`)?.toLowerCase()).toBe(target)
	expect(cloneTarget(`0x363d3d373d3d3d363d73${target.slice(2)}5af43d82803e903d91602b57fd5bf300`)).toBeUndefined()
	expect(wordAddress(`0x000000000000000000000000${target.slice(2)}`)?.toLowerCase()).toBe(target)
	expect(wordAddress(`0x${'0'.repeat(64)}`)).toBeUndefined()
	expect(wordAddress(`0x${'1'.repeat(24)}${target.slice(2)}`)).toBeUndefined()
	expect(wordAddress('0x')).toBeUndefined()
})

test("a contract with all of ERC-20's functions reads as ERC-20; with some, not", () => {
	const all = erc20Abi.filter((i) => i.type === 'function').map((f) => toFunctionSelector(f))
	const got = standardAbi([...all, '0x12345678'])
	expect(got.standard).toBe('ERC-20')
	expect(got.abi.length).toBe(all.length)
	expect(standardAbi(all.filter((s) => s !== toFunctionSelector('decimals()')))).toBeUndefined()
	const nft = ['balanceOf(address)', 'ownerOf(uint256)', 'approve(address,uint256)', 'setApprovalForAll(address,bool)', 'transferFrom(address,address,uint256)'].map((s) => toFunctionSelector(s))
	const n = standardAbi(nft)
	expect(n.standard).toBe('ERC-721')
	expect(n.abi.map((f) => f.name).sort()).toEqual(['approve', 'balanceOf', 'ownerOf', 'setApprovalForAll', 'transferFrom'])
})
