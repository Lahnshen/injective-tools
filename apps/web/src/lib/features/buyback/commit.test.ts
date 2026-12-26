// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
// A commit burns INJ, once: whatever fails on the way, it's never sent a second time while the first may still go through.
import { beforeEach, expect, mock, test } from 'bun:test'
import { compileModule } from 'svelte/compiler'

// bun doesn't know runes.
Bun.plugin({
	name: 'runes',
	setup(build) {
		build.onLoad({ filter: /commit\.svelte\.ts/ }, async ({ path }) => {
			const js = new Bun.Transpiler({ loader: 'ts' }).transformSync(await Bun.file(path).text())
			return { contents: compileModule(js, { filename: path, generate: 'client' }).js.code, loader: 'js' }
		})
	},
})

class UserRejected extends Error {}
class TxUnconfirmed extends Error {
	txHash = 'HASH'
}

const ME = 'inj1me'
const wallet = { kind: 'evm', injectiveAddress: ME }
/** What each step does this time: throws the error given, or passes. */
let fails
/** What was asked for, in order. */
let asked
const step = (name) => {
	asked.push(name)
	const err = fails[name]?.shift()
	if (err) throw err
}
let country

mock.module('$lib/api', () => ({ ApiError: class extends Error {} }))
mock.module('$lib/format', () => ({ fmtRaw: String }))
mock.module('$lib/injective/config', () => ({ INJ_DECIMALS: 18, txUrl: (hash) => hash }))
mock.module('$lib/injective/failure', () => ({ toastFailure: (what, err) => asked.push(`toast: ${what} ${err.constructor.name}`) }))
mock.module('$lib/injective/tx', () => ({ broadcast: async () => (step('commit'), { txHash: 'HASH' }), TxUnconfirmed, UserRejected }))
mock.module('$lib/stores/toasts.svelte', () => ({ toast: () => asked.push('toast') }))
mock.module('$lib/wallet/sign', () => ({ signEvmMessage: async () => (step('sign'), '0x'), signCosmosArbitrary: async () => ({ signature: '' }) }))
mock.module('$lib/wallet/wallet.svelte', () => ({ wallet }))
mock.module('./api', () => ({
	fetchRestrictedCountries: async () => ['US'],
	startSignIn: async () => ({ message: 'Sign in' }),
	requestTicket: async () => (step('ticket'), { txId: 'T1' }),
}))
mock.module('./state.svelte', () => ({ committed: () => asked.push('committed') }))
mock.module('./join-msgs', () => ({ joinMsg: () => ({}) }))
globalThis.fetch = async () => ({ ok: true, json: async () => ({ country }) })

const { CommitFlow } = await import('./commit.svelte')
const start = async () => {
	const flow = new CommitFlow(ME, 12, 5n)
	await flow.run()
	return flow
}

beforeEach(() => {
	wallet.injectiveAddress = ME
	country = 'TH'
	fails = {}
	asked = []
})

test('signs in, gets a ticket and commits', async () => {
	const flow = await start()
	expect(asked).toEqual(['sign', 'ticket', 'commit', 'committed'])
	expect(flow.txHash).toBe('HASH')
	await flow.run()
	expect(asked.filter((a) => a === 'commit')).toHaveLength(1)
})

test('one that was sent and may still go through is not sent again', async () => {
	fails.commit = [new TxUnconfirmed()]
	const flow = await start()
	expect(flow).toMatchObject({ final: true, unconfirmed: 'HASH', txHash: '' })
	await flow.run()
	expect(asked).toEqual(['sign', 'ticket', 'commit'])
})

test('Retry after a refused signature or commit gets a new ticket', async () => {
	fails = { sign: [new UserRejected()], commit: [new Error('Not enough INJ.')] }
	const flow = await start()
	expect(flow).toMatchObject({ final: false, error: 'You cancelled the signature in your wallet.' })
	await flow.run()
	expect(flow.error).toBe('Not enough INJ.')
	await flow.run()
	expect(flow.txHash).toBe('HASH')
	expect(asked).toEqual(['sign', 'sign', 'ticket', 'commit', 'sign', 'ticket', 'commit', 'committed'])
})

test('a refused region ends it before the wallet is asked', async () => {
	country = 'US'
	const flow = await start()
	expect(flow.final).toBe(true)
	expect(asked).toEqual([])
})

test('a region that can’t be told is no pass', async () => {
	country = undefined
	const flow = await start()
	expect(flow).toMatchObject({ final: false, error: 'Couldn’t check your region. Try again.' })
	expect(asked).toEqual([])
})

test('closing it, or another account, stops it before the next step', async () => {
	const closed = new CommitFlow(ME, 12, 5n)
	const run = closed.run()
	closed.close()
	await run
	const other = new CommitFlow(ME, 12, 5n)
	wallet.injectiveAddress = 'inj1other'
	await other.run()
	expect(other.error).toContain('switched accounts')
	expect(asked).toEqual([])
})
