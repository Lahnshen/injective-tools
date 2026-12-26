// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
// The send itself, against a pretend chain: whatever fails (the wallet, the connection, the page), everyone is paid once.
import { beforeEach, describe, expect, mock, test } from 'bun:test'
import { compileModule } from 'svelte/compiler'

// bun doesn't know runes.
Bun.plugin({
	name: 'runes',
	setup(build) {
		build.onLoad({ filter: /send\.svelte\.ts/ }, async ({ path }) => {
			const js = new Bun.Transpiler({ loader: 'ts' }).transformSync(await Bun.file(path.split('?')[0]).text())
			return { contents: compileModule(js, { filename: path, generate: 'client' }).js.code, loader: 'js' }
		})
	},
})

class UserRejected extends Error {}
class ChainError extends Error {}
class TooMuchGas extends ChainError {}
class TxUnconfirmed extends ChainError {
	constructor(tx) {
		super('Not confirmed yet.')
		Object.assign(this, tx)
	}
}

const ME = 'inj1me'
const MAINNET = { id: 'mainnet', lcd: 'main' }
const TESTNET = { id: 'testnet', lcd: 'test' }
const wallet = { injectiveAddress: ME }
const network = { net: MAINNET, refresh: async () => {} }

/** The pretend chain: its height, the transactions in blocks, and what happens to the next ones sent (in order). */
let chain
const paid = () => [...chain.txs.values()].filter((tx) => tx.code === 0).flatMap((tx) => tx.lines)

async function broadcast(msgs, { onsigned, net, timeoutBlocks }) {
	const lines = msgs.flat()
	chain.asked.push(lines)
	chain.nets.add(net.id)
	const fate = chain.fates.shift() ?? 'ok'
	if (fate === 'rejected') throw new UserRejected()
	if (fate === 'refused') throw new ChainError('Not enough balance for this amount plus the gas fee.')
	if (fate === 'too much') throw new TooMuchGas('This is more than one transaction can hold.')
	const tx = { txHash: `HASH${chain.asked.length}`, timeoutHeight: chain.height + timeoutBlocks }
	onsigned(tx)
	// What a reload would find now.
	chain.journals.push(JSON.parse(store.get('multisend') ?? 'null'))
	if (fate === 'never') await new Promise(() => {})
	const included = { code: fate === 'reverted' ? 5 : 0, raw_log: fate === 'reverted' ? 'out of gas' : '', lines }
	if (fate === 'late') chain.pending.push([chain.height + 3, tx.txHash, included])
	else if (fate !== 'lost') chain.txs.set(tx.txHash, included)
	if (fate !== 'ok') throw new TxUnconfirmed(tx)
	return { txHash: tx.txHash }
}

async function lcd(path, _init, node) {
	chain.nets.add(node === 'test' ? 'testnet' : 'mainnet')
	if (chain.offline-- > 0) throw new TypeError('Failed to fetch')
	if (path.endsWith('/blocks/latest')) {
		const height = chain.height
		chain.height += chain.step
		for (const [at, hash, tx] of chain.pending) if (chain.height >= at) chain.txs.set(hash, tx)
		return { block: { header: { height: String(height) } } }
	}
	const hash = path.split('/').pop()
	const tx = chain.txs.get(hash)
	if (!tx) throw new Error(`tx not found: ${hash}`)
	return { tx_response: tx }
}

mock.module('$lib/injective/config', () => ({ INJ_DENOM: 'inj', MAINNET, TESTNET }))
mock.module('$lib/injective/rpc', () => ({ lcd }))
mock.module('$lib/injective/tx', () => ({
	broadcast,
	estimateFee: async (msgs) => {
		const lines = msgs.flat()
		chain.simulated.push(lines)
		if (lines.some((line) => chain.unpayable.has(line))) throw new Error('inj1bad is not allowed to receive funds.')
		return { used: lines.length * chain.gasEach, gas: 1, fee: 1_000n }
	},
	readableTxError: (raw) => `Readable: ${raw}`,
	ChainError,
	TooMuchGas,
	TxUnconfirmed,
	UserRejected,
}))
mock.module('$lib/wallet/wallet.svelte', () => ({ wallet }))
mock.module('./network.svelte', () => ({ network }))
// A batch's "messages" are the lines it pays.
mock.module('./msgs', () => ({ multiSendMsg: (_, list) => list.map((r) => r.line), cw20TransferMsgs: (_, list) => list.map((r) => r.line) }))

const store = new Map()
globalThis.localStorage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => void store.set(key, value), removeItem: (key) => void store.delete(key) }
const locks = new Set()
const request = async (name, _options, fn) => {
	if (locks.has(name)) return fn(null)
	locks.add(name)
	try {
		return await fn({ name })
	} finally {
		locks.delete(name)
	}
}
Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true })
// The waits between questions pass at once.
const { setTimeout: later } = globalThis
globalThis.setTimeout = (fn, _ms, ...rest) => later(fn, 0, ...rest)

let visits = 0
/** The page as a new visit (or another tab) loads it. */
const visit = async () => (await import(`./send.svelte.ts?visit=${++visits}`)) as typeof import('./send.svelte')

/** Batches of two recipients each, lines 1…n. */
const batches = (count) =>
	Array.from({ length: count }, (_, i) => ({ index: i, kind: 'bank', recipients: [1, 2].map((n) => ({ line: i * 2 + n, address: `inj1r${i * 2 + n}`, denom: 'inj', amount: 7n })) }))
const statuses = ({ sending }) => sending.states.map((s) => s.status)
const recipients = (count) => Array.from({ length: count }, (_, i) => ({ line: i + 1, address: `inj1r${i + 1}`, denom: 'inj', amount: 7n }))
/** One batch of so many recipients, lines 1…n. */
const batchOf = (count) => [{ index: 0, kind: 'bank', recipients: recipients(count) }]
const lines = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
const sorted = (list) => list.toSorted((a, b) => a - b)

beforeEach(() => {
	store.clear()
	locks.clear()
	wallet.injectiveAddress = ME
	network.net = MAINNET
	chain = { height: 1_000, step: 1, txs: new Map(), pending: [], fates: [], asked: [], simulated: [], journals: [], nets: new Set(), unpayable: new Set(), gasEach: 30_000, offline: 0 }
})

describe('the plan', () => {
	const sizes = ({ batches }) => batches.map((b) => b.recipients.length)

	test('one transaction when the chain takes it', async () => {
		const page = await visit()
		const plan = await page.planSend(recipients(1_064), '')
		expect(sizes(plan)).toEqual([1_064])
		expect(plan.fee).toBe(1_000n)
		expect(chain.simulated).toHaveLength(1)
	})

	test('recipients that take more gas than the least: as few as they fit in, everyone once', async () => {
		chain.gasEach = 60_000 // 2,000 of them take 120M, and one transaction holds 72M
		const page = await visit()
		const plan = await page.planSend(recipients(2_000), '')
		expect(sizes(plan)).toEqual([1_176, 824])
		expect(plan.batches.map((b) => b.index)).toEqual([0, 1])
		expect(plan.batches.flatMap((b) => b.recipients.map((r) => r.line))).toEqual(lines(1, 2_000))
		expect(plan.fee).toBe(2_000n)
	})

	test('the chain\'s refusal is thrown', async () => {
		chain.unpayable.add(3)
		const page = await visit()
		expect(page.planSend(recipients(5), '')).rejects.toThrow('inj1bad is not allowed to receive funds.')
	})

	test('stops when the list changed', async () => {
		const page = await visit()
		const stop = new AbortController()
		const plan = page.planSend(recipients(5), '', stop.signal)
		stop.abort()
		expect(plan).rejects.toThrow('aborted')
	})
})

describe('a send', () => {
	test('goes through every transaction, once each and in order', async () => {
		const page = await visit()
		await page.sending.start(batches(3), 'hi')
		expect(page.sending.done).toBe(true)
		expect(chain.asked).toEqual([[1, 2], [3, 4], [5, 6]])
		expect(paid()).toEqual([1, 2, 3, 4, 5, 6])
		// Those that waited were all tried before the first went out.
		expect(chain.simulated).toEqual([[3, 4], [5, 6]])
		// A second press does nothing.
		await page.sending.start(batches(3), '')
		await page.sending.resume()
		expect(chain.asked).toHaveLength(3)
	})

	test('a recipient that can\'t be paid stops it before anything goes out', async () => {
		chain.unpayable.add(6)
		const page = await visit()
		await page.sending.start(batches(3), '')
		expect(chain.asked).toEqual([])
		expect(statuses(page)).toEqual(['pending', 'pending', 'failed'])
		expect(page.sending.states[2].error).toBe('inj1bad is not allowed to receive funds.')
		chain.unpayable.clear()
		await page.sending.resume()
		expect(paid()).toEqual([1, 2, 3, 4, 5, 6])
	})

	test('rejected in the wallet: stops there, and goes on from there', async () => {
		chain.fates = ['ok', 'rejected']
		const page = await visit()
		await page.sending.start(batches(3), '')
		expect(statuses(page)).toEqual(['done', 'failed', 'pending'])
		expect(page.sending.states[1].error).toBe('Rejected in the wallet.')
		await page.sending.resume()
		expect(page.sending.done).toBe(true)
		expect(paid()).toEqual([1, 2, 3, 4, 5, 6])
	})

	test('only from the account that started it', async () => {
		chain.fates = ['rejected']
		const page = await visit()
		await page.sending.start(batches(1), '')
		wallet.injectiveAddress = 'inj1someoneelse'
		await page.sending.resume()
		expect(page.sending.states[0].error).toContain('again to go on')
		expect(chain.asked).toHaveLength(1)
	})

	test('on testnet, everything goes to testnet', async () => {
		network.net = TESTNET
		chain.fates = ['late']
		const page = await visit()
		await page.sending.start(batches(2), '')
		expect(page.sending.done).toBe(true)
		expect([...chain.nets]).toEqual(['testnet'])
	})
})

describe('a transaction too long for the wallet or the chain', () => {
	test('goes out as two, everyone paid once', async () => {
		chain.fates = ['rejected']
		const page = await visit()
		await page.sending.start(batchOf(151), '')
		expect(page.sending.states[0]).toMatchObject({ status: 'failed', long: true })
		await page.sending.split(0)
		expect(page.sending.done).toBe(true)
		expect(chain.asked.map((a) => a.length)).toEqual([151, 76, 75])
		expect(paid()).toEqual(lines(1, 151))
	})

	test('and as three when half of it is still too long', async () => {
		chain.fates = ['rejected', 'too much']
		const page = await visit()
		await page.sending.start(batchOf(200), '')
		await page.sending.split(0)
		expect(statuses(page)).toEqual(['failed', 'pending'])
		expect(page.sending.states[0].long).toBe(true)
		await page.sending.split(0)
		expect(page.sending.batches.map((b) => [b.index, b.recipients.length])).toEqual([[0, 50], [1, 50], [2, 100]])
		expect(paid()).toEqual(lines(1, 200))
	})

	test('isn\'t why a short one was rejected, nor one the chain refused', async () => {
		for (const [fate, count] of [['rejected', 99], ['refused', 500]] as const) {
			store.clear()
			chain.fates = [fate]
			const page = await visit()
			await page.sending.start(batchOf(count), '')
			expect(page.sending.states[0]).toMatchObject({ status: 'failed', long: false })
		}
	})

	test('a reload in between keeps the two', async () => {
		chain.fates = ['rejected', 'rejected']
		const first = await visit()
		await first.sending.start(batchOf(150), '')
		await first.sending.split(0)
		const page = await visit()
		expect(statuses(page)).toEqual(['failed', 'pending'])
		await page.sending.resume()
		expect(paid()).toEqual(lines(1, 150))
	})

	test('another tab split and sent it meanwhile: nothing goes out again', async () => {
		chain.fates = ['rejected']
		const one = await visit()
		await one.sending.start(batchOf(150), '')
		const two = await visit()
		await one.sending.split(0)
		await two.sending.split(0)
		expect(two.sending.done).toBe(true)
		expect(sorted(paid())).toEqual(lines(1, 150))
	})
})

describe('no answer after sending', () => {
	test('it got in all the same: found, and not sent again', async () => {
		for (const fate of ['dropped', 'late']) {
			chain.fates = [fate]
			chain.offline = 2 // no connection for a while
			chain.asked = []
			chain.txs.clear()
			store.clear()
			const page = await visit()
			await page.sending.start(batches(2), '')
			expect(page.sending.done).toBe(true)
			expect(chain.asked).toEqual([[1, 2], [3, 4]])
			expect(paid()).toEqual([1, 2, 3, 4])
		}
	})

	test('it never got in: known only once it can\'t any more, and then sent again when asked', async () => {
		chain.fates = ['lost']
		chain.step = 50
		const page = await visit()
		await page.sending.start(batches(2), '')
		expect(statuses(page)).toEqual(['failed', 'pending'])
		expect(chain.height).toBeGreaterThan(1_520) // sent at 1,000, valid for 500 blocks, 20 more for nodes that lag
		expect(chain.asked).toEqual([[1, 2]])
		await page.sending.resume()
		expect(paid()).toEqual([1, 2, 3, 4])
	})

	test('it got in and failed: nobody was paid, and the reason shows', async () => {
		chain.fates = ['reverted']
		const page = await visit()
		await page.sending.start(batches(1), '')
		expect(page.sending.states[0]).toMatchObject({ status: 'failed', error: 'Readable: out of gas' })
		await page.sending.resume()
		expect(paid()).toEqual([1, 2])
	})
})

describe('the page reloads', () => {
	test('after a transaction was sent: it\'s looked up, the rest goes on, nobody is paid twice', async () => {
		chain.fates = ['ok', 'never']
		const first = await visit()
		first.draft.rows = [1, 2, 3, 4, 5, 6].map((n) => ({ id: n, address: `inj1r${n}`, amount: '7' }))
		void first.sending.start(batches(3), 'march')
		while (chain.asked.length < 2) await new Promise((resolve) => later(resolve, 1))
		// The hash was written down before it went out.
		expect(chain.journals[1].states[1]).toEqual({ status: 'sending', txHash: 'HASH2', timeoutHeight: 1_500 })
		chain.txs.set('HASH2', { code: 0, raw_log: '', lines: [3, 4] })
		locks.clear() // the tab is gone, and its lock with it

		const page = await visit()
		expect(statuses(page)).toEqual(['done', 'unconfirmed', 'pending'])
		expect(page.sending.memo).toBe('march')
		expect(page.draft.rows.map((r) => r.address)).toEqual([1, 2, 3, 4, 5, 6].map((n) => `inj1r${n}`))
		expect(page.sending.batches[0].recipients[0].amount).toBe(7n)
		await page.sending.resume()
		expect(page.sending.done).toBe(true)
		expect(chain.asked).toEqual([[1, 2], [3, 4], [5, 6]])
		expect(paid().sort()).toEqual([1, 2, 3, 4, 5, 6])
	})

	test('before the wallet signed: that transaction is asked for again', async () => {
		const page = await visit()
		chain.fates = ['rejected']
		await page.sending.start(batches(2), '')
		const saved = JSON.parse(store.get('multisend'))
		saved.states[0] = { status: 'sending' }
		store.set('multisend', JSON.stringify(saved))
		const again = await visit()
		expect(statuses(again)).toEqual(['pending', 'pending'])
		await again.sending.resume()
		expect(paid()).toEqual([1, 2, 3, 4])
	})
})

describe('starting over', () => {
	test('says who was paid, an unconfirmed transaction settled first', async () => {
		chain.fates = ['ok', 'never']
		const first = await visit()
		void first.sending.start(batches(3), '')
		while (chain.asked.length < 2) await new Promise((resolve) => later(resolve, 1))
		chain.txs.set('HASH2', { code: 0, raw_log: '', lines: [3, 4] })
		locks.clear()
		const page = await visit()
		expect([...(await page.sending.stop())]).toEqual([1, 2, 3, 4])
		expect(page.sending.started).toBe(false)
		expect(store.has('multisend')).toBe(false)
	})
})

describe('two tabs', () => {
	test('one sends at a time, and the other takes over what was done', async () => {
		chain.fates = ['rejected']
		const one = await visit()
		await one.sending.start(batches(2), '')
		const two = await visit()

		// Another tab at work: nothing happens here.
		locks.add('multisend')
		await two.sending.resume()
		expect(two.sending.notice).toBe('This send is running in another tab.')
		locks.clear()

		await one.sending.resume()
		expect(paid()).toEqual([1, 2, 3, 4])
		// The second tab still shows it unfinished; going on there pays nobody again.
		await two.sending.resume()
		expect(two.sending.done).toBe(true)
		expect(chain.asked).toHaveLength(3)

		one.sending.reset()
		await two.sending.resume()
		expect(chain.asked).toHaveLength(3)
	})

	test('a new send doesn\'t start over one that isn\'t finished', async () => {
		const other = await visit()
		chain.fates = ['rejected']
		const one = await visit()
		await one.sending.start(batches(1), '')
		await other.sending.start(batches(2), '')
		expect(other.sending.started).toBe(false)
		expect(other.sending.notice).toContain('isn’t finished')
	})
})
