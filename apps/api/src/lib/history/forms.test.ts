import { describe, expect, test } from 'bun:test'
import { injFactor, sameCoin, type Erc20Lookup } from './forms'
import { HYDRO_DENOMS } from '../tokens/registry'

const ADAPTER = 'inj14ejqjyq8um4p3xfqj74yld5waqljf88f9eneuk'
const CW20 = 'inj1k9r62py07wydch6sj5sfvun93e4qe0lg7jyatc'
const WINJ = 'erc20:0x0000000088827d2d103ee2d9A6b781773AE03FfB'

const pairs: Record<string, string> = { peggy0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2: '0x1111111111111111111111111111111111111111' }
const erc20: Erc20Lookup = {
	erc20Of: (denom) => pairs[denom],
	denomOfErc20: (address) => Object.entries(pairs).find(([, a]) => a.toLowerCase() === address.toLowerCase())?.[0],
}

describe('sameCoin', () => {
	test('a CW20 and its adapter denom', () => {
		expect(sameCoin(`cw20:${CW20}`, erc20)).toEqual([`factory/${ADAPTER}/${CW20}`])
		expect(sameCoin(`factory/${ADAPTER}/${CW20}`, erc20)).toEqual([`cw20:${CW20}`])
	})

	test('another factory denom is no CW20', () => {
		expect(sameCoin(`factory/inj1someoneelse0000000000000000000000000000/${CW20}`, erc20)).toEqual([])
	})

	test('wINJ and INJ', () => {
		expect(sameCoin('inj', erc20)).toEqual([WINJ])
		expect(sameCoin(WINJ, erc20)).toEqual(['inj'])
		expect(sameCoin(WINJ.toLowerCase(), erc20)).toEqual(['inj'])
	})

	test('a bank denom and its ERC-20 form, both ways, any case', () => {
		expect(sameCoin('peggy0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', erc20)).toEqual(['erc20:0x1111111111111111111111111111111111111111'])
		expect(sameCoin('erc20:0x1111111111111111111111111111111111111111', erc20)).toEqual(['peggy0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2'])
	})

	test('a token with no other form', () => {
		expect(sameCoin('ibc/C4CFF46FD6DE35CA4CF4CE031E643C8FDC9BA4B99AE598E9B0ED98FE3A2319F9', erc20)).toEqual([])
		expect(sameCoin('erc20:0x2222222222222222222222222222222222222222', erc20)).toEqual([])
	})
})

describe('injFactor', () => {
	const prices = { inj: 5, [HYDRO_DENOMS.hinj]: 5, [HYDRO_DENOMS.yinj]: 5.4 }

	test("Hydro's tokens: their price over INJ's now", () => {
		expect(injFactor(HYDRO_DENOMS.hinj, prices)).toBe(1)
		expect(injFactor(HYDRO_DENOMS.yinj, prices)).toBeCloseTo(1.08)
	})

	test('no factor without both prices, or for any other token', () => {
		expect(injFactor(HYDRO_DENOMS.fhinj, prices)).toBeUndefined()
		expect(injFactor(HYDRO_DENOMS.hinj, { [HYDRO_DENOMS.hinj]: 5 })).toBeUndefined()
		expect(injFactor('inj', prices)).toBeUndefined()
	})
})
