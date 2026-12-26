// The move itself: every transaction of the plan checked before the first is signed, then sent one after the other.
//
// Checking simulates each Cosmos transaction (estimateFee). One that needs more gas than a transaction may hold is split
// (TooMuchGas); one the chain refuses is narrowed down, by halving, to the coins or NFTs it refuses (a paused or
// restricted token), which are left out and named. EVM transactions are run as an eth_call first, and the NFTs of one
// that the collection refuses are found the same way. A node that gives no verdict fails the check as a whole: it can be
// tried again, and nothing is left out for it.
//
// Sending stops at a rejected signature or a failure, and nothing is lost: "Go on" plans again from what the wallet holds
// then. A transaction that was sent and isn't confirmed is looked up until its fate is known (fateOf): it's never sent
// twice. INJ goes last, its amount taken from the balance read just before, less that transaction's fee.
import type { Hex } from 'viem'
import { noteTransfer } from '$lib/features/nfts/api'
import { simulateEvm, TransferRefused } from '$lib/features/nfts/transfer'
import { MAINNET, INJ_DENOM } from '$lib/injective/config'
import { fateOf } from '$lib/injective/settle'
import { broadcast, ChainError, estimateFee, readableTxError, sendEvmTx, TooMuchGas, TxUnconfirmed, UserRejected, type SignedTx } from '$lib/injective/tx'
import { balanceOf, refreshBalances } from '$lib/stores/balances.svelte'
import { tokenOf } from '$lib/tokens/tokens.svelte'
import { evmCall } from './evm-tx'
import { countOf, findFailing, injToSend, itemsOf, narrowNfts, split, whatOf, withItems, type CosmosTx, type EvmTx, type Item, type PlannedTx } from './plan'

export type JobState = 'waiting' | 'confirm' | 'sent' | 'done' | 'failed' | 'unconfirmed' | 'skipped'

export type Job = { tx: PlannedTx; label: string; state: JobState; hash?: string; evm: boolean; error?: string }
type LeftOut = { label: string; why: string }

type Accounts = { from: string; fromEvm: Hex; to: string; toEvm?: Hex }

const plan = () => import('./plan-msgs')

/** What a transaction of several things carries, by name: "INJ, USDT, Bad Kid #12". */
export function contentsOf(tx: PlannedTx): string | undefined {
	let names: string[]
	if (tx.kind === 'evm') {
		// An ERC-20 or one NFT is already named by its label.
		if ('erc20' in tx || tx.nfts.length === 1) return
		names = tx.nfts.map((n) => n.name)
	} else names = [...(tx.inj ? ['INJ'] : []), ...tx.coins.map((c) => tokenOf(c.denom).symbol), ...tx.cw20.map((c) => tokenOf(c.denom).symbol), ...tx.nfts.map((n) => n.name)]
	return names.length > 12 ? `${names.slice(0, 12).join(', ')} and ${names.length - 12} more` : names.join(', ')
}

function jobLabel(tx: PlannedTx): string {
	if (tx.kind === 'cosmos') return `Send ${whatOf(countOf(tx))}`
	if ('erc20' in tx) return `Send ${tokenOf(tx.erc20.denom).symbol} (ERC-20)`
	// One NFT alone keeps its name; several of a collection are "Send 8 MASKED".
	return tx.nfts.length === 1 ? `Send ${tx.nfts[0]!.name}` : `Send ${tx.nfts.length} ${tx.nfts[0]!.collectionName}`
}

const itemLabel = (i: Item) => (i.type === 'coin' ? tokenOf(i.coin.denom).symbol : i.type === 'cw20' ? tokenOf(i.cw20.denom).symbol : i.nft.name)

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

/** Why the collection refuses a transfer, or undefined when it wasn't a refusal (the node didn't answer). */
const refusal = (err: unknown) => (err instanceof TransferRefused ? err.message.replace('The collection would', 'It would') : undefined)

export class Mover {
	jobs = $state<Job[]>([])
	leftOut = $state<LeftOut[]>([])
	/** idle → checking → ready → sending → stopped (a rejection, a failure) or finished. */
	phase = $state<'idle' | 'checking' | 'ready' | 'sending' | 'stopped' | 'finished'>('idle')
	/** Why checking failed (the node didn't answer, no INJ for fees…); the plan can't go out until it's checked. */
	error = $state('')
	#accounts: Accounts | undefined
	#moveAll = false
	#stopping = false

	/** Checks a plan; jobs already done stay at the top of the list. */
	async check(planned: PlannedTx[], accounts: Accounts, moveAll: boolean): Promise<void> {
		this.#accounts = accounts
		this.#moveAll = moveAll
		this.phase = 'checking'
		this.error = ''
		this.leftOut = []
		try {
			const evm: PlannedTx[] = []
			for (const tx of planned.filter((t): t is EvmTx => t.kind === 'evm')) {
				const simulate = (t: EvmTx) => simulateEvm(accounts.fromEvm, evmCall(t, accounts.fromEvm, accounts.toEvm!))
				if ('erc20' in tx) {
					try {
						await simulate(tx)
						evm.push(tx)
					} catch (err) {
						if (!(err instanceof TransferRefused)) throw err
						this.leftOut.push({ label: jobLabel(tx).replace(/^Send /, ''), why: refusal(err)! })
					}
					continue
				}
				const { keep, left } = await narrowNfts(tx.nfts, (nfts) => simulate({ kind: 'evm', nfts }), refusal)
				this.leftOut.push(...left.map((l) => ({ label: l.nft.name, why: l.why })))
				if (keep.length) evm.push({ kind: 'evm', nfts: keep })
			}
			const cosmos: CosmosTx[] = []
			for (const tx of planned.filter((t): t is CosmosTx => t.kind === 'cosmos')) cosmos.push(...(await this.#fit(tx)))
			const done = this.jobs.filter((j) => j.state === 'done')
			this.jobs = [...done, ...[...evm, ...cosmos].map((tx): Job => ({ tx, label: jobLabel(tx), state: 'waiting', evm: tx.kind === 'evm' }))]
			this.phase = this.jobs.some((j) => j.state === 'waiting') || !this.jobs.length ? 'ready' : 'finished'
		} catch (err) {
			this.error = message(err)
			this.phase = 'idle'
		}
	}

	/** What of `tx` the chain takes, in as many transactions as it needs. */
	async #fit(tx: CosmosTx): Promise<CosmosTx[]> {
		try {
			await this.#simulate(tx)
			return [tx]
		} catch (err) {
			if (err instanceof TooMuchGas) {
				const halves = split(tx)
				if (!halves) throw err
				return [...(await this.#fit(halves[0])), ...(await this.#fit(halves[1]))]
			}
			if (!(err instanceof ChainError)) throw err
			const items = itemsOf(tx)
			const reasons = new Map<Item, string>()
			const bad = await findFailing(items, async (subset) => {
				try {
					await this.#simulate(withItems(subset, false))
					return true
				} catch (e) {
					if (!(e instanceof ChainError) || e instanceof TooMuchGas) throw e
					if (subset.length === 1) reasons.set(subset[0]!, e.message)
					return false
				}
			})
			// Everything refused, or nothing on its own: not a token's doing (no INJ for the fee, say). Say why.
			if (!bad.length || bad.length === items.length) throw err
			this.leftOut.push(...bad.map((i) => ({ label: itemLabel(i), why: reasons.get(i) ?? err.message })))
			const rest = withItems(
				items.filter((i) => !bad.includes(i)),
				tx.inj,
			)
			return rest.coins.length || rest.cw20.length || rest.nfts.length || rest.inj ? this.#fit(rest) : []
		}
	}

	/** The fee of a Cosmos transaction; INJ in it as a single base unit, since its real amount depends on this fee. */
	async #simulate(tx: CosmosTx): Promise<bigint> {
		const { from, to } = this.#accounts!
		const { cosmosMsgs } = await plan()
		return (await estimateFee(cosmosMsgs(tx, from, to, tx.inj ? 1n : 0n))).fee
	}

	/** Sends what's left of the plan, one transaction after the other. */
	async send(): Promise<void> {
		this.phase = 'sending'
		this.#stopping = false
		for (const job of this.jobs) {
			if (job.state === 'done' || job.state === 'skipped') continue
			if (this.#stopping || !(await this.#send(job))) {
				this.phase = 'stopped'
				return
			}
		}
		this.phase = 'finished'
	}

	/** Ends a run after the transaction under way: the wallet isn't asked for the ones that follow. */
	stop() {
		this.#stopping = true
	}

	/** True when it went through, or was rightly skipped. */
	async #send(job: Job): Promise<boolean> {
		const { from, fromEvm, to, toEvm } = this.#accounts!
		job.state = 'confirm'
		job.error = undefined
		let signed: SignedTx | undefined
		try {
			if (job.tx.kind === 'evm') {
				job.hash = (await sendEvmTx(evmCall(job.tx, fromEvm, toEvm!))).txHash
			} else {
				const msgs = await this.#msgs(job.tx)
				if (!msgs) {
					job.state = 'skipped'
					job.error = 'Not enough INJ left to move'
					return true
				}
				job.hash = (await broadcast(msgs, { onsigned: (tx) => ((signed = tx), (job.hash = tx.txHash), (job.state = 'sent')) })).txHash
			}
			this.#done(job)
			return true
		} catch (err) {
			if (err instanceof UserRejected) {
				job.state = 'waiting'
				return false
			}
			if (err instanceof TxUnconfirmed) {
				job.state = 'unconfirmed'
				job.hash = err.txHash
				const timeoutHeight = err.timeoutHeight ?? signed?.timeoutHeight
				// An EVM transaction has no timeout height: its fate can't be waited for here.
				if (timeoutHeight === undefined) return false
				const fate = await fateOf({ txHash: err.txHash, timeoutHeight }, MAINNET.lcd)
				if (fate && fate !== 'never' && fate.code === 0) {
					this.#done(job)
					void refreshBalances()
					return true
				}
				job.state = 'failed'
				job.error = fate === 'never' ? 'It didn’t get into a block, so nothing moved.' : fate ? readableTxError(fate.raw) : message(err)
				return false
			}
			job.state = 'failed'
			job.error = message(err)
			return false
		}
	}

	#done(job: Job) {
		job.state = 'done'
		const { from, to } = this.#accounts!
		// The NFT list is cached and indexed a little behind the chain: what left shouldn't show up as still here. (Sent to
		// oneself, it hasn't left.)
		const nfts = job.tx.kind === 'cosmos' || 'nfts' in job.tx ? job.tx.nfts : []
		for (const n of nfts) noteTransfer(from, n.collection.toLowerCase(), n.tokenId, from !== to)
	}

	/** A Cosmos job's messages; with INJ, its amount from the balance now, less this transaction's fee. Undefined: nothing left to send. */
	async #msgs(tx: CosmosTx) {
		const { from, to } = this.#accounts!
		const { cosmosMsgs } = await plan()
		if (!tx.inj) return cosmosMsgs(tx, from, to, 0n)
		await refreshBalances()
		const inj = injToSend(balanceOf(INJ_DENOM), await this.#simulate(tx), this.#moveAll)
		const msgs = cosmosMsgs(tx, from, to, inj)
		return msgs.length ? msgs : undefined
	}

	reset() {
		this.jobs = []
		this.leftOut = []
		this.phase = 'idle'
		this.error = ''
	}
}
