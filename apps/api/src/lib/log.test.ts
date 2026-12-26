import { expect, test } from 'bun:test'
import { UpstreamError } from './http'
import { logWithoutAddresses, withoutAddresses } from './log'

const INJ = 'inj1qqqsyqcyq5rqwzqfpg9scrgwpugpzysnzs23v9'
const EVM = '0x000102030405060708090A0B0C0D0E0F10111213'

/** What a console that logs without addresses writes. */
function written(level: 'log' | 'warn' | 'error', ...args: unknown[]): string {
	const lines: string[] = []
	const write = (...a: unknown[]) => void lines.push(a.map(String).join(' '))
	const out = { log: write, info: write, warn: write, error: write }
	logWithoutAddresses(out)
	out[level](...args)
	return lines.join('\n')
}

test('an account isn’t named, whichever way it’s written', () => {
	expect(withoutAddresses(`balances of ${INJ} unavailable`)).toBe('balances of inj1… unavailable')
	expect(withoutAddresses(`GET /api/tokens/balances/${INJ.toUpperCase()}?fresh=1`)).toBe('GET /api/tokens/balances/inj1…?fresh=1')
	expect(withoutAddresses(`${EVM}, ${EVM.toLowerCase()}`)).toBe('0x…, 0x…')
	// A subaccount: the address with a number behind it.
	expect(withoutAddresses(`/subaccounts/${EVM}000000000000000000000001/orders`)).toBe('/subaccounts/0x…/orders')
})

test('the rest of a line stays as it is', () => {
	const line = 'sentry.lcd.injective.network answered 503 after 2 tries (0x1a2b, inj, peggy0xdAC1) 100%'
	expect(withoutAddresses(line)).toBe(line)
	expect(written('log', line)).toBe(line)
})

test('nor in an error, its stack and its cause, or in an object', () => {
	const said = written('error', 'GET', `/api/lend/account/${INJ}`, new UpstreamError(`account ${INJ} not found`, 404), new Error('no', { cause: new Error(`owner ${EVM}`) }), { owner: EVM })
	expect(said).toContain('GET /api/lend/account/inj1…')
	expect(said).toContain('account inj1… not found')
	expect(said).toContain('log.test.ts') // where it happened
	expect(said).toContain('owner 0x…')
	expect(said.toLowerCase()).not.toContain(INJ)
	expect(said.toLowerCase()).not.toContain(EVM.toLowerCase())
})
