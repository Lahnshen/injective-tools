// The balance checker's reads: every pasted address's balance of each chosen token, as they come in. Kept at module level,
// so the page opened again shows the last table at once. Multicall first (fast), then the bank and CW20 reads, four
// at a time. A read that fails marks its balances 'failed'; Retry reads only those again.
import type { Hex } from 'viem'
import { INJ_DENOM, USDC_DENOM } from '../../injective/config'
import type { Token } from '../../tokens/types'
import { bankBalances, CALLS_PER_REQUEST, cw20Balance, evmBalances, methodOf, type CheckRow, type EvmCall, type Method } from './balances'

/** Requests in flight at once: Multicall's are big; the LCD's small. */
const EVM_AT_ONCE = 3
const LCD_AT_ONCE = 4
/** The table is redrawn this often while balances come in, not on every one. */
const DRAW_MS = 150

type Job = { row: CheckRow; denoms: string[] }

/** Runs `work` on each item, `limit` at a time, until done or aborted. */
async function eachLimit<T>(items: T[], limit: number, signal: AbortSignal, work: (item: T) => Promise<void>) {
	let next = 0
	const worker = async () => {
		while (next < items.length && !signal.aborted) await work(items[next++])
	}
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}

class BalanceCheck {
	/** What's in the form: the pasted text and the chosen tokens (denoms), kept with the table. */
	input = $state('')
	chosen = $state<string[]>([INJ_DENOM, USDC_DENOM])
	/** The rows, changed in place as balances come in; `version` says when to draw them again. */
	rows: CheckRow[] = []
	tokens = $state.raw<Token[]>([])
	version = $state(0)
	running = $state(false)
	/** Balances read (or failed), of `total`. */
	read = $state(0)
	total = $state(0)
	/** Why the tokens' kinds couldn't be looked up (nothing was read). */
	error = $state('')

	#abort?: AbortController
	#methods = new Map<string, Method>()
	#timer?: ReturnType<typeof setTimeout>

	/** Reads `tokens`' balances of `accounts` from the start. */
	async start(accounts: { text: string; injective: string; evm?: Hex }[], tokens: Token[]) {
		this.#abort?.abort()
		this.rows = accounts.map((a, i) => ({ n: i + 1, text: a.text, injective: a.injective, evm: a.evm, cells: {} }))
		this.tokens = tokens
		this.error = ''
		await this.#read(this.rows.map((row) => ({ row, denoms: tokens.map((t) => t.denom) })))
	}

	/** Reads again only the balances that failed. */
	async retry() {
		if (this.running) return
		const jobs = this.rows.flatMap((row) => {
			const denoms = this.tokens.map((t) => t.denom).filter((d) => row.cells[d] === 'failed' || (this.error && row.cells[d] === undefined))
			return denoms.length ? [{ row, denoms }] : []
		})
		this.error = ''
		if (jobs.length) await this.#read(jobs)
	}

	/** Balances that failed. */
	get failed(): number {
		void this.version
		let n = 0
		for (const row of this.rows) for (const t of this.tokens) if (row.cells[t.denom] === 'failed') n++
		return n
	}

	async #read(jobs: Job[]) {
		const abort = (this.#abort = new AbortController())
		const signal = abort.signal
		this.running = true
		this.read = 0
		this.total = jobs.reduce((n, j) => n + j.denoms.length, 0)
		for (const { row, denoms } of jobs) for (const d of denoms) row.cells[d] = undefined
		this.#draw(true)
		try {
			const methods = await this.#methodsOf(this.tokens)
			if (signal.aborted) return
			const evm: { row: CheckRow; denom: string; call: EvmCall }[] = []
			const bank: Job[] = []
			const cw20: { row: CheckRow; denom: string; contract: string }[] = []
			for (const { row, denoms } of jobs) {
				const viaBank: string[] = []
				for (const denom of denoms) {
					const method = methods.get(denom)!
					if (method.kind === 'cw20') cw20.push({ row, denom, contract: method.contract })
					// A 32-byte address has no EVM form: its INJ and paired tokens are in the bank as well.
					else if (method.kind !== 'bank' && row.evm) evm.push({ row, denom, call: { account: row.evm, method } })
					else viaBank.push(denom)
				}
				if (viaBank.length) bank.push({ row, denoms: viaBank })
			}

			const chunks = Array.from({ length: Math.ceil(evm.length / CALLS_PER_REQUEST) }, (_, i) => evm.slice(i * CALLS_PER_REQUEST, (i + 1) * CALLS_PER_REQUEST))
			await eachLimit(chunks, EVM_AT_ONCE, signal, async (chunk) => {
				const found = await evmBalances(
					chunk.map((c) => c.call),
					signal,
				).catch(() => chunk.map(() => undefined))
				chunk.forEach((c, i) => this.#set(c.row, c.denom, found[i] ?? 'failed', signal))
			})
			await eachLimit(bank, LCD_AT_ONCE, signal, async ({ row, denoms }) => {
				const found = await bankBalances(row.injective, signal).catch(() => undefined)
				for (const d of denoms) this.#set(row, d, found ? (found.get(d) ?? 0n) : 'failed', signal)
			})
			await eachLimit(cw20, LCD_AT_ONCE, signal, async ({ row, denom, contract }) => {
				this.#set(row, denom, await cw20Balance(contract, row.injective, signal).catch(() => 'failed' as const), signal)
			})
		} catch (err) {
			if (!signal.aborted) this.error = err instanceof Error ? err.message : String(err)
		} finally {
			if (!signal.aborted) {
				this.running = false
				this.#draw(true)
			}
		}
	}

	/** How each token's balances are read; looked up once per token. */
	async #methodsOf(tokens: Token[]): Promise<Map<string, Method>> {
		for (const t of tokens) if (!this.#methods.has(t.denom)) this.#methods.set(t.denom, await methodOf(t))
		return this.#methods
	}

	#set(row: CheckRow, denom: string, value: bigint | 'failed', signal: AbortSignal) {
		if (signal.aborted) return
		row.cells[denom] = value
		this.read++
		this.#draw()
	}

	/** Draws the table again: now, or within DRAW_MS. */
	#draw(now = false) {
		if (now) {
			clearTimeout(this.#timer)
			this.#timer = undefined
			this.version++
		} else {
			this.#timer ??= setTimeout(() => {
				this.#timer = undefined
				this.version++
			}, DRAW_MS)
		}
	}
}

export const balanceCheck = new BalanceCheck()
