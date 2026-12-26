import { expect, test } from 'bun:test'
import { cardFields, holderOf, recentTradeOf, SPARK_POINTS } from './sprout-map'

const NOW = Date.parse('2026-12-25T12:00:00Z')

test('a card with trades today gives the change, the closes in the quote and the traders', () => {
	const card = { id: '1285', last: '679071873813', change24hPct: 0.00324, closes: ['679071873813', '679092060213'], traders24h: 2 }
	expect(cardFields(card, '2026-12-25T10:00:00.000Z', NOW)).toEqual({ change24h: 0.00324, spark: [6.79071873813e-7, 6.79092060213e-7], traders24h: 2 })
})

test('no trade in 24 h: no change (sprout says 0), and no sparkline without closes', () => {
	const card = { id: '1235', last: '1756300367308', change24hPct: 0, closes: [], traders24h: 0 }
	expect(cardFields(card, '2026-12-17T18:41:41.000Z', NOW)).toEqual({ traders24h: 0 })
	expect(cardFields(undefined, undefined, NOW)).toEqual({})
})

test('a trade within 24 h counts even when the card has no trader count', () => {
	const card = { id: '1', last: null, change24hPct: -0.5, closes: null, traders24h: null }
	expect(cardFields(card, '2026-12-25T11:59:00.000Z', NOW)).toEqual({ change24h: -0.5 })
})

test('the sparkline keeps the last 40 closes and drops what is not a number', () => {
	const closes = Array.from({ length: 50 }, (_, i) => String((i + 1) * 1e12))
	const spark = cardFields({ id: '1', last: null, change24hPct: null, closes: [...closes, 'x'] }, undefined, NOW).spark!
	expect(spark).toHaveLength(SPARK_POINTS)
	expect(spark[0]).toBe(11e-6)
	expect(spark.at(-1)).toBe(50e-6)
})

test('a recent trade: amounts in whole units, its USD value from the quote rate, its coin', () => {
	const t = {
		txHash: '0x18fcfb2f865aa8bd65a954e16d1052d10ebda71d7902d7851fd96bbaac996a89' as const,
		blockTime: '2026-12-24T12:00:00.000Z',
		trader: '0xff867e1f46c023dfc10267af765744ef7999f8f2',
		side: 'sell' as const,
		pairAmount: '9899999999999999',
		tokenAmount: '12345678901234567890120',
		launchId: '1285',
		quoteUsd: '5.332513549999999825',
	}
	const coin = { id: 'sprout:0x1333692eB905823df110762525c26f7489BB9300:10187', symbol: 'NINJA', name: 'Ninja' }
	const r = recentTradeOf(t, coin, { symbol: 'INJ', decimals: 18 })
	expect(r.time).toBe(Date.parse(t.blockTime) / 1000)
	expect(r.side).toBe('sell')
	expect(r.trader).toBe('0xff867E1F46c023DFc10267Af765744eF7999F8F2')
	expect(r.quoteAmount).toBe('0.009899999999999999')
	expect(r.tokenAmount).toBe('12345.67890123456789012')
	expect(r.quoteUsd).toBeCloseTo(0.009899999999999999 * 5.33251355, 12)
	expect(r.quoteSymbol).toBe('INJ')
	expect(r.coin).toBe(coin)
	expect(recentTradeOf({ ...t, quoteUsd: null }, coin, { symbol: 'INJ', decimals: 18 }).quoteUsd).toBeUndefined()
})

test('holders: share of the supply, and the curve, the pool and the creator tagged', () => {
	const supply = 10n ** 27n
	const creator = '0x37032b41fd2cb11a21a4aaf869c7fa6aea738a7a'
	expect(holderOf({ address: '0x1333692eb905823df110762525c26f7489bb9300', balance: '891976786572972472750983453', kind: 'launchpad' }, creator, supply)).toEqual({
		address: '0x1333692eB905823df110762525c26f7489BB9300',
		share: 0.89197678,
		amount: '891976786.572972472750983453',
		tag: 'curve',
	})
	expect(holderOf({ address: '0xb67dd13b30ed21310be170968301ef83827b1cad', balance: '1', kind: 'vault' }, creator, supply).tag).toBe('pool')
	expect(holderOf({ address: creator, balance: '29580599979246331734120121', kind: null }, creator, supply)).toMatchObject({ share: 0.02958059, tag: 'creator' })
	expect(holderOf({ address: '0x000000000000000000000000000000000000dEaD', balance: '5', kind: 'burn' }, creator, supply).tag).toBeUndefined()
})
