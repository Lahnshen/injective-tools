// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import {
	MAX_AMOUNT,
	NOBODY,
	amountToBase,
	burnPlan,
	caretAfterGrouping,
	controllerOf,
	createPlan,
	creationFee,
	denomOf,
	editPlan,
	giveUpPlan,
	grouped,
	handOverPlan,
	injFee,
	logoProblem,
	metadataOf,
	mintPlan,
	nameProblem,
	partsOf,
	subdenomFrom,
	subdenomProblem,
	supplyToBase,
	symbolProblem,
} from './token'

const ME = 'inj1l7r8u86xcq3alsgzv7hhv46yaauen78j07qz66'
const DENOM = `factory/${ME}/shroom`
const token = {
	creator: ME,
	subdenom: 'shroom',
	name: ' Shroom ',
	symbol: 'SHROOM',
	logo: 'https://example.com/shroom.png',
	description: 'Mushrooms.',
	decimals: 6,
	supply: 1_000_000_000_000_000n,
	keepControl: true,
	adminBurn: false,
}

describe('checks', () => {
	test('names', () => {
		expect(nameProblem('')).toBe('Give it a name')
		expect(nameProblem('  ')).toBe('Give it a name')
		expect(nameProblem('Shroom')).toBe('')
		expect(nameProblem('x'.repeat(65))).not.toBe('')
	})
	test('symbols: 2–12 letters or digits', () => {
		expect(symbolProblem('SHROOM')).toBe('')
		expect(symbolProblem('ab')).toBe('')
		expect(symbolProblem('A')).not.toBe('')
		expect(symbolProblem('ABCDEFGHIJKLM')).not.toBe('')
		expect(symbolProblem('SH-ROOM')).toBe('Letters and digits only')
		expect(symbolProblem('$INJ')).toBe('Letters and digits only')
	})
	test('subdenoms', () => {
		expect(subdenomProblem('shroom')).toBe('')
		expect(subdenomProblem('a.b_c-1')).toBe('')
		expect(subdenomProblem('')).not.toBe('')
		expect(subdenomProblem('a/b')).not.toBe('')
		expect(subdenomProblem('x'.repeat(44))).toBe('')
		expect(subdenomProblem('x'.repeat(45))).not.toBe('')
		expect(subdenomProblem('shroom', ['shroom'])).toBe('You already made a token with this')
		expect(subdenomFrom(' Shroom ')).toBe('shroom')
	})
	test('logos are https links or nothing', () => {
		expect(logoProblem('')).toBe('')
		expect(logoProblem('https://x.io/a.png')).toBe('')
		expect(logoProblem('http://x.io/a.png')).toBe('Use an https:// link')
		expect(logoProblem('ipfs://bafy')).toBe('Use an https:// link')
		expect(logoProblem('logo.png')).toBe('Not a link')
	})
})

describe('amounts', () => {
	test('supply to base units, as integers', () => {
		expect(supplyToBase('1,000,000,000', 6)).toBe(1_000_000_000_000_000n)
		expect(supplyToBase('1.5', 18)).toBe(1_500_000_000_000_000_000n)
		expect(supplyToBase('1000', 0)).toBe(1000n)
		expect(supplyToBase('', 6)).toBe('How many to make')
		expect(supplyToBase('0', 6)).toBe('More than 0')
		expect(supplyToBase('1e9', 6)).toBe('Not a number')
	})
	test('the chain takes at most 2^256 - 1', () => {
		expect(supplyToBase(MAX_AMOUNT.toString(), 0)).toBe(MAX_AMOUNT)
		expect(supplyToBase((MAX_AMOUNT + 1n).toString(), 0)).toBe('Too many for the chain')
		expect(supplyToBase(MAX_AMOUNT.toString(), 1)).toBe('Too many for the chain')
	})
	test('mint and burn amounts', () => {
		expect(amountToBase('', 6)).toBe('Enter an amount')
		expect(amountToBase('5', 6, 4_000_000n)).toBe('More than you have')
		expect(amountToBase('4', 6, 4_000_000n)).toBe(4_000_000n)
	})
	test('grouping while typing keeps the caret after the same digit', () => {
		expect(grouped('1000000000')).toBe('1,000,000,000')
		expect(grouped('1,0000')).toBe('10,000')
		expect(grouped('1234.5678')).toBe('1,234.5678')
		expect(grouped('0001')).toBe('1')
		expect(grouped('')).toBe('')
		expect(grouped('12a')).toBe('12a')
		// "1,000" with a 5 typed after the 1: five digits, the caret after two of them.
		expect(caretAfterGrouping(grouped('15000'), 2)).toBe(2)
		expect(caretAfterGrouping('15,000', 3)).toBe(4)
		expect(caretAfterGrouping('15,000', 0)).toBe(0)
	})
})

describe('the creation fee', () => {
	test('is read from the params', () => {
		const fee = creationFee({ denom_creation_fee: [{ denom: 'inj', amount: '100000000000000000' }] })
		expect(fee).toEqual([{ denom: 'inj', amount: 100_000_000_000_000_000n }])
		expect(injFee(fee)).toBe(100_000_000_000_000_000n)
		expect(injFee(creationFee({}))).toBe(0n)
		expect(creationFee({ denom_creation_fee: [{ denom: 'inj', amount: '0' }] })).toEqual([])
	})
})

describe('denoms', () => {
	test('factory/<creator>/<subdenom>', () => {
		expect(denomOf(ME, 'shroom')).toBe(DENOM)
		expect(partsOf(DENOM)).toEqual({ creator: ME, subdenom: 'shroom' })
		expect(partsOf('peggy0xabc')).toBeUndefined()
	})
	test('metadata: base unit at 0, display unit at the decimals', () => {
		const m = metadataOf(DENOM, token)
		expect(m.denomUnits).toEqual([
			{ denom: DENOM, exponent: 0, aliases: [] },
			{ denom: 'SHROOM', exponent: 6, aliases: [] },
		])
		expect(m.display).toBe('SHROOM')
		expect(m.uri).toBe(token.logo)
		expect(m.name).toBe('Shroom')
	})
	test('metadata: a symbol that is no valid unit name gives way to the subdenom, then to the base alone', () => {
		expect(metadataOf(DENOM, { ...token, symbol: 'AB' }).display).toBe('shroom')
		const digits = metadataOf(`factory/${ME}/1inch`, { ...token, symbol: '1INCH' })
		expect(digits.denomUnits).toHaveLength(1)
		expect(digits.display).toBe(`factory/${ME}/1inch`)
		const whole = metadataOf(DENOM, { ...token, decimals: 0 })
		expect(whole.denomUnits).toHaveLength(1)
		expect(whole.decimals).toBe(0)
	})
})

describe('plans', () => {
	test('keeping control: create, metadata, mint', () => {
		expect(createPlan(token)).toMatchSnapshot()
	})
	test('nobody controls it: the admin goes to the zero address last', () => {
		const plan = createPlan({ ...token, keepControl: false, adminBurn: true })
		expect(plan.map((s) => s.type)).toEqual(['create', 'metadata', 'mint', 'admin'])
		expect(plan[3].params).toEqual({ sender: ME, denom: DENOM, newAdmin: NOBODY })
		// Burning from others makes no sense without an admin.
		expect(plan[0].params.allowAdminBurn).toBe(false)
		expect(plan).toMatchSnapshot()
	})
	test('burning anyone’s tokens only when asked', () => {
		expect(createPlan({ ...token, adminBurn: true })[0].params.allowAdminBurn).toBe(true)
	})
	test('managing a token', () => {
		expect(mintPlan(ME, DENOM, 5n)).toEqual([{ type: 'mint', params: { sender: ME, amount: { denom: DENOM, amount: '5' } } }])
		expect(burnPlan(ME, DENOM, 5n)).toEqual([{ type: 'burn', params: { sender: ME, amount: { denom: DENOM, amount: '5' } } }])
		expect(handOverPlan(ME, DENOM, 'inj1other')[0].params.newAdmin).toBe('inj1other')
		expect(giveUpPlan(ME, DENOM)[0].params.newAdmin).toBe(NOBODY)
		expect(editPlan(ME, DENOM, token)).toMatchSnapshot()
	})
	test('who controls it', () => {
		expect(controllerOf(ME, ME)).toBe('you')
		expect(controllerOf(NOBODY, ME)).toBe('nobody')
		expect(controllerOf('', ME)).toBe('nobody')
		expect(controllerOf('inj1other', ME)).toBe('other')
		expect(controllerOf(ME, undefined)).toBe('other')
	})
})
