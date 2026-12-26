// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import * as bech32 from '../../bridge/bech32'
import { cpuMs } from '../../cpu-ms'
import { toBase } from '../../format'
import { importRows, looksLikeList, resolveToken } from './parse'

const bytes = (seed: number, length = 20) => Uint8Array.from({ length }, (_, i) => (seed * 37 + i * 11) & 255)
const hex = (b: Uint8Array) => '0x' + [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
const inj = (seed: number) => bech32.bech32Encode('inj', bytes(seed))
const A = inj(1)
const B = inj(2)
const C = inj(3)

const token = (denom: string, symbol: string, decimals: number, extra = {}) => ({
	denom,
	symbol,
	name: symbol,
	decimals,
	kind: 'other',
	verified: false,
	sources: [],
	...extra,
})
const USDT_ERC20 = '0x88f7F2b685F9692caf8c478f5BADF09eE9B1Cc13'
const WINJ_ERC20 = '0x0000000088827d2d103ee2d9A6b781773AE03FfB'
const CW20_ADDRESS = inj(40)
const INJ = token('inj', 'INJ', 18, { verified: true })
const USDT = token('peggy0xdAC17F958D2ee523a2206206994597C13D831ec7', 'USDT', 6, { verified: true, erc20: USDT_ERC20 })
const USDT_GHOST = token(`erc20:${USDT_ERC20}`, 'USDT', 6, { erc20: USDT_ERC20 })
const USDT_IBC = token('ibc/90C6F06139D663CFD7949223D257C5B5D241E72ED61EBD12FFDDA6F068715E47', 'USDT', 6)
const USDT_FAKE = token('factory/inj1creator/usdt', 'USDT', 6)
const USDC_PEGGY = token('peggy0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', 'USDC', 6, { verified: true })
const USDC_IBC = token('ibc/2CBC2EA121AE42563B08028466F37B600F2D7D4282342DE938283CC3FB2BC00E', 'USDC', 6, { verified: true })
const USDC_CCTP = token('erc20:0xa00C59fF5a080D2b954d0c75e46E22a0c371235a', 'USDC', 6, { verified: true })
const WINJ = token(`erc20:${WINJ_ERC20}`, 'WINJ', 18, { verified: true, erc20: WINJ_ERC20 })
const MEME = token('factory/inj1creator/Meme', 'MEME', 18)
const CW20 = token(`cw20:${CW20_ADDRESS}`, 'CWT', 6)
const WHOLE = token('factory/inj1creator/whole', 'WHOLE', 0)
const ODD = token('factory/inj1creator/odd', 'Q,"T', 6)
const TOKENS = [INJ, USDT, USDT_GHOST, USDT_IBC, USDT_FAKE, USDC_PEGGY, USDC_IBC, USDC_CCTP, WINJ, MEME, CW20, WHOLE, ODD]
const byDenom = new Map(TOKENS.map((t) => [t.denom, t]))
const tokenOf = (denom: string) => byDenom.get(denom) ?? token(denom, denom.slice(0, 12), 6)

const options = (extra = {}) => ({ mode: 'list', denom: 'inj', tokenOf, resolveToken: (text: string) => resolveToken(text, TOKENS, new Set()), ...extra })
const rows = (text: string, extra = {}) => importRows(text, options(extra)).rows
const skipped = (text: string, extra = {}) => importRows(text, options(extra)).skipped
/** The one line's row, or why it was skipped. */
const one = (text: string, extra = {}) => {
	const imported = importRows(text, options(extra))
	return imported.rows[0] ?? imported.skipped[0]?.message
}

describe('fields', () => {
	test('comma, semicolon, tab and whitespace', () => {
		const text = [`${A}, 1.5, USDT`, `${B};2;USDT`, `${C}\t3\tUSDT`, `${A}   4   USDT`, `  ${B} 5  `].join('\n')
		expect(rows(text)).toEqual([
			{ address: A, amount: '1.5', denom: USDT.denom },
			{ address: B, amount: '2', denom: USDT.denom },
			{ address: C, amount: '3', denom: USDT.denom },
			{ address: A, amount: '4', denom: USDT.denom },
			{ address: B, amount: '5' },
		])
	})

	test('the first delimiter on the line wins', () => {
		// ';' first: the comma in the amount is a decimal comma, not a field separator.
		expect(one(`${A};1,5;USDT`)).toEqual({ address: A, amount: '1.5', denom: USDT.denom })
		// ',' first: the ';' is part of the token field.
		expect(one(`${A},1,USDT;x`)).toBe('Unknown token USDT;x')
	})

	test('CSV quoting', () => {
		expect(one(`"${A}","1.5","USDT"`)).toEqual({ address: A, amount: '1.5', denom: USDT.denom })
		expect(one(`"${A}" , "2" , " usdt "`)).toEqual({ address: A, amount: '2', denom: USDT.denom })
		// A delimiter inside quotes doesn't split, and "" is a quote.
		expect(one(`${A},1,"Q,""T"`)).toEqual({ address: A, amount: '1', denom: ODD.denom })
		expect(one(`${A},"1,000.5"`)).toEqual({ address: A, amount: '1,000.5' })
		expect(one(`"${A}"\t"3"`)).toEqual({ address: A, amount: '3' })
		expect(one(`"${A}" "3" "USDT"`)).toEqual({ address: A, amount: '3', denom: USDT.denom })
	})

	test('blank lines and comments are skipped; line numbers count every line', () => {
		const imported = importRows(`\n# payouts\r\n// march\r\n\r\n${A}, 1\r\n   \n${B}, 2, XYZ\n`, options())
		expect(imported.rows).toEqual([{ address: A, amount: '1' }])
		expect(imported.skipped).toEqual([{ line: 7, text: `${B}, 2, XYZ`, message: 'Unknown token XYZ' }])
		expect(imported.header).toBe(0)
	})

	test('columns after the token are ignored, like a note or empty spreadsheet cells', () => {
		expect(one(`${A}, 1, USDT, note`)).toEqual({ address: A, amount: '1', denom: USDT.denom })
		expect(one(`${A},1,USDT,,`)).toEqual({ address: A, amount: '1', denom: USDT.denom })
	})

	test('addresses and amounts stay as written, even when they are wrong', () => {
		expect(rows(`hello, 5\n${hex(bytes(9))}, abc\n${A.toUpperCase()}, -1\n${B}\n, 3`)).toEqual([
			{ address: 'hello', amount: '5' },
			{ address: hex(bytes(9)), amount: 'abc' },
			{ address: A.toUpperCase(), amount: '-1' },
			{ address: B, amount: '' },
			{ address: '', amount: '3' },
		])
	})

	test('a decimal comma becomes a point only where it can only be one', () => {
		expect(one(`${A};1,000`)).toEqual({ address: A, amount: '1.000' })
		expect(one(`${A}\t0,25`)).toEqual({ address: A, amount: '0.25' })
		// Copied from a spreadsheet it may be a thousand: the table asks.
		expect(one(`${A}\t1,000`)).toEqual({ address: A, amount: '1,000' })
		expect(one(`${A};1,000,000`)).toEqual({ address: A, amount: '1,000,000' })
		expect(one(`${A},"12,5"`)).toEqual({ address: A, amount: '12,5' })
	})

	test('split on spaces, a comma belongs to the amount', () => {
		// The table asks which one it is.
		expect(one(`${A} 1,000`)).toEqual({ address: A, amount: '1,000' })
		expect(one(`${A} 1,000.5 USDT`)).toEqual({ address: A, amount: '1,000.5', denom: USDT.denom })
		expect(one(`${A} 12,5`)).toEqual({ address: A, amount: '12,5' })
	})

	test('points are thousands in a list with decimal commas', () => {
		expect(rows(`${A};1.234\n${B};12,5\n${C};1.234,56`).map((r) => r.amount)).toEqual(['1234', '12.5', '1234.56'])
		expect(rows(`${A};1.234\n${B};12.5`).map((r) => r.amount)).toEqual(['1.234', '12.5'])
		expect(one(`${A};1.234`)).toEqual({ address: A, amount: '1.234' })
	})
})

describe('header', () => {
	test('names map the columns, in any order and case', () => {
		const imported = importRows(`Name,Token,AMOUNT,Wallet\nAlice,USDT,10,${A}\nBob,,2,${B}`, options())
		expect(imported.header).toBe(1)
		expect(imported.skipped).toEqual([])
		expect(imported.rows).toEqual([
			{ address: A, amount: '10', denom: USDT.denom },
			{ address: B, amount: '2' },
		])
	})

	test('every alias', () => {
		for (const [address, amount, tokenName] of [
			['address', 'amount', 'token'],
			['recipient', 'value', 'denom'],
			['wallet', 'qty', 'symbol'],
			['to', 'quantity', 'asset'],
			['To', 'Quantity', 'Currency'],
		]) {
			const imported = importRows(`${tokenName};${amount};${address}\nUSDT;1;${A}`, options())
			expect(imported.header).toBe(1)
			expect(imported.rows).toEqual([{ address: A, amount: '1', denom: USDT.denom }])
		}
	})

	test('after comments and blank lines', () => {
		const imported = importRows(`# exported\n\naddress,amount\n${A},1`, options())
		expect(imported.header).toBe(3)
		expect(imported.rows).toHaveLength(1)
	})

	test('without an address name the columns keep the default order', () => {
		const imported = importRows(`addr,amt,tok\n${A},1,USDT`, options())
		expect(imported.header).toBe(1)
		expect(imported.rows).toEqual([{ address: A, amount: '1', denom: USDT.denom }])
	})

	test('a header without an amount column', () => {
		expect(rows(`address\n${A}`)).toEqual([{ address: A, amount: '' }])
	})

	test('only the first line can be a header', () => {
		const imported = importRows(`${A},1\naddress,amount`, options())
		expect(imported.header).toBe(0)
		expect(imported.rows).toEqual([
			{ address: A, amount: '1' },
			{ address: 'address', amount: 'amount' },
		])
	})

	test('a mistyped first recipient is a row to fix, not a header', () => {
		const typo = A.slice(0, -1) + (A.endsWith('q') ? 'p' : 'q')
		for (const first of [`${typo},1`, `cosmos1${A.slice(4)},1`, `nj1${A.slice(4)}`, `Alice,${A},1`]) {
			const imported = importRows(`${first}\n${B},2`, options())
			expect(imported.header).toBe(0)
			// "Alice,inj1…,1" has 1 in the token column: skipped with why, like any line with a bad token.
			expect(imported.rows.length + imported.skipped.length).toBe(2)
		}
	})
})

describe('same amount mode', () => {
	const same = (text: string) => importRows(text, options({ mode: 'same' }))

	test('a line is an address and optionally a token', () => {
		expect(same(`${A}\n${B}, USDT\n${C},,USDT`).rows).toEqual([
			{ address: A, amount: '' },
			{ address: B, amount: '', denom: USDT.denom },
			{ address: C, amount: '', denom: USDT.denom },
		])
		expect(same(`${A}, XYZ`).skipped[0].message).toBe('Unknown token XYZ')
	})

	test('an amount on the line is kept (the table hides it in this mode)', () => {
		expect(same(`${A}, 5\n${B} 5 USDT`).rows).toEqual([
			{ address: A, amount: '5' },
			{ address: B, amount: '5', denom: USDT.denom },
		])
	})

	test('a header names the columns as in list mode', () => {
		expect(same(`address,amount\n${A},5`).rows).toEqual([{ address: A, amount: '5' }])
	})

	test('no amount is kept where there are several: switching to the list\'s own would pay one of them', () => {
		expect(same(`Address,Season 14,Season 15\n${A},1,2`)).toMatchObject({ rows: [{ address: A, amount: '' }], unused: ['Season 14', 'Season 15'] })
		expect(same(`${A}, 1, 2`).rows).toEqual([{ address: A, amount: '' }])
	})
})

describe('tokens in lines', () => {
	test('a token named on the line stays, the main one too: another main token must not change it', () => {
		expect(one(`${A}, 1`)).toEqual({ address: A, amount: '1' })
		expect(one(`${A}, 1, INJ`)).toEqual({ address: A, amount: '1', denom: 'inj' })
		expect(one(`${A}, 1, USDT`)).toEqual({ address: A, amount: '1', denom: USDT.denom })
	})

	test('a line whose token can\'t be used is skipped, with why', () => {
		const imported = importRows(`${A}, 1, XYZ\n${B}, 2\n${C}, 1, USDC`, options())
		expect(imported.rows).toEqual([{ address: B, amount: '2' }])
		expect(imported.skipped).toEqual([
			{ line: 1, text: `${A}, 1, XYZ`, message: 'Unknown token XYZ' },
			{ line: 3, text: `${C}, 1, USDC`, message: 'USDC matches 3 tokens: use its denom' },
		])
	})

	test('every way to name a token', () => {
		for (const [name, expected] of [
			['USDT', USDT],
			[USDT.denom.toLowerCase(), USDT],
			[USDT_ERC20.toLowerCase(), USDT],
			[CW20_ADDRESS, CW20],
			[MEME.denom, MEME],
		])
			expect(one(`${A}, 1, ${name}`)).toMatchObject({ denom: expected.denom })
	})

	test('each token text is resolved once per import', () => {
		let calls = 0
		const imported = importRows(`${A},1,USDT\n${B},2,USDT\n${C},3,usdt`, {
			...options(),
			resolveToken: (text) => (calls++, resolveToken(text, TOKENS, new Set())),
		})
		expect(imported.rows).toHaveLength(3)
		expect(calls).toBe(2)
	})
})

describe('speed', () => {
	test('10,000 lines import in well under 100 ms', () => {
		// Mixed forms: inj1 and 0x addresses, token symbols and the default token, comma, tab and quoted ; lines.
		const text = Array.from({ length: 10_000 }, (_, i) =>
			i % 3 === 0 ? `${hex(bytes(i))}\t${i + 1}` : i % 3 === 1 ? `${inj(i)}, ${i}.25, USDT` : `"${inj(i)}";"${i},5";INJ`,
		).join('\n')
		importRows(text, options()) // warm up
		const runs = Array.from({ length: 5 }, () => {
			let imported
			const ms = cpuMs(() => (imported = importRows(text, options())))
			expect(imported.rows).toHaveLength(10_000)
			return ms
		})
		const best = Math.min(...runs)
		console.log(`import 10,000 lines: ${best.toFixed(1)} ms (best of 5), ${Math.max(...runs).toFixed(1)} ms (worst)`)
		expect(best).toBeLessThan(100)
	})
})

describe('looksLikeList', () => {
	test('several lines, or one line with an amount', () => {
		expect(looksLikeList(`${A}\n${B}`)).toBe(true)
		expect(looksLikeList(`${A}, 1.5`)).toBe(true)
		expect(looksLikeList(`${A} 2`)).toBe(true)
		expect(looksLikeList(`${A};1,5;USDT`)).toBe(true)
	})

	test('one address (a trailing line break included) is pasted as it is', () => {
		for (const text of [A, `${A}\n`, `  ${A}  `, `${A}, USDT`, '', 'hello world']) expect(looksLikeList(text)).toBe(false)
	})
})

describe('resolveToken', () => {
	const resolve = (text: string, held: string[] = []) => resolveToken(text, TOKENS, new Set(held))

	test('exact denoms, hex and ibc hashes in any case', () => {
		expect(resolve('inj')).toBe(INJ)
		expect(resolve(' INJ ')).toBe(INJ)
		expect(resolve(USDT.denom)).toBe(USDT)
		expect(resolve(USDT.denom.toUpperCase().replace('PEGGY0X', 'peggy0x'))).toBe(USDT)
		expect(resolve(USDT_IBC.denom.toLowerCase())).toBe(USDT_IBC)
		expect(resolve(`ERC20:${WINJ_ERC20.toLowerCase()}`)).toBe(WINJ)
		expect(resolve(CW20.denom)).toBe(CW20)
		// An explicit 'erc20:' denom is what was asked for, even a ghost.
		expect(resolve(USDT_GHOST.denom)).toBe(USDT_GHOST)
	})

	test('tokenfactory subdenoms are case-sensitive', () => {
		expect(resolve('factory/inj1creator/Meme')).toBe(MEME)
		expect(resolve('factory/inj1creator/meme')).toBe('Unknown token factory/inj1creator/meme')
	})

	test('a CW20 contract address', () => {
		expect(resolve(CW20_ADDRESS)).toBe(CW20)
		expect(resolve(CW20_ADDRESS.toUpperCase())).toBe(CW20)
		expect(resolve(A)).toBe(`Unknown token ${A}`)
	})

	test('an ERC20 address: the real pair over its erc20: ghost', () => {
		expect(resolve(USDT_ERC20)).toBe(USDT)
		expect(resolve(USDT_ERC20.toLowerCase())).toBe(USDT)
		// Ghost listed first: still the real pair.
		expect(resolveToken(USDT_ERC20, [USDT_GHOST, USDT], new Set())).toBe(USDT)
		expect(resolve(WINJ_ERC20)).toBe(WINJ)
		expect(resolve('0x' + '1'.repeat(40))).toBe(`Unknown token 0x${'1'.repeat(40)}`)
	})

	test('a symbol: the only verified one', () => {
		// USDT: peggy (verified), ibc, a factory copy; the erc20: ghost doesn't count.
		expect(resolve('usdt')).toBe(USDT)
		expect(resolve('USDT', [USDT_IBC.denom])).toBe(USDT)
	})

	test('a symbol: the only match, verified or not', () => {
		expect(resolve('meme')).toBe(MEME)
	})

	test('a symbol: several verified, the held one', () => {
		expect(resolve('USDC')).toBe('USDC matches 3 tokens: use its denom')
		expect(resolve('USDC', [USDC_IBC.denom, INJ.denom])).toBe(USDC_IBC)
		expect(resolve('usdc', [USDC_IBC.denom, USDC_CCTP.denom])).toBe('usdc matches 3 tokens: use its denom')
	})

	test('ghost duplicates of unverified tokens', () => {
		const real = token('factory/inj1x/DRUGS', 'DRUGS', 6, { erc20: '0x7F07000000000000000000000000000000000001' })
		const ghost = token('erc20:0x7F07000000000000000000000000000000000001', 'DRUGS', 6, { erc20: real.erc20 })
		expect(resolveToken('drugs', [ghost, real], new Set())).toBe(real)
	})

	test('unknown', () => {
		expect(resolve('XYZ')).toBe('Unknown token XYZ')
		expect(resolve('factory/inj1nobody/x')).toBe('Unknown token factory/inj1nobody/x')
	})

	test('the index follows the list it was given', () => {
		const list = [INJ]
		expect(resolveToken('MEME', list, new Set())).toBe('Unknown token MEME')
		expect(resolveToken('MEME', [...list, MEME], new Set())).toBe(MEME)
	})
})

describe('a rewards sheet in base units', () => {
	// The shape of a real one: no header, \r\n, no line break at the end, seasons one after another (so addresses repeat).
	const people = Array.from({ length: 490 }, (_, i) => inj(1_000 + i))
	const wei = (i: number) => String(560_000_000_000_000_000n + BigInt(i % 911) * 10_000_000_000_000_000n)
	const lines = Array.from({ length: 1_064 }, (_, i) => `${people[i % 490]},${wei(i)}`)

	test('every amount becomes a token amount, exactly', () => {
		const imported = importRows(lines.join('\r\n'), options())
		expect(imported.error).toBeUndefined()
		expect(imported.skipped).toEqual([])
		expect(imported.header).toBe(0)
		expect(imported.converted).toEqual([{ symbol: 'INJ', from: '560000000000000000', to: '0.56' }])
		expect(imported.rows).toHaveLength(1_064)
		imported.rows.forEach((row, i) => {
			expect(row.address).toBe(people[i % 490])
			expect(toBase(row.amount, 18)).toBe(BigInt(wei(i)))
		})
	})

	test('also with a header, with the token named on each line, and pasted', () => {
		const expected = importRows(lines.join('\r\n'), options()).rows
		expect(rows(['Address,Reward (inj)', ...lines].join('\n'))).toEqual(expected)
		expect(rows(lines.map((l) => `${l},inj`).join('\n'))).toEqual(expected.map((r) => ({ ...r, denom: 'inj' })))
		expect(rows(lines.map((l) => l.replace(',', '\t')).join('\n'))).toEqual(expected)
	})

	test('each token on its own: one in base units, one in tokens', () => {
		const imported = importRows(`${A},7580000000000000000\n${B},25,USDT\n${C},100000000000000000000,INJ`, options())
		expect(imported.rows).toEqual([
			{ address: A, amount: '7.58' },
			{ address: B, amount: '25', denom: USDT.denom },
			{ address: C, amount: '100', denom: 'inj' },
		])
		expect(imported.converted).toEqual([{ symbol: 'INJ', from: '7580000000000000000', to: '7.58' }])
	})

	test('amounts that make sense as tokens are left alone', () => {
		for (const amounts of [['1000000', '2500000'], ['7.58', '0.5'], ['100', '200']]) {
			const imported = importRows(amounts.map((a) => `${A},${a}`).join('\n'), options())
			expect(imported.converted).toEqual([])
			expect(imported.rows.map((r) => r.amount)).toEqual(amounts)
		}
	})
})

describe('spreadsheet quirks', () => {
	test('a long number a spreadsheet shortened is written out, and said to be rounded', () => {
		const imported = importRows(`${A},7.58E+18\n${B},5.6e17`, options())
		expect(imported.rows.map((r) => r.amount)).toEqual(['7.58', '0.56'])
		expect(imported.rounded).toBe(true)
		expect(importRows(`${A};7,58E+18`, options()).rows[0].amount).toBe('7.58')
		expect(importRows(`${A},7.58`, options()).rounded).toBe(false)
	})

	test('every kind of line ending, and a byte order mark', () => {
		const expected = [{ address: A, amount: '1' }, { address: B, amount: '2' }]
		for (const end of ['\n', '\r\n', '\r']) expect(rows([`${A},1`, `${B},2`, ''].join(end))).toEqual(expected)
		expect(rows(`\uFEFFaddress,amount\n${A},1\n${B},2`)).toEqual(expected)
	})

	test('characters that can\'t be seen are dropped', () => {
		expect(one(`\u200B${A}\u200D,1\u2060`)).toEqual({ address: A, amount: '1' })
	})

	test('an amount with its token in one field', () => {
		expect(rows(`Address,Reward\n${A},7.58 INJ\n${B},5 usdt\n${C},1 $INJ`)).toEqual([
			{ address: A, amount: '7.58', denom: 'inj' },
			{ address: B, amount: '5', denom: USDT.denom },
			{ address: C, amount: '1', denom: 'inj' },
		])
		expect(one(`${A};7,58 INJ`)).toEqual({ address: A, amount: '7.58', denom: 'inj' })
		expect(one(`${A},7 NOPE`)).toBe('Unknown token NOPE')
		// Two tokens on one line: left as it is, a row to fix.
		expect(one(`${A},7 INJ,USDT`)).toEqual({ address: A, amount: '7 INJ', denom: USDT.denom })
	})

	test('payments of 0 are skipped, with why', () => {
		const imported = importRows(`${A},0\n${B},0.00\n${C},1`, options())
		expect(imported.rows).toEqual([{ address: C, amount: '1' }])
		expect(imported.skipped.map((s) => [s.line, s.message])).toEqual([[1, 'amount is 0'], [2, 'amount is 0']])
	})
})

describe('finding the columns', () => {
	const two = [{ address: A, amount: '1.5' }, { address: B, amount: '2' }]
	const read = (text: string, extra = {}) => importRows(text, options(extra))

	test('from what\'s in them, when they aren\'t in the usual order', () => {
		expect(rows(`Alice,${A},1.5\nBob,${B},2`)).toEqual(two)
		expect(rows(`1.5,${A}\n2,${B}`)).toEqual(two)
		expect(rows(`addr;amt\n${A};1,5\n${B};2`)).toEqual(two)
	})

	test('a header settles what the contents don\'t', () => {
		expect(rows(`Rank,Wallet address,Reward amount (INJ)\n1,${A},1.5\n2,${B},2`)).toEqual(two)
		expect(rows(`,address,reward\n0,${A},1.5\n1,${B},2`)).toEqual(two)
		expect(rows(`From,To,Amount\n${C},${A},1.5\n${C},${B},2`)).toEqual(two)
		expect(rows(`value,address,amount\n9,${A},1.5\n12,${B},2`)).toEqual(two)
		expect(rows(`Address,Reward (INJ),Reward (USD)\n${A},1.5,7\n${B},2,9`)).toEqual(two)
		expect(rows(`Address,INJ,USD value\n${A},1.5,7\n${B},2,9`)).toEqual(two)
		expect(rows(`Address,INJ,Value ($)\n${A},1.5,7\n${B},2,9`)).toEqual(two)
		expect(rows(`Address,$INJ\n${A},1.5\n${B},2`)).toEqual(two)
		// "Token address" is the token's contract, not who gets paid.
		expect(rows(`Token address,Recipient,Amount\n${CW20_ADDRESS},${A},1`)).toEqual([{ address: A, amount: '1', denom: CW20.denom }])
	})

	test('a token is never left out: 5 USDT must not become 5 INJ', () => {
		const paid = [{ address: A, amount: '5', denom: USDT.denom }]
		expect(rows(`${A},USDT,5`)).toEqual(paid)
		expect(rows(`Address,Amount,Coin\n${A},5,USDT`)).toEqual(paid)
		expect(rows(`Address,Amount,Paid in\n${A},5,USDT`)).toEqual(paid)
		expect(rows(`Address,Amount\n${A},5,USDT`)).toEqual(paid)
		// Named late in the file, on one line only.
		const many = Array.from({ length: 200 }, (_, i) => `${inj(i + 100)},1`)
		expect(rows(['address,amount', ...many, `${A},5,USDT`].join('\n')).at(-1)).toEqual(paid[0])
		// Several tokens have the name: said, not ignored.
		expect(read(`${A},USDC,5`)).toMatchObject({ rows: [], skipped: [{ message: 'USDC matches 3 tokens: use its denom' }] })
	})

	test('a thousands comma without quotes doesn\'t pay 1 for 1,000', () => {
		expect(read(`address,amount\n${A},1,000\n${B},2`)).toMatchObject({ rows: [{ address: B, amount: '2' }], skipped: [{ line: 2, message: 'has more columns than the first line' }] })
		expect(one(`${A},1,000`)).toBe('has a comma in its amount')
	})

	test('columns that aren\'t read are named', () => {
		expect(read(`Name,Address,Amount,Note\nAlice,${A},1,hi`).unused).toEqual(['Name', 'Note'])
		expect(read(`Alice,${A},1.5\nBob,${B},2`).unused).toEqual(['column 1 (Alice)'])
		expect(read(`${A},1,USDT,thanks`).unused).toEqual(['column 4 (thanks)'])
		expect(read(`${A},1,USDT,,`).unused).toEqual([])
		expect(read(`address,amount\n${A},1`).unused).toEqual([])
	})

	test('a file without addresses is said to be one', () => {
		const error = 'No column of addresses in this list.'
		for (const text of [
			'Date,Type,Views,Likes\n2026-12-01,Video,1200,35\n2026-12-02,Photo,800,12',
			// Usernames may start like an address.
			'Username,Season 14,Season 15\nalice,1.5,2\n0xdegen,3,4\nbob,5,6',
			'alice,1.5\nbob,2',
		])
			expect(read(text)).toMatchObject({ rows: [], skipped: [], error })
		// Mistyped ones in a column of addresses, or in one called so, are rows to fix.
		expect(read(`alice,1.5\n${A},2`).rows).toEqual([{ address: 'alice', amount: '1.5' }, { address: A, amount: '2' }])
		expect(read('Wallet,Amount\nalice,1.5').rows).toEqual([{ address: 'alice', amount: '1.5' }])
		// Nothing but a header: an empty list, not another file.
		for (const text of ['', 'Address,Amount']) expect(read(text).error).toBeUndefined()
	})

	test('nothing is read while it isn\'t clear', () => {
		const amount = 'Several columns could be the amount. Name one “amount” in the first line.'
		const address = 'Several columns could be the address. Name one “address” in the first line.'
		for (const [text, error] of [
			[`x,${A},1,2\ny,${B},3,4`, amount],
			[`Address,Season 14,Season 15,Total\n${A},1,2,3`, amount],
			[`Address,INJ,Value\n${A},1.5,7`, amount],
			[`Address,Amount,Amount\n${A},1.5,7`, amount],
			[`${A},${B},1`, address],
			[`Sender,Wallet,Recipient,Amount\n${A},${B},${C},1`, address],
			[`Address,Amount (USD)\n${A},35`, 'The amounts are in dollars. Give them in tokens.'],
		])
			expect(read(text)).toMatchObject({ rows: [], skipped: [], error })
		// Dollars are what a dollar token is sent in.
		expect(read(`Address,Amount (USD)\n${A},35`, { denom: USDT.denom }).rows).toEqual([{ address: A, amount: '35' }])
	})
})
