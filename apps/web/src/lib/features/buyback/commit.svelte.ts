// A commit to the Community BuyBack, step by step (CommitDialog shows each one):
//   region  Injective One's region check: the browser's country (Injective's geoip service) against Injective's list.
//   sign    a sign-in to Injective's BuyBack service: the API gets a nonce, the wallet signs the text (free, no tx).
//   ticket  the API trades that signature for a one-time tx_id for this amount (apps/api/src/lib/buyback/ticket.ts).
//   commit  join_pool with the tx_id and the INJ, through broadcast().
// A ticket is single-use, so Retry after a failure past the region check starts again from the sign-in. A commit that was
// sent and isn't confirmed can't be retried: it may still go through.
// Restricted accounts are refused by the API before the wallet is asked to sign.
import { ApiError } from '$lib/api'
import { fmtRaw } from '$lib/format'
import { INJ_DECIMALS, txUrl } from '$lib/injective/config'
import { toastFailure } from '$lib/injective/failure'
import { broadcast, TxUnconfirmed, UserRejected } from '$lib/injective/tx'
import { toast } from '$lib/stores/toasts.svelte'
import { signCosmosArbitrary, signEvmMessage } from '$lib/wallet/sign'
import { wallet } from '$lib/wallet/wallet.svelte'
import { fetchRestrictedCountries, requestTicket, startSignIn } from './api'
import { committed } from './state.svelte'

export type StepKey = 'region' | 'sign' | 'ticket' | 'commit'
export type StepStatus = 'waiting' | 'running' | 'done' | 'failed'
export const STEPS: StepKey[] = ['region', 'sign', 'ticket', 'commit']

const GEOIP = 'https://geoip.injective.dev/info'
const GEOIP_TIMEOUT_MS = 10_000

const NO_SLOT = 'This round has no slot for your account. Only whitelisted accounts can commit while slots last.'

/** The region check's refusal: final, no Retry. */
class RegionRefused extends Error {
	constructor() {
		super('The Community BuyBack isn’t available in your region.')
	}
}

/** Refuses (RegionRefused) when the browser's country is on Injective's list; any failure to tell is an error too, never a pass. */
async function checkRegion(): Promise<void> {
	let country: unknown
	let restricted: string[]
	try {
		const geo = fetch(GEOIP, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(GEOIP_TIMEOUT_MS) }).then((res) => {
			if (!res.ok) throw new Error(`geoip answered ${res.status}`)
			return res.json() as Promise<{ country?: unknown }>
		})
		;[{ country }, restricted] = await Promise.all([geo, fetchRestrictedCountries()])
	} catch {
		throw new Error('Couldn’t check your region. Try again.')
	}
	if (typeof country !== 'string' || !/^[A-Za-z]{2}$/.test(country)) throw new Error('Couldn’t check your region. Try again.')
	if (restricted.includes(country.toUpperCase())) throw new RegionRefused()
}

/** The sign-in text signed the way Injective's service checks it: ADR-036 for Keplr/Leap (base64), personal_sign otherwise (0x). */
async function signIn(message: string): Promise<string> {
	if (wallet.kind === 'keplr' || wallet.kind === 'leap') return (await signCosmosArbitrary(message)).signature
	return signEvmMessage(message)
}

/** What went wrong at `step`, as the dialog says it. */
function describe(step: StepKey, err: unknown): string {
	if (err instanceof UserRejected)
		return step === 'commit' ? 'You cancelled the transaction in your wallet.' : 'You cancelled the signature in your wallet.'
	const text = err instanceof Error ? err.message : String(err)
	// Injective One only takes Keplr's signatures; Leap's are tried the same way and may be refused.
	if (step === 'ticket' && err instanceof ApiError && err.status === 401 && wallet.kind === 'leap')
		return 'Injective’s BuyBack service didn’t accept Leap’s signature. Commit with Keplr or an EVM wallet (MetaMask, Rabby…).'
	// The contract's whitelist and slot check ("No, slots available", "Address not whitelisted…").
	if (step === 'commit' && /slots?,? available|not whitelisted/i.test(text)) return NO_SLOT
	return text
}

/** One commit of `amount` (INJ base units) by `address` to contract round `roundId`. */
export class CommitFlow {
	readonly address: string
	readonly roundId: number
	readonly amount: bigint
	status: Record<StepKey, StepStatus> = $state({ region: 'waiting', sign: 'waiting', ticket: 'waiting', commit: 'waiting' })
	/** The current failure, written for the user. */
	error = $state('')
	/** Trying again isn't offered: the region is refused, or the commit may still go through (`unconfirmed`). */
	final = $state(false)
	running = $state(false)
	/** The commit's tx hash once it's in a block. */
	txHash = $state('')
	/** Its hash when it was sent and what became of it isn't known. */
	unconfirmed = $state('')
	// The dialog was closed: stop at the next step; a commit already sent reports in a toast.
	private closed = false

	constructor(address: string, roundId: number, amount: bigint) {
		this.address = address
		this.roundId = roundId
		this.amount = amount
	}

	/** Runs the steps not done yet: everything on the first call; from the sign-in on Retry (a ticket is single-use). */
	async run(): Promise<void> {
		if (this.running || this.txHash || this.final) return
		this.running = true
		this.error = ''
		const from = this.status.region === 'done' ? 1 : 0
		for (const step of STEPS.slice(from)) this.status[step] = 'waiting'
		let step: StepKey = STEPS[from]!
		const begin = (next: StepKey) => {
			if (this.closed) throw new Closed()
			step = next
			this.status[next] = 'running'
			this.sameAccount()
		}
		try {
			if (step === 'region') {
				begin('region')
				await checkRegion()
				this.status.region = 'done'
			}

			begin('sign')
			const { message } = await startSignIn(this.address)
			this.sameAccount()
			const signature = await signIn(message)
			this.status.sign = 'done'

			begin('ticket')
			const { txId } = await requestTicket({ address: this.address, message, signature, amount: this.amount.toString() })
			this.status.ticket = 'done'

			begin('commit')
			const { joinMsg } = await import('./join-msgs')
			const { txHash } = await broadcast(joinMsg(this.address, txId, this.amount))
			this.status.commit = 'done'
			this.txHash = txHash
			committed(this.address, this.roundId, this.amount)
			if (this.closed) toast({ kind: 'success', title: `Committed ${fmtRaw(this.amount, INJ_DECIMALS)} INJ`, href: txUrl(txHash) })
		} catch (err) {
			if (err instanceof Closed) return
			this.status[step] = 'failed'
			this.error = describe(step, err)
			if (err instanceof TxUnconfirmed) this.unconfirmed = err.txHash
			this.final = err instanceof RegionRefused || err instanceof TxUnconfirmed
			// Only a commit already in the wallet or on its way is worth telling about once the dialog is gone.
			if (this.closed && step === 'commit') toastFailure('Commit', err instanceof TxUnconfirmed || err instanceof UserRejected ? err : new Error(this.error))
		} finally {
			this.running = false
		}
	}

	/** The dialog closed: no further step starts. */
	close() {
		this.closed = true
	}

	private sameAccount() {
		if (wallet.injectiveAddress !== this.address) throw new Error('Your wallet switched accounts. Close this and commit again.')
	}
}

/** Stops a run quietly after the dialog closed. */
class Closed extends Error {}
