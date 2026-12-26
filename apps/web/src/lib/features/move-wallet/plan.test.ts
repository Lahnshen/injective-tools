// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { GAS_RESERVE } from '$lib/injective/gas'
import { evmCall } from './evm-tx'
import { byCollection, countOf, findFailing, injToSend, itemsOf, narrowNfts, padFee, planMove, sortCoins, split, summary, withItems } from './plan'
import { cosmosMsgs } from './plan-msgs'

const FROM = 'inj1l7r8u86xcq3alsgzv7hhv46yaauen78j07qz66'
const TO = 'inj14ejqjyq8um4p3xfqj74yld5waqljf88f9eneuk'
const USDT = 'peggy0xdAC17F958D2ee523a2206206994597C13D831ec7'
const USDC = 'erc20:0xa00C59fF5a080D2b954d0c75e46E22a0c371235a'
const IBC = 'ibc/C4CFF46FD6DE35CA4CF4CE031E643C8FDC9BA4B99AE598E9B0ED98FE3A2319F9'
const FACTORY = 'factory/inj14ejqjyq8um4p3xfqj74yld5waqljf88f9eneuk/inj18luqttqyckgpddndh8hvaq25d5nfwjc78m56lc'

const empty = { coins: [], cw20: [], cw721: [], erc20: [], evmNfts: [], inj: false }
const cw20 = (i: number) => ({ denom: `cw20:inj1cw20${i}`, contract: `inj1cw20${i}`, amount: 5n })
const nft = (i: number, standard = 'cw721', collection = standard === 'cw721' ? 'inj1collection' : '0x1111111111111111111111111111111111111111') => ({
	standard,
	collection,
	collectionName: collection === '0x2222222222222222222222222222222222222222' ? 'Hobos' : 'MASKED',
	tokenId: String(i),
	name: `#${i}`,
	amount: 1n,
})
const HOBOS = '0x2222222222222222222222222222222222222222'

describe('planMove', () => {
	test('one transaction, coins sorted by denom, INJ in it', () => {
		const plan = planMove({ ...empty, coins: [{ denom: USDT, amount: 2n }, { denom: IBC, amount: 3n }, { denom: FACTORY, amount: 1n }, { denom: USDC, amount: 4n }], cw20: [cw20(1)], cw721: [nft(1)], inj: true })
		expect(plan).toHaveLength(1)
		expect(plan[0].coins.map((c) => c.denom)).toEqual([USDC, FACTORY, IBC, USDT])
		expect(plan[0].inj).toBe(true)
		expect(summary(plan)).toBe('1 signature for 6 tokens and 1 NFT')
	})
	test('EVM first, INJ in the last Cosmos transaction', () => {
		const plan = planMove({ ...empty, cw20: Array.from({ length: 5 }, (_, i) => cw20(i)), erc20: [{ denom: 'erc20:0x2222222222222222222222222222222222222222', amount: 7n }], evmNfts: [nft(9, 'erc721')], inj: true }, 2)
		expect(plan.map((t) => t.kind)).toEqual(['evm', 'evm', 'cosmos', 'cosmos', 'cosmos'])
		expect(plan.filter((t) => t.inj).length).toBe(1)
		expect(plan.at(-1).inj).toBe(true)
		expect(plan.at(-1).cw20).toHaveLength(1)
		expect(summary(plan)).toBe('5 signatures: 3 for 6 tokens, 1 for an ERC-20, 1 for an EVM NFT')
	})
	test('a full last chunk gets a transaction of its own for the coins', () => {
		const plan = planMove({ ...empty, cw20: [cw20(1), cw20(2)], coins: [{ denom: USDT, amount: 1n }] }, 2)
		expect(plan).toHaveLength(2)
		expect(plan[1].cw20).toHaveLength(0)
		expect(plan[1].coins).toHaveLength(1)
	})
	test('zero amounts and INJ in the coins are left out', () => {
		const plan = planMove({ ...empty, coins: [{ denom: USDT, amount: 0n }, { denom: 'inj', amount: 5n }] })
		expect(plan).toEqual([])
		expect(summary(plan)).toBe('Nothing to move')
	})
	test('sortCoins is byte order (upper case before lower)', () => {
		expect(sortCoins([{ denom: 'peggy0xb', amount: 1n }, { denom: 'factory/a', amount: 1n }, { denom: 'ibc/A', amount: 1n }, { denom: 'erc20:0x', amount: 1n }]).map((c) => c.denom)).toEqual(['erc20:0x', 'factory/a', 'ibc/A', 'peggy0xb'])
	})
})

describe('split', () => {
	test('contract messages halve; coins and INJ stay with the second half', () => {
		const tx = planMove({ ...empty, cw20: [cw20(1), cw20(2), cw20(3)], coins: [{ denom: USDT, amount: 1n }], inj: true })[0]
		const [a, b] = split(tx)
		expect(a.cw20).toHaveLength(2)
		expect(a.coins).toHaveLength(0)
		expect(a.inj).toBe(false)
		expect(b.cw20).toHaveLength(1)
		expect(b.coins).toHaveLength(1)
		expect(b.inj).toBe(true)
	})
	test('coins only: the coins halve', () => {
		const tx = planMove({ ...empty, coins: [{ denom: USDT, amount: 1n }, { denom: IBC, amount: 1n }, { denom: USDC, amount: 1n }], inj: true })[0]
		const [a, b] = split(tx)
		expect(a.coins.length + b.coins.length).toBe(3)
		expect(b.inj).toBe(true)
	})
	test('one coin can’t be split', () => expect(split(planMove({ ...empty, coins: [{ denom: USDT, amount: 1n }] })[0])).toBeUndefined())
})

describe('a failing coin', () => {
	test('findFailing finds it by halving', async () => {
		const tx = planMove({ ...empty, coins: [USDT, IBC, USDC, FACTORY].map((denom) => ({ denom, amount: 1n })), cw20: [cw20(1), cw20(2)] })[0]
		let calls = 0
		const items = itemsOf(tx)
		const bad = await findFailing(items, async (subset) => {
			calls++
			return !subset.some((i) => i.type === 'coin' && i.coin.denom === IBC)
		})
		expect(bad).toEqual([{ type: 'coin', coin: { denom: IBC, amount: 1n } }])
		expect(calls).toBeLessThan(10)
		const rest = withItems(items.filter((i) => !bad.includes(i)), true)
		expect(rest.coins.map((c) => c.denom)).toEqual([USDC, FACTORY, USDT])
		expect(rest.cw20).toHaveLength(2)
	})
	test('nothing fails: one check', async () => {
		let calls = 0
		expect(await findFailing([1, 2, 3], async () => (calls++, true))).toEqual([])
		expect(calls).toBe(1)
	})
})

describe('INJ', () => {
	test('the fee × 1.2 stays, and the reserve unless all goes', () => {
		const balance = 5n * 10n ** 18n
		const fee = 10n ** 15n
		expect(padFee(fee)).toBe(12n * 10n ** 14n)
		expect(injToSend(balance, fee, true)).toBe(balance - 12n * 10n ** 14n)
		expect(injToSend(balance, fee, false)).toBe(balance - 12n * 10n ** 14n - GAS_RESERVE)
		expect(injToSend(10n ** 15n, fee, true)).toBe(0n)
	})
})

describe('messages', () => {
	test('one plan’s messages', () => {
		const tx = planMove({ ...empty, coins: [{ denom: USDT, amount: 2_000_000n }, { denom: IBC, amount: 3n }], cw20: [cw20(1)], cw721: [nft(42)], inj: true })[0]
		const msgs = cosmosMsgs(tx, FROM, TO, 4_990_000_000_000_000_000n)
		const json = msgs.map((m) => m.toDirectSign())
		console.log(JSON.stringify(json, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2))
		expect(msgs).toHaveLength(3)
		const send = msgs[2].toAmino().value
		expect(send.amount.map((c) => c.denom)).toEqual([IBC, 'inj', USDT])
		expect(send.amount.find((c) => c.denom === 'inj').amount).toBe('4990000000000000000')
		expect(send.to_address).toBe(TO)
		expect(JSON.parse(msgs[1].toAmino().value.msg)).toEqual({ transfer_nft: { recipient: TO, token_id: '42' } })
	})
	test('EVM calls', () => {
		const to = '0xff867E1F46c023DFc10267Af765744eF7999F8F2'
		const call = evmCall({ kind: 'evm', erc20: { denom: 'erc20:0x2222222222222222222222222222222222222222', amount: 7n } }, to, to)
		expect(call.data.startsWith('0xa9059cbb')).toBe(true)
		expect(evmCall({ kind: 'evm', nfts: [nft(3, 'erc721')] }, to, to).data.startsWith('0x42842e0e')).toBe(true)
		expect(evmCall({ kind: 'evm', nfts: [nft(3, 'erc721'), nft(4, 'erc721')] }, to, to).data.startsWith('0xac9650d8')).toBe(true)
	})
})

describe('EVM NFTs', () => {
	test('one transaction per collection, in the order they come', () => {
		const plan = planMove({ ...empty, evmNfts: [nft(1, 'erc721'), nft(2, 'erc721', HOBOS), nft(3, 'erc721'), nft(4, 'erc721', HOBOS.toUpperCase().replace('0X', '0x'))] })
		expect(plan).toHaveLength(2)
		expect(plan[0].nfts.map((n) => n.tokenId)).toEqual(['1', '3'])
		expect(plan[1].nfts.map((n) => n.tokenId)).toEqual(['2', '4'])
		expect(countOf(plan[0])).toEqual({ tokens: 0, nfts: 2 })
		expect(summary(plan)).toBe('2 signatures for 4 EVM NFTs')
	})
	test('200 at most in a transaction', () => {
		const many = Array.from({ length: 450 }, (_, i) => nft(i, 'erc721'))
		expect(byCollection(many).map((g) => g.length)).toEqual([200, 200, 50])
		expect(byCollection(many)[1][0].tokenId).toBe('200')
	})
	test('the summary counts NFTs and signatures', () => {
		const plan = planMove({ ...empty, cw20: Array.from({ length: 14 }, (_, i) => cw20(i)), evmNfts: [...Array.from({ length: 30 }, (_, i) => nft(i, 'erc721')), ...Array.from({ length: 5 }, (_, i) => nft(i, 'erc721', HOBOS))] })
		expect(summary(plan)).toBe('3 signatures: 1 for 14 tokens, 2 for 35 EVM NFTs')
		expect(summary(planMove({ ...empty, evmNfts: [nft(1, 'erc721')] }))).toBe('1 signature for an EVM NFT')
	})
	test('a refused NFT is left out, the rest goes', async () => {
		const nfts = Array.from({ length: 32 }, (_, i) => nft(i, 'erc721'))
		const refused = (err) => (err.message.startsWith('locked') ? err.message : undefined)
		let calls = 0
		const { keep, left } = await narrowNfts(
			nfts,
			async (subset) => {
				calls++
				if (subset.some((n) => n.tokenId === '17')) throw new Error('locked: #17')
			},
			refused,
		)
		expect(keep).toHaveLength(31)
		expect(keep.some((n) => n.tokenId === '17')).toBe(false)
		expect(left).toEqual([{ nft: nfts[17], why: 'locked: #17' }])
		expect(calls).toBeLessThan(14)
	})
	test('a node that didn’t answer isn’t a refusal: the check fails as a whole', async () => {
		const run = narrowNfts(
			[nft(1, 'erc721'), nft(2, 'erc721')],
			async () => {
				throw new Error('timeout')
			},
			() => undefined,
		)
		await expect(run).rejects.toThrow('timeout')
	})
})
