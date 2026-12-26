// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { expect, test } from 'bun:test'
import { localResults, merged, MAX_RESULTS } from './search'

const token = (symbol, name, verified, erc20, cw20) => ({ denom: erc20 ? `erc20:${erc20}` : `cw20:${cw20}`, symbol, name, decimals: 6, kind: erc20 ? 'evm' : 'cw20', verified, sources: [], erc20, cw20 })
const USDC = token('USDC', 'USD Coin', true, '0xa00C59fF5a080D2b954d0c75e46E22a0c371235a')
const FAKE = token('USDC', 'USD Coin', false, '0x1111111111111111111111111111111111111111')
const USDCE = token('USDCet', 'USDC (Wormhole)', true, undefined, 'inj1q6zlut7gtkzknkk773jecujwsdkgq882akqksk')
const NO_CONTRACT = { ...token('USDCX', 'x', true, '0x2222222222222222222222222222222222222222'), erc20: undefined }
const known = {
	tokens: [FAKE, USDCE, USDC, NO_CONTRACT],
	names: { '0xe9bc816a9abbf49c47c3540f77650ceaef5b95e0': 'Choice router', inj1ne2durmsx2jurvy4wgnhegv3xt6789up8xgum3: 'Choice router' },
	validators: [{ operatorAddress: 'injvaloper1abc', moniker: ' Binance Staking ' }, { operatorAddress: 'injvaloper1def', moniker: 'Cobin' }],
}

test('listed first, an exact symbol before the rest, unlisted copies last; only tokens with a contract', () => {
	const got = localResults('usdc', known)
	expect(got.map((r) => r.address)).toEqual([USDC.erc20, USDCE.cw20, FAKE.erc20])
	expect(got[0]).toMatchObject({ kind: 'token', tokenType: 'ERC-20', symbol: 'USDC' })
	expect(got[1].tokenType).toBe('CW20')
})

test('named contracts: both addresses of a name; validators by moniker, starts before holds', () => {
	expect(localResults('choice', known).map((r) => r.kind)).toEqual(['contract', 'contract'])
	const bin = localResults('BIN', known)
	expect(bin.map((r) => [r.address, r.kind, r.name])).toEqual([
		['injvaloper1abc', 'validator', 'Binance Staking'],
		['injvaloper1def', 'validator', 'Cobin'],
	])
	expect(localResults('  ', known)).toEqual([])
	expect(localResults('zzz', known)).toEqual([])
})

test('merged: one per address, whatever the case, at most 8', () => {
	const r = (address) => ({ address, kind: 'address', name: address, verified: false })
	expect(merged([r('0xAb')], [r('0xab'), r('0xcd')]).map((x) => x.address)).toEqual(['0xAb', '0xcd'])
	expect(merged(Array.from({ length: 12 }, (_, i) => r(`0x${i}`)), []).length).toBe(MAX_RESULTS)
})
