// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, test } from 'bun:test'
import { CASES, MINT_BEFORE, STAKING_BEFORE } from './cases.test-data'
import { fakeEnv, proposal } from './fixtures.test-data'
import { plainKind, plainOf } from './plain'

// Dates in the text are in the reader's time zone.
process.env.TZ = 'UTC'

const env = fakeEnv([MINT_BEFORE, STAKING_BEFORE])
const rows = (p) => p.changes.map((c) => `${c.group ? `[${c.group}] ` : ''}${c.what}: ${c.from !== undefined ? `${c.from} → ` : ''}${c.to}`)

describe('one proposal of each family', () => {
	test('a market launch, in base units', async () => {
		const p = await plainOf(CASES.launch, env)
		expect(p.headline).toBe('Opened a market to trade NEXO for wBTC.')
		expect(rows(p)).toEqual(['Maker fee: 0.005% rebate', 'Taker fee: 0.05%', 'Smallest price step: 0.00000001 wBTC', 'Smallest amount step: 0.01 NEXO', 'Smallest order value: 0.000001 wBTC'])
		expect(p.topic).toBe('market')
		expect(p.complete).toBe(true)
	})

	test('a market update while open, compared with the market now', async () => {
		const p = await plainOf(CASES.update, env)
		expect(p.headline).toBe('Raises the most leverage on the perpetual market on LIT from 5x to 5.5x.')
		// The maintenance margin it sends is what the market has already: not a change.
		expect(rows(p)).toEqual(['Most leverage: 5x → 5.5x'])
		expect(p.facts).toEqual([{ label: 'Market', value: 'LIT/USDT PERP' }])
	})

	test('a settlement warns that positions are closed', async () => {
		const p = await plainOf(CASES.settle, env)
		expect(p.headline).toBe('Settles and closes the perpetual market on a Bitcoin ETF (ARKB).')
		expect(rows(p)).toEqual(['Trading: Ended; positions paid out at the market’s price at that moment'])
		expect(p.careful).toBe('Open positions are closed by force, whatever their owners want.')
	})

	test('a community pool spend sums its payments', async () => {
		const p = await plainOf(CASES.spend, env)
		expect(p.headline).toBe('Paid 5,652.615 INJ from the community pool to 2 accounts.')
		expect(p.facts[0]).toEqual({ label: 'Total', value: '5,652.615 INJ (about $29,800 today)' })
		expect(p.facts.slice(1).map((f) => f.value)).toEqual(['2,835.168 INJ', '2,817.447 INJ'])
		expect(p.careful).toBe('Funds leave the community pool.')
	})

	test('a software upgrade', async () => {
		const p = await plainOf(CASES.upgrade, env)
		expect(p.headline).toBe('Upgraded the chain’s software to v1.21.1 on Dec 14, 07:05.')
		expect(p.facts).toEqual([
			{ label: 'At block', value: '196,423,000' },
			{ label: 'When', value: 'Dec 14, 07:05' },
		])
	})

	test('a text proposal asks for an opinion', async () => {
		const p = await plainOf(CASES.text, env)
		expect(p.headline).toBe('Asks for the community’s opinion: Injective Frontier: Post-Quantum Testnet Launch.')
		expect(p.changes).toEqual([])
		expect(p.ifFails).toBe('Nothing changes: the vote is only a signal.')
	})

	test('a code upload', async () => {
		const p = await plainOf(CASES.storeCode, env)
		expect(p.headline).toBe('Uploaded new smart contract code.')
		expect(p.facts).toEqual([
			{ label: 'Code size', value: '150 KB' },
			{ label: 'Who can create contracts from it', value: 'Anyone' },
		])
		expect(p.ifFails).toBe('Nothing changes: no code is uploaded.')
	})

	test('module settings, compared with the last passed change of the same kind', async () => {
		const p = await plainOf(CASES.mint, env)
		expect(p.headline).toBe('Changed 2 INJ minting settings: highest yearly inflation and lowest yearly inflation.')
		expect(rows(p)).toEqual(['Highest yearly inflation: 9.25% → 8.875%', 'Lowest yearly inflation: 4.75% → 4.625%'])
	})

	test('module settings with nothing to compare with list the main ones and say so', async () => {
		const p = await plainOf({ ...CASES.mint, id: 400 }, env)
		expect(p.headline).toBe('Set all 6 INJ minting settings at once.')
		expect(p.meaning[0]).toBe('It wrote the whole set of INJ minting settings again; which of them changed isn’t known, so only the main ones are listed.')
		expect(rows(p)).toEqual(['Highest yearly inflation: 8.875%', 'Lowest yearly inflation: 4.625%', 'Target share of INJ staked: 60%'])
	})

	test('a legacy parameter change', async () => {
		const p = await plainOf(CASES.paramChange, env)
		expect(p.headline).toBe('Raised the number of validators from 50 to 60.')
		expect(rows(p)).toEqual(['Number of validators: 50 → 60'])
	})

	test('a price provider', async () => {
		const p = await plainOf(CASES.oracle, env)
		expect(p.headline).toBe('Let 1 account publish prices for the Merlin price provider.')
		expect(rows(p)).toEqual(['inj12pv3…fk9v: Can publish prices'])
	})

	test('IBC clients restored together', async () => {
		const p = await plainOf(CASES.ibc, env)
		expect(p.headline).toBe('Restored the stalled connections to sommelier-3 and kaiyo-1, so transfers can go through again.')
		expect(p.facts.map((f) => f.label)).toEqual(['Light client of sommelier-3', 'Light client of kaiyo-1'])
	})

	test('an ERC-20 token pair', async () => {
		const p = await plainOf(CASES.tokenPair, env)
		expect(p.headline).toBe('Made DRUGS usable as ERC-20 in Injective’s EVM.')
		expect(rows(p)).toEqual(['DRUGS: A new ERC-20 token'])
	})
})

describe('tense', () => {
	test('present while open, past once passed, "would have" when rejected or failed', async () => {
		const spend = CASES.spend
		expect((await plainOf({ ...spend, status: 'voting' }, env)).headline).toBe('Pays 5,652.615 INJ (about $29,800 today) from the community pool to 2 accounts.')
		expect((await plainOf(spend, env)).headline).toBe('Paid 5,652.615 INJ from the community pool to 2 accounts.')
		const rejected = await plainOf({ ...spend, status: 'rejected' }, env)
		expect(rejected.headline).toBe('Would have paid 5,652.615 INJ from the community pool to 2 accounts.')
		expect(rejected.ifFails).toBe('Nothing changed: the INJ stayed in the community pool.')
		const failed = await plainOf({ ...spend, status: 'failed' }, env)
		expect(failed.ifFails).toBe('It passed, but its changes couldn’t be applied, so nothing changed: the INJ stayed in the community pool.')
	})
})

describe('what it doesn’t know', () => {
	test('an unknown message falls back to its label and says it isn’t complete', async () => {
		const p = await plainOf(proposal(900, 'voting', [{ '@type': '/example.thing.v1.MsgDoThing', value: '1' }]), env)
		expect(p.complete).toBe(false)
		expect(p.headline.length).toBeGreaterThan(0)
		expect(p.headline).not.toContain('/example')
	})

	test('a known message next to an unknown one', async () => {
		const p = await plainOf(proposal(901, 'voting', [...CASES.tokenPair.messages, { '@type': '/example.thing.v1.MsgDoThing' }]), env)
		expect(p.complete).toBe(false)
		expect(p.headline).toStartWith('Makes DRUGS usable as ERC-20 in Injective’s EVM')
	})
})

describe('text from the proposal is only text', () => {
	test('markup stays as characters', async () => {
		const p = await plainOf({ ...CASES.text, title: '<img src=x onerror=alert(1)><b>Vote</b>' }, env)
		expect(p.headline).toBe('Asks for the community’s opinion: <img src=x onerror=alert(1)><b>Vote</b>.')
	})

	test('a very long title is cut', async () => {
		const p = await plainOf({ ...CASES.text, title: 'A'.repeat(10_000) }, env)
		expect(p.headline.length).toBeLessThan(160)
		expect(p.headline).toContain('…')
	})

	test('direction marks and control characters are dropped', async () => {
		const p = await plainOf({ ...CASES.text, title: 'Fund \u202Eevil\u202C the\u200B pool\u0007' }, env)
		expect(p.headline).toBe('Asks for the community’s opinion: Fund evil the pool.')
	})

	test('a hostile ticker in a launch', async () => {
		const launch = structuredClone(CASES.launch)
		launch.messages[0].content.ticker = `\u202E${'<script>'.repeat(2000)}`
		const p = await plainOf(launch, env)
		const market = p.facts.find((f) => f.label === 'Market').value
		expect(market.length).toBeLessThanOrEqual(61)
		expect(market).not.toContain('\u202E')
	})
})

describe('plainKind', () => {
	test('a short line for the list', () => {
		expect(plainKind(['/cosmos.upgrade.v1beta1.MsgSoftwareUpgrade']).topic).toBe('upgrade')
		expect(plainKind([]).topic).toBe('text')
		expect(plainKind(['/injective.exchange.v2.MsgBatchCommunityPoolSpend']).topic).toBe('money')
	})
})
