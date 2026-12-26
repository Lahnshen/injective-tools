// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { bytesToHex } from 'viem'
import { bech32Encode } from '$lib/bridge/bech32'
import { blockTime, parseDate, relative } from './dates'
import { detect } from './detect'
import { addressRows, amountRows, bytesRows, calldataOf, hashRows, subaccountRows } from './forms'
import { parseNumber, readAs } from './numbers'

const INJ = 'inj1l7r8u86xcq3alsgzv7hhv46yaauen78j07qz66'
const EVM = '0xff867E1F46c023DFc10267Af765744eF7999F8F2'
const kinds = (text: string) => detect(text).map((d) => d.kind)

describe('addresses', () => {
	test('inj1 and 0x are the same account', () => {
		const [a] = detect(INJ)
		expect(a).toMatchObject({ kind: 'address', from: 'inj' })
		const rows = addressRows('inj', 'inj', a.bytes)
		expect(rows.find((r) => r.label === 'EVM').value).toBe(EVM)
		const [b] = detect(EVM.toLowerCase())
		expect(b).toMatchObject({ kind: 'address', from: 'evm' })
		expect(b.badChecksum).toBeUndefined()
		expect(addressRows('evm', 'inj', b.bytes)[0].value).toBe(INJ)
	})
	test('spaces, line breaks and upper case are forgiven', () => {
		expect(detect(`  ${INJ.slice(0, 20)}\n${INJ.slice(20)} `)[0]).toMatchObject({ kind: 'address', from: 'inj' })
		expect(detect(INJ.toUpperCase())[0]).toMatchObject({ kind: 'address', from: 'inj' })
		expect(detect(EVM.slice(2))[0]).toMatchObject({ kind: 'address', from: 'evm' })
	})
	test('a wrong checksum', () => {
		const flipped = EVM.replace('7E1F', '7e1F')
		expect(detect(flipped)[0]).toMatchObject({ kind: 'address', badChecksum: true })
		const typo = INJ.slice(0, -1) + (INJ.endsWith('6') ? '7' : '6')
		expect(detect(typo)[0].kind).toBe('mistake')
	})
	test('validator, consensus, other chains and contracts', () => {
		const bytes = detect(INJ)[0].bytes
		const valoper = addressRows('inj', 'inj', bytes).find((r) => r.label === 'Validator').value
		expect(valoper.startsWith('injvaloper1')).toBe(true)
		expect(detect(valoper)[0]).toMatchObject({ from: 'valoper' })
		const cosmos = detect(bech32Encode('cosmos', bytes))
		expect(cosmos[0]).toMatchObject({ kind: 'address', from: 'other', prefix: 'cosmos' })
		expect(addressRows('other', 'cosmos', cosmos[0].bytes)[1].info).toContain('Ethereum keys')
		const contract = detect(bech32Encode('inj', new Uint8Array(32).fill(7)))
		expect(contract[0]).toMatchObject({ kind: 'address', from: 'contract' })
		expect(addressRows('contract', 'inj', contract[0].bytes).map((r) => r.label)).toEqual(['Injective', 'Raw bytes'])
	})
	test('subaccounts: their owner and number', () => {
		const id = EVM.toLowerCase() + '0'.repeat(23) + '1'
		const [sub, hash] = detect(id)
		expect(sub).toMatchObject({ kind: 'subaccount', number: 1n })
		expect(hash.kind).toBe('hash')
		const rows = subaccountRows(sub.owner, sub.number)
		expect(rows.find((r) => r.label === 'Owner').value).toBe(INJ)
		expect(rows[0].value).toBe(id)
		expect(addressRows('inj', 'inj', detect(INJ)[0].bytes).find((r) => r.label === 'Default subaccount').value).toBe(EVM.toLowerCase() + '0'.repeat(24))
	})
})

describe('hashes', () => {
	const h = 'A1B2C3D4E5F60718293A4B5C6D7E8F90A1B2C3D4E5F60718293A4B5C6D7E8F90'
	test('with or without 0x, either case', () => {
		expect(kinds(h)[0]).toBe('hash')
		expect(kinds('0x' + h.toLowerCase())).toEqual(['hash', 'bytes', 'bytes'])
		expect(detect(h)[0].hex).toBe(h.toLowerCase())
		const rows = hashRows(h.toLowerCase())
		expect(rows.map((r) => r.value)).toContain(h)
		expect(rows.find((r) => r.label === 'Base64').value).toBe(btoa(String.fromCharCode(...h.match(/../g).map((b) => parseInt(b, 16)))))
	})
	test('a hash is not a subaccount', () => expect(kinds('0x' + h)[0]).toBe('hash'))
})

describe('numbers', () => {
	test('parseNumber: exact, grouped, exponents', () => {
		expect(parseNumber('1,500,000')).toBe('1500000')
		expect(parseNumber('1 500 000.50')).toBe('1500000.5')
		expect(parseNumber('1e18')).toBe('1000000000000000000')
		expect(parseNumber('1.5E-3')).toBe('0.0015')
		expect(parseNumber('000.100')).toBe('0.1')
		expect(parseNumber('123456789012345678901234567890')).toBe('123456789012345678901234567890')
		expect(parseNumber('1,5')).toBeUndefined()
		expect(parseNumber('1.2.3')).toBeUndefined()
		expect(parseNumber('.')).toBeUndefined()
		expect(parseNumber('1e999')).toBeUndefined()
	})
	test('amounts with a token', () => {
		expect(detect('1.5 inj')[0]).toEqual({ kind: 'amount', number: '1.5', token: 'inj' })
		expect(detect('1500000usdc')[0]).toEqual({ kind: 'amount', number: '1500000', token: 'usdc' })
		expect(detect('1e18')[0]).toEqual({ kind: 'amount', number: '1000000000000000000' })
		expect(kinds('1500000')).toEqual(['amount', 'block', 'bytes'])
		expect(kinds('99999999999999999999999999')).toEqual(['amount', 'bytes'])
	})
	test('readAs: base units or tokens', () => {
		expect(readAs('1000000000000000000', 18)).toBe('base')
		expect(readAs('1500000', 18)).toBe('tokens')
		expect(readAs('1500000', 6)).toBe('base')
		expect(readAs('1.5', 6)).toBe('tokens')
		expect(readAs('7', 0)).toBe('tokens')
	})
	test('amountRows: exact hex and gwei', () => {
		const rows = amountRows(1_500_000_000_000_000_000n, 18, true)
		expect(rows.find((r) => r.label === 'Gwei').value).toBe('1500000000')
		expect(rows.find((r) => r.label === 'Hex').value).toBe('0x14d1120d7b160000')
		expect(rows.find((r) => r.label === 'Scientific').value).toBe('1.5e18')
	})
})

describe('dates', () => {
	test('unix seconds and milliseconds come first', () => {
		expect(detect('1798207200')[0]).toEqual({ kind: 'date', ms: 1798207200000, from: 'seconds' })
		expect(detect('1798207200000')[0]).toEqual({ kind: 'date', ms: 1798207200000, from: 'ms' })
	})
	test('text dates', () => {
		expect(parseDate('2026-12-25T14:00:00Z')).toBe(Date.UTC(2026, 11, 25, 14))
		expect(parseDate('2026-12-25 14:00 +07:00')).toBe(Date.UTC(2026, 11, 25, 7))
		expect(parseDate('25 Dec 2026 14:00')).toBe(new Date(2026, 11, 25, 14).getTime())
		expect(parseDate('December 25, 2026, 14:00:30 UTC')).toBe(Date.UTC(2026, 11, 25, 14, 0, 30))
		expect(parseDate('31 Feb 2026')).toBeUndefined()
		expect(parseDate('25 Decx 2026')).toBeUndefined()
		expect(parseDate('2026-13-01')).toBeUndefined()
		expect(detect('25 dec 2026')[0].kind).toBe('date')
	})
	test('relative and block times', () => {
		const now = Date.UTC(2026, 11, 25, 14)
		expect(relative(now - 3 * 3_600_000 - 5, now)).toBe('3 hours ago')
		expect(relative(now + 2 * 86_400_000, now)).toBe('in 2 days')
		expect(relative(now, now)).toBe('now')
		expect(blockTime(110, { height: 100, at: now }, 700)).toBe(now + 7000)
	})
})

describe('bytes', () => {
	test('hex, base64, JSON, text', () => {
		expect(kinds('0xdeadbeef')).toEqual(['bytes', 'bytes'])
		expect(detect('0xdeadbeef')[0].from).toBe('hex')
		expect(detect('aGVsbG8gd29ybGQ=').find((d) => d.from === 'base64')).toBeDefined()
		expect(detect('transfer').find((d) => d.from === 'base64')).toBeUndefined()
		expect(detect('{"a": 1}')[0]).toMatchObject({ kind: 'bytes', from: 'json' })
		expect(kinds('hello')).toEqual(['bytes'])
	})
	test('a signature gets its selector', () => {
		const rows = bytesRows(new TextEncoder().encode('transfer(address,uint256)'), 'text')
		expect(rows[0]).toMatchObject({ label: 'Selector', value: '0xa9059cbb' })
	})
	test('hashes of the bytes', () => {
		const rows = bytesRows(new TextEncoder().encode('abc'), 'text')
		expect(rows.find((r) => r.label === 'SHA-256').value).toBe('0xba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
		expect(rows.find((r) => r.label === 'Keccak-256').value).toBe('0x4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45')
		expect(rows.find((r) => r.label === 'Length').value).toBe('3 bytes')
	})
	test('calldata: selector and words', () => {
		const data = '0xa9059cbb' + '0'.repeat(24) + EVM.slice(2).toLowerCase() + '0'.repeat(63) + '1'
		const c = calldataOf(Uint8Array.from(data.slice(2).match(/../g).map((b) => parseInt(b, 16))))
		expect(c.selector).toBe('0xa9059cbb')
		expect(c.words).toHaveLength(2)
		expect(calldataOf(new Uint8Array(10))).toBeUndefined()
	})
})

describe('denoms', () => {
	test('each family', () => {
		const ibc = 'ibc/c4cff46fd6de35ca4cf4ce031e643c8fdc9ba4b99ae598e9b0ed98fe3a2319f9'
		expect(detect(ibc)[0]).toEqual({ kind: 'denom', denom: ibc.toUpperCase().replace('IBC', 'ibc') })
		expect(detect('peggy0xdac17f958d2ee523a2206206994597c13d831ec7')[0]).toEqual({ kind: 'denom', denom: 'peggy0xdAC17F958D2ee523a2206206994597C13D831ec7' })
		expect(detect(`factory/${INJ}/test`)[0].kind).toBe('denom')
		expect(detect('erc20:0xa00c59ff5a080d2b954d0c75e46e22a0c371235a')[0].denom).toBe('erc20:0xa00C59fF5a080D2b954d0c75e46E22a0c371235a')
		expect(detect('INJ')[0]).toEqual({ kind: 'denom', denom: 'inj' })
	})
})

test('empty', () => expect(detect('   ')).toEqual([]))
test('hex rows keep the bytes', () => expect(bytesToHex(detect('0xdeadbeef')[0].bytes)).toBe('0xdeadbeef'))
