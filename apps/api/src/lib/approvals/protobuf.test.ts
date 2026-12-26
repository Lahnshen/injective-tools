import { describe, expect, test } from 'bun:test'
import fixture from './fixtures/account-txs.json'
import { evmLogsOf } from './protobuf'

describe('evmLogsOf', () => {
	test('reads the hash and logs of an ERC-20 approve', () => {
		const [tx] = evmLogsOf(fixture.txs[0].data)
		expect(tx.hash).toBe('0xb7f531b4ccd33f18992be9086c14213a2bde499d76c4f2d6c02bd8ab9e3295f3')
		expect(tx.logs).toHaveLength(1)
		const [log] = tx.logs
		expect(log.address.toLowerCase()).toBe('0xa00c59ff5a080d2b954d0c75e46e22a0c371235a')
		expect(log.topics).toEqual([
			'0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925',
			'0x000000000000000000000000ff867e1f46c023dfc10267af765744ef7999f8f2',
			'0x000000000000000000000000f327cf32cd32647bfa09d092aee5f392464f9888',
		])
		expect(BigInt(log.data)).toBe(30_000n)
	})

	test('reads a Permit2 approval with four topics', () => {
		const [tx] = evmLogsOf(fixture.txs[1].data)
		const log = tx.logs.find((l) => l.address.toLowerCase() === '0x000000000022d473030f116ddee9f6b43ac78ba3')
		expect(log?.topics).toHaveLength(4)
	})

	test('skips other message responses and refuses bytes that are not protobuf', () => {
		// TxMsgData with one Any whose type is a bank MsgSendResponse.
		const type = new TextEncoder().encode('/cosmos.bank.v1beta1.MsgSendResponse')
		const any = Uint8Array.from([0x0a, type.length, ...type])
		const msg = Uint8Array.from([0x12, any.length, ...any])
		expect(evmLogsOf(Buffer.from(msg).toString('base64'))).toEqual([])
		expect(() => evmLogsOf(Buffer.from([0x12, 0x50, 0x01]).toString('base64'))).toThrow()
	})
})
