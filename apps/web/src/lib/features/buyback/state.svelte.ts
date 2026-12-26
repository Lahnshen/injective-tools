// The BuyBack page's data: the current round, the last rounds, and the connected account's standing. Loaded by the
// page (start()), refreshed every 30 s while the tab is visible and right after a commit window opens or closes, and
// patched after a claim or a commit until the API reports it (the API caches an account for up to 20 s, the round 30 s).
import { untrack } from 'svelte'
import { resolveTokens } from '$lib/tokens/tokens.svelte'
import { wallet } from '$lib/wallet/wallet.svelte'
import { fetchAccount, fetchHistory, fetchRound } from './api'
import { phaseAt } from './math'
import type { BuybackAccount, BuybackRound, HistoryRound } from './types'

const POLL_MS = 30_000
// Long enough for the API's caches (round 30 s, account 20 s) to have expired.
const AFTER_TX_MS = 32_000
// When the page's clock says the phase changed but the API doesn't yet (the clocks differ by a few seconds): ask again
// this often, at most this many times.
const RESYNC_MS = 5_000
const RESYNC_TRIES = 12

export const buyback = $state({
	round: undefined as BuybackRound | undefined,
	roundError: '',
	history: undefined as HistoryRound[] | undefined,
	historyError: '',
	account: undefined as BuybackAccount | undefined,
	accountError: '',
	/** Ticks every second for the countdowns. */
	now: Date.now(),
})

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

// What this page sent and saw confirmed for one address, applied to API answers that don't show it yet: claimed rounds,
// and a commit (contract round id and INJ base units).
const pending = { address: '', claimed: new Set<number>(), joined: undefined as { roundId: number; deposit: string } | undefined }

function pendingFor(address: string) {
	if (pending.address !== address) Object.assign(pending, { address, claimed: new Set<number>(), joined: undefined })
	return pending
}

function withPending(account: BuybackAccount): BuybackAccount {
	if (pending.address !== account.address) return account
	let patched = account
	const { joined } = pending
	if (joined && joined.roundId === account.contractRoundId && !account.joined) {
		const reason = { code: 'already_joined' as const, message: 'You already committed this round (one commit per address per round).' }
		patched = { ...patched, joined: true, deposit: joined.deposit, canJoin: false, reason, maxCommit: '0' }
	}
	if (account.history.some((r) => r.claimable && pending.claimed.has(r.contractRoundId))) {
		patched = {
			...patched,
			history: patched.history.map((r) => (r.claimable && pending.claimed.has(r.contractRoundId) ? { ...r, claimable: false, claimed: r.earned } : r)),
		}
	}
	return patched
}

export async function loadRound() {
	try {
		const round = await fetchRound()
		buyback.round = round
		buyback.roundError = ''
		// Symbols, decimals and logos of the basket's tokens.
		void resolveTokens(round.basket.map((c) => c.denom))
	} catch (err) {
		buyback.roundError = message(err)
	}
}

export async function loadHistory() {
	try {
		buyback.history = await fetchHistory()
		buyback.historyError = ''
	} catch (err) {
		buyback.historyError = message(err)
	}
}

/** Numbers each account request; an answer that isn't the latest (or is for another address) is dropped. */
let latest = 0

export async function loadAccount() {
	const address = wallet.injectiveAddress
	const id = ++latest
	if (!address) {
		buyback.account = undefined
		buyback.accountError = ''
		return
	}
	try {
		const account = withPending(await fetchAccount(address))
		if (id !== latest || wallet.injectiveAddress !== address) return
		buyback.account = account
		buyback.accountError = ''
		void resolveTokens(account.history.flatMap((r) => [...r.earned, ...r.claimed].map((c) => c.denom)))
	} catch (err) {
		if (id === latest) buyback.accountError = message(err)
	}
}

let afterTx: ReturnType<typeof setTimeout> | undefined

/** After confirmed claims: those rounds stop being claimable at once, whatever a cached API answer still says. */
export function claimed(roundIds: number[]) {
	const { account } = buyback
	if (account) {
		const { claimed } = pendingFor(account.address)
		for (const id of roundIds) claimed.add(id)
		buyback.account = withPending(account)
	}
	reloadSoon()
}

/** After a confirmed commit: the account shows it at once, and the round and account are read again once the API's caches expire. */
export function committed(address: string, roundId: number, amount: bigint) {
	pendingFor(address).joined = { roundId, deposit: amount.toString() }
	if (buyback.account?.address === address) buyback.account = withPending(buyback.account)
	void loadRound()
	reloadSoon()
}

function reloadSoon() {
	clearTimeout(afterTx)
	afterTx = setTimeout(() => void Promise.all([loadRound(), loadAccount()]), AFTER_TX_MS)
}

/** Loads everything and keeps it fresh; returns the cleanup. Call from the page's $effect. */
export function start(): () => void {
	void loadRound()
	void loadHistory()

	// The account follows the connected wallet.
	const stopAccount = $effect.root(() => {
		$effect(() => {
			void wallet.injectiveAddress
			untrack(() => {
				buyback.account = undefined
				buyback.accountError = ''
				void loadAccount()
			})
		})
	})

	// A window that opens or closes while the page is open: the countdowns flip at once (phaseAt), and the round and the
	// account's verdict are fetched again until the API agrees.
	let resyncAt = 0
	let resyncs = 0
	const clock = setInterval(() => {
		const now = (buyback.now = Date.now())
		const { round } = buyback
		const phase = round && phaseAt(round, now)
		if (!round || phase === round.phase) {
			resyncs = 0
			return
		}
		if (resyncs >= RESYNC_TRIES || now - resyncAt < RESYNC_MS) return
		resyncAt = now
		resyncs++
		void loadRound()
		void loadAccount()
		// The round that just settled now belongs in the past rounds.
		if (phase === 'settled') void loadHistory()
	}, 1000)
	const poll = setInterval(() => {
		if (document.visibilityState !== 'visible') return
		void loadRound()
		void loadAccount()
	}, POLL_MS)

	return () => {
		stopAccount()
		clearInterval(clock)
		clearInterval(poll)
		clearTimeout(afterTx)
	}
}
