// The multisend page's state, kept at module level so the list being written and a send in progress survive leaving
// the page and coming back (to get more of a token, say): the draft (the table and the choices) and the sending (the
// batches and how each one went).
//
// Nobody is paid twice, whatever fails:
//   · a transaction's hash is written down (journal.ts) before it's sent, so a reload or crash never loses it;
//   · one whose fate isn't known (no answer from the network) is looked up until it's in a block or can't get into one
//     any more, and nothing else goes out before that;
//   · one tab sends at a time.
import { INJ_DENOM, MAINNET, TESTNET, type Net } from '$lib/injective/config'
import { fateOf } from '$lib/injective/settle'
import { broadcast, ChainError, estimateFee, readableTxError, TooMuchGas, TxUnconfirmed, UserRejected } from '$lib/injective/tx'
import { wallet } from '$lib/wallet/wallet.svelte'
import { short } from '$lib/format'
import { clearJournal, readJournal, writeJournal, type Journal } from './journal'
import { network } from './network.svelte'
import { EVM_MESSAGE, payments, planBatches, roughGas, TX_GAS } from './plan'
import { newRow } from './rows'
import type { Batch, BatchState, Recipient, Row } from './types'

/** What the user typed and chose. */
class Draft {
	/** The table. Raw: replaced as a whole on each edit (rows are never changed in place), so 10,000 rows stay cheap. */
	rows = $state.raw<Row[]>([newRow()])
	mode = $state<'list' | 'same'>('list')
	/** The main token: the token of rows without one of their own. */
	denom = $state(INJ_DENOM)
	/** 'same' mode's amount for every row, in human units of `denom`. */
	sameAmount = $state('')
	memo = $state('')
}

export const draft = new Draft()

export const MEMO_MAX = 256

/** Blocks a batch's transaction stays valid for: about 5 minutes to read a long list in the wallet and sign it. */
const SIGN_BLOCKS = 500
/** Batches simulated at once before a send starts. */
const CHECKS_AT_ONCE = 4
/** From this many recipients on, a wallet that doesn't sign may be one that can't take so long a message. */
const LONG = 100

const reasonOf = (err: unknown) => (err instanceof Error ? err.message : String(err))

/** How long a message the connected wallet can take: EVM wallets sign text (EIP-712), the others the transaction itself. */
const chars = () => (wallet.kind === 'evm' ? EVM_MESSAGE : Infinity)

/** The transactions `recipients` take at least, without asking the chain (planSend does). */
export const roughPlan = (recipients: Recipient[]) => planBatches(recipients, { chars: chars() })

/** A batch's messages: one MsgMultiSend for bank tokens, a transfer per recipient for CW20s. sdk-ts loads here, on use. */
async function batchMsgs(sender: string, batch: Batch) {
	const { cw20TransferMsgs, multiSendMsg } = await import('./msgs')
	return batch.kind === 'bank' ? [multiSendMsg(sender, batch.recipients)] : cw20TransferMsgs(sender, batch.recipients)
}

/**
 * The transactions that pay `recipients`, as few as the chain and the wallet take, and their fee in all (INJ base units).
 * Each one is simulated from the connected account, so they're known to go through. Throws the chain's refusal, readable.
 */
export async function planSend(recipients: Recipient[], memo: string, signal?: AbortSignal): Promise<{ batches: Batch[]; fee: bigint }> {
	const sender = wallet.injectiveAddress
	if (!sender || !recipients.length) throw new Error('Nothing to send.')
	const batches: Batch[] = []
	let fee = 0n
	let left = recipients
	let scale = 1
	while (left.length) {
		const next = planBatches(left, { scale, chars: chars() })[0]!
		const cost = await estimateFee(await batchMsgs(sender, next), { memo, net: network.net })
		signal?.throwIfAborted()
		if (cost.used > TX_GAS && payments(next.recipients).length > 1) {
			// These take more gas than the least: from here on, as much as they did.
			scale = (cost.used / roughGas(next.recipients)) * 1.02
			continue
		}
		batches.push({ ...next, index: batches.length })
		fee += cost.fee
		const planned = new Set(next.recipients)
		left = left.filter((r) => !planned.has(r))
	}
	return { batches, fee }
}

/** Runs `fn` unless another tab is sending; false when one is. */
async function alone(fn: () => Promise<void>): Promise<boolean> {
	// Only https and localhost pages have Web Locks. Elsewhere the journal still tells the tabs' sends apart.
	if (!navigator.locks) return fn().then(() => true)
	return navigator.locks.request('multisend', { ifAvailable: true }, async (lock) => {
		if (!lock) return false
		await fn()
		return true
	})
}

class Sending {
	/** The transactions, fixed when the send starts. */
	batches = $state.raw<Batch[]>([])
	states = $state<BatchState[]>([])
	/** 'checking': simulating the batches that wait. 'sending': going through them, one after another. */
	phase = $state<'idle' | 'checking' | 'sending'>('idle')
	/** Why nothing was done, when it's no batch's fault: another tab is sending. */
	notice = $state('')
	/** The account, memo and network of this send: the same for every batch. */
	from = $state('')
	memo = ''
	net = $state.raw<Net>(MAINNET)
	#id = ''
	/** The browser keeps this send's journal: a reload or a closed tab doesn't lose it. */
	saved = $state(false)

	running = $derived(this.phase !== 'idle')
	started = $derived(this.batches.length > 0)
	done = $derived(this.started && this.states.every((s) => s.status === 'done'))
	/** Batches not sent yet: leaving the page now would leave them unsent. */
	remaining = $derived(this.started && !this.done)

	/** Starts sending `batches` from the connected account, one transaction after another. */
	async start(batches: Batch[], memo: string): Promise<void> {
		if (this.running || this.started || !wallet.injectiveAddress || !batches.length) return
		const other = readJournal()
		if (other && !other.states.every((s) => s.status === 'done')) {
			this.notice = 'Another multisend isn’t finished. Reload the page to see it.'
			return
		}
		this.batches = batches
		this.states = batches.map(() => ({ status: 'pending' }))
		this.from = wallet.injectiveAddress
		this.memo = memo
		this.net = network.net
		this.#id = `${Date.now()}-${Math.random().toString(36).slice(2)}`
		this.#save()
		await this.#exclusively(() => this.#run())
	}

	/** Goes on where it stopped; batches already sent are never sent again. */
	async resume(): Promise<void> {
		if (!this.running && this.remaining) await this.#exclusively(() => this.#run())
	}

	/** Makes two transactions of batch `i`, which failed (so nobody in it was paid), and goes on. */
	async split(i: number): Promise<void> {
		const batch = this.batches[i]
		const paid = payments(batch?.recipients ?? [])
		if (this.running || this.states[i]?.status !== 'failed' || !batch || paid.length < 2) return
		await this.#exclusively(async () => {
			// Another tab may have gone further in the meantime.
			if (this.states[i]?.status !== 'failed' || this.batches[i]?.recipients.length !== batch.recipients.length) return
			const half = Math.ceil(paid.length / 2)
			const parts = [paid.slice(0, half), paid.slice(half)].map((rows) => ({ ...batch, recipients: rows.flat() }))
			this.batches = this.batches.toSpliced(i, 1, ...parts).map((b, index) => ({ ...b, index }))
			this.states = $state.snapshot(this.states).toSpliced(i, 1, { status: 'pending' }, { status: 'pending' })
			this.#save()
			await this.#run()
		})
	}

	/** Ends this send, once what's still open is settled. Resolves to the lines paid, or undefined when it couldn't. */
	async stop(): Promise<Set<number> | undefined> {
		if (this.running || !this.started) return
		let paid: Set<number> | undefined
		await this.#exclusively(async () => {
			await this.#settleAll()
			paid = new Set(this.batches.flatMap((b, i) => (this.states[i]!.status === 'done' ? b.recipients.map((r) => r.line) : [])))
		})
		if (paid) this.reset()
		return paid
	}

	/** Forgets this send. */
	reset() {
		if (this.running) return
		// By now the journal may be another tab's.
		if (readJournal()?.id === this.#id) clearJournal()
		this.batches = []
		this.states = []
		this.from = this.memo = this.notice = this.#id = ''
		this.saved = false
	}

	/** Brings back the send this browser was in the middle of (or the last finished one), and its table. */
	restore() {
		const saved = readJournal()
		if (!saved) return
		this.batches = saved.batches
		this.states = saved.states.map(afterReload)
		this.from = saved.from
		this.memo = saved.memo
		this.net = network.net = saved.net === 'testnet' ? TESTNET : MAINNET
		this.#id = saved.id
		this.saved = true
		Object.assign(draft, { ...saved.draft, rows: saved.draft.rows.map(newRow), memo: saved.memo })
	}

	#save() {
		const { mode, denom, sameAmount } = draft
		const rows = draft.rows.map(({ id: _, ...row }) => row)
		const journal: Journal = { id: this.#id, net: this.net.id, from: this.from, memo: this.memo, draft: { rows, mode, denom, sameAmount }, batches: this.batches, states: $state.snapshot(this.states) }
		this.saved = writeJournal(journal)
		// An older copy would later pass for where this send is.
		if (!this.saved) clearJournal()
	}

	#set(i: number, state: BatchState) {
		this.states[i] = state
		this.#save()
	}

	/** Runs `fn` as the only tab sending, from where the journal says this send is: another tab may have gone on with it. */
	async #exclusively(fn: () => Promise<void>) {
		this.phase = 'sending'
		this.notice = ''
		try {
			const ran = await alone(async () => {
				if (this.saved) {
					const saved = readJournal()
					if (saved?.id !== this.#id) {
						this.notice = 'This send was finished or cleared in another tab. Reload the page.'
						return
					}
					this.batches = saved.batches
					this.states = saved.states.map(afterReload)
				}
				await fn()
			})
			if (!ran) this.notice = 'This send is running in another tab.'
		} finally {
			this.phase = 'idle'
		}
	}

	async #run() {
		await this.#settleAll()
		if (!(await this.#check())) return
		for (let i = 0; i < this.batches.length; i++) if (this.states[i]!.status !== 'done' && !(await this.#send(i))) return
	}

	/**
	 * Simulates every batch that waits behind the next one, so a recipient that can't be paid stops the send before
	 * anything more goes out rather than halfway. (The next one is simulated as it's signed.) False when one is refused.
	 */
	async #check(): Promise<boolean> {
		if (wallet.injectiveAddress !== this.from) return true // #send says so
		const waiting = this.batches.map((_, i) => i).filter((i) => this.states[i]!.status !== 'done').slice(1)
		if (!waiting.length) return true
		this.phase = 'checking'
		let ok = true
		for (let at = 0; ok && at < waiting.length; at += CHECKS_AT_ONCE)
			await Promise.all(
				waiting.slice(at, at + CHECKS_AT_ONCE).map(async (i) => {
					try {
						await estimateFee(await batchMsgs(this.from, this.batches[i]!), { memo: this.memo, net: this.net })
						if (this.states[i]!.status === 'failed') this.#set(i, { status: 'pending' })
					} catch (err) {
						ok = false
						this.#set(i, { status: 'failed', error: reasonOf(err) })
					}
				}),
			)
		this.phase = 'sending'
		return ok
	}

	/** Sends batch `i`; false when it failed (the run stops there). */
	async #send(i: number): Promise<boolean> {
		if (wallet.injectiveAddress !== this.from) {
			this.#set(i, { status: 'failed', error: `Connect ${short(this.from, 8, 6)} again to go on.` })
			return false
		}
		this.#set(i, { status: 'sending' })
		try {
			const { txHash } = await broadcast(await batchMsgs(this.from, this.batches[i]!), {
				memo: this.memo,
				net: this.net,
				timeoutBlocks: SIGN_BLOCKS,
				onsigned: (tx) => this.#set(i, { status: 'sending', ...tx }),
			})
			this.#set(i, { status: 'done', txHash })
		} catch (err) {
			if (err instanceof TxUnconfirmed) {
				this.#set(i, { status: 'unconfirmed', txHash: err.txHash, timeoutHeight: err.timeoutHeight })
				await this.#settle(i)
			} else {
				const unsigned = !(err instanceof ChainError) && this.batches[i]!.recipients.length >= LONG
				this.#set(i, { status: 'failed', error: err instanceof UserRejected ? 'Rejected in the wallet.' : reasonOf(err), long: err instanceof TooMuchGas || unsigned })
			}
		}
		void network.refresh()
		return this.states[i]!.status === 'done'
	}

	async #settleAll() {
		for (let i = 0; i < this.batches.length; i++) if (this.states[i]!.status === 'unconfirmed') await this.#settle(i)
	}

	/** Finds out what became of batch `i`'s transaction, however long that takes: it's sent again only if it never got in. */
	async #settle(i: number) {
		const { txHash, timeoutHeight } = this.states[i]!
		const fate = await fateOf({ txHash: txHash!, timeoutHeight: timeoutHeight! }, this.net.lcd)
		if (!fate) return
		if (fate === 'never') this.#set(i, { status: 'failed', error: 'It didn’t get into a block, so nobody in it was paid. Send it again.' })
		else this.#set(i, fate.code === 0 ? { status: 'done', txHash } : { status: 'failed', txHash, error: readableTxError(fate.raw) })
	}
}

/** A state as another visit (or tab) finds it: what was being sent then is unconfirmed once it was signed, else unsent. */
const afterReload = (s: BatchState): BatchState => (s.status !== 'sending' ? s : s.txHash ? { ...s, status: 'unconfirmed' } : { status: 'pending' })

export const sending = new Sending()
sending.restore()
