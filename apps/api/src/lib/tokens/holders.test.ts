import { describe, expect, test } from 'bun:test'
import { biggest, cw20Balances } from './holders'

const A = 'inj1l7r8u86xcq3alsgzv7hhv46yaauen78j07qz66'
const model = (key: string, value: string) => ({ key: `000762616C616E6365${Buffer.from(key).toString('hex').toUpperCase()}`, value: Buffer.from(value).toString('base64') })

describe('cw20Balances', () => {
	test('reads an address and its amount from a key and its value', () => {
		expect(cw20Balances([model(A, '"1234567890123456789012"')])).toEqual({ owners: [{ address: A, amount: 1234567890123456789012n }], past: false })
	})
	test('leaves out who has nothing left', () => {
		expect(cw20Balances([model(A, '"0"')]).owners).toEqual([])
	})
	test('stops at the first key after the balances', () => {
		const other = { key: Buffer.from('\x00\x0bmarketing_info').toString('hex'), value: 'e30=' }
		expect(cw20Balances([model(A, '"5"'), other, model(A, '"7"')])).toEqual({ owners: [{ address: A, amount: 5n }], past: true })
	})
	test('refuses a token that keeps something else there', () => {
		expect(() => cw20Balances([model('someone', '"5"')])).toThrow('can’t be read')
		expect(() => cw20Balances([model(A, '{"amount":"5"}')])).toThrow('can’t be read')
	})
})

test('biggest keeps the largest amounts, largest first', () => {
	const owners = [3n, 10n ** 30n, 7n, 10n ** 30n + 1n].map((amount, i) => ({ address: String(i), amount }))
	expect(biggest(owners, 3).map((o) => o.address)).toEqual(['3', '1', '2'])
})
