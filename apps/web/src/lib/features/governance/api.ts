// Reading governance: the proposal list and network figures from the app's API (cached there; the whole list is ~20 MB on
// the LCD because some proposals carry contract code), one proposal and its votes and deposits from the LCD.
import { apiGet } from '$lib/api'
import { INJ_DENOM } from '$lib/injective/config'
import { lcd } from '$lib/injective/rpc'
import type { Deposit, GovParams, Proposal, ProposalStatus, ProposalsResponse, Tally, Vote, VoteOption } from './types'

export const fetchProposals = (init?: RequestInit) => apiGet<ProposalsResponse>('/governance/proposals', init)
// The params change by governance only: one request serves every caller for 5 minutes (a failure isn't kept). A
// caller's signal stops only its own wait, not the shared request.
const PARAMS_TTL = 5 * 60_000
let params: { at: number; promise: Promise<GovParams> } | undefined
export function fetchGovParams(init?: { signal?: AbortSignal }): Promise<GovParams> {
	if (!params || Date.now() - params.at >= PARAMS_TTL) {
		const promise = apiGet<GovParams>('/governance/params')
		params = { at: Date.now(), promise }
		promise.catch(() => (params = undefined))
	}
	const { promise } = params
	const signal = init?.signal
	if (!signal) return promise
	if (signal.aborted) return Promise.reject(signal.reason)
	return new Promise((resolve, reject) => {
		const abort = () => reject(signal.reason)
		signal.addEventListener('abort', abort, { once: true })
		promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
	})
}

// --- LCD shapes (gov v1) ---------------------------------------------------------------------------------------------

type Coin = { denom: string; amount: string }
type LcdTally = { yes_count: string; abstain_count: string; no_count: string; no_with_veto_count: string }
type LcdMessage = Record<string, unknown> & { '@type': string; content?: Record<string, unknown> & { '@type'?: string; title?: string; description?: string } }
type LcdProposal = {
	id: string
	messages: LcdMessage[]
	status: string
	final_tally_result: LcdTally
	submit_time: string
	deposit_end_time: string
	total_deposit: Coin[]
	voting_start_time: string | null
	voting_end_time: string | null
	metadata: string
	title: string
	summary: string
	proposer: string
	expedited: boolean
	failed_reason: string
}
type LcdVote = { voter: string; options: { option: string; weight: string }[] }
type Page = { pagination: { next_key: string | null } }

const STATUSES: Record<string, ProposalStatus> = {
	PROPOSAL_STATUS_DEPOSIT_PERIOD: 'deposit',
	PROPOSAL_STATUS_VOTING_PERIOD: 'voting',
	PROPOSAL_STATUS_PASSED: 'passed',
	PROPOSAL_STATUS_REJECTED: 'rejected',
	PROPOSAL_STATUS_FAILED: 'failed',
}

const OPTIONS: Record<string, VoteOption> = {
	VOTE_OPTION_YES: 'yes',
	VOTE_OPTION_ABSTAIN: 'abstain',
	VOTE_OPTION_NO: 'no',
	VOTE_OPTION_NO_WITH_VETO: 'veto',
}

const LEGACY = '/cosmos.gov.v1.MsgExecLegacyContent'

const tallyOf = (t: LcdTally): Tally => ({ yes: t.yes_count, abstain: t.abstain_count, no: t.no_count, veto: t.no_with_veto_count })
const injOf = (coins: Coin[]) => coins.find((c) => c.denom === INJ_DENOM)?.amount ?? '0'
/** Unset times come as null, or as year 1 on proposals from before gov v1. */
const timeOf = (t: string | null) => (t && !t.startsWith('0001-') ? t : undefined)
/** Text submitted from a shell often has its line breaks escaped ('\\n'): restored. */
const prose = (s: string) => s.replace(/\\n/g, '\n').trim()

/** One proposal in full; undefined when there is no proposal with this id. */
export async function fetchProposal(id: number, init?: RequestInit): Promise<Proposal | undefined> {
	let p: LcdProposal
	try {
		;({ proposal: p } = await lcd<{ proposal: LcdProposal }>(`/cosmos/gov/v1/proposals/${id}`, init))
	} catch (err) {
		if (err instanceof Error && /doesn't exist|not found/i.test(err.message)) return undefined
		throw err
	}
	const status = STATUSES[p.status] ?? 'failed'
	const legacy = p.messages.find((m) => m['@type'] === LEGACY)?.content
	return {
		id: Number(p.id),
		title: (p.title || legacy?.title || '').trim(),
		status,
		types: p.messages.map((m) => (m['@type'] === LEGACY ? (m.content?.['@type'] ?? LEGACY) : m['@type'])),
		proposer: p.proposer,
		expedited: p.expedited,
		submitTime: p.submit_time,
		depositEndTime: p.deposit_end_time,
		votingStartTime: timeOf(p.voting_start_time),
		votingEndTime: timeOf(p.voting_end_time),
		totalDeposit: injOf(p.total_deposit),
		// While voting, the chain counts the votes so far on request; final_tally_result is zeros until the end.
		tally: status === 'voting' ? await fetchTally(id, init) : tallyOf(p.final_tally_result),
		failedReason: p.failed_reason || undefined,
		summary: prose(p.summary || legacy?.description || ''),
		metadata: p.metadata,
		messages: p.messages,
	}
}

/** The tally so far (while voting) or the final one. */
export async function fetchTally(id: number, init?: RequestInit): Promise<Tally> {
	const { tally } = await lcd<{ tally: LcdTally }>(`/cosmos/gov/v1/proposals/${id}/tally`, init)
	return tallyOf(tally)
}

const voteOf = (v: LcdVote): Vote => ({
	voter: v.voter,
	options: v.options.map((o) => ({ option: OPTIONS[o.option] ?? 'abstain', weight: Number(o.weight) })),
})

/** All pages of a paginated LCD list. */
async function all<T, P extends Page>(path: string, pick: (page: P) => T[], init?: RequestInit): Promise<T[]> {
	const out: T[] = []
	let key: string | null = ''
	do {
		const page: P = await lcd<P>(`${path}?pagination.limit=500${key ? `&pagination.key=${encodeURIComponent(key)}` : ''}`, init)
		out.push(...pick(page))
		key = page.pagination.next_key
	} while (key)
	return out
}

/** Every vote cast so far. Only while voting: the chain deletes votes when voting ends. */
export const fetchVotes = (id: number, init?: RequestInit) =>
	all<Vote, Page & { votes: LcdVote[] }>(`/cosmos/gov/v1/proposals/${id}/votes`, (p) => p.votes.map(voteOf), init)

/** Every deposit so far. Only while active: the chain deletes deposits when the proposal ends. */
export const fetchDeposits = (id: number, init?: RequestInit) =>
	all<Deposit, Page & { deposits: { depositor: string; amount: Coin[] }[] }>(
		`/cosmos/gov/v1/proposals/${id}/deposits`,
		(p) => p.deposits.map((d) => ({ depositor: d.depositor, amount: injOf(d.amount) })),
		init,
	)

/** The vote of one address (an account, or a validator's account address); undefined when it hasn't voted. Only while voting. */
export async function fetchVoteOf(id: number, voter: string, init?: RequestInit): Promise<Vote | undefined> {
	try {
		const { vote } = await lcd<{ vote: LcdVote }>(`/cosmos/gov/v1/proposals/${id}/votes/${voter}`, init)
		return voteOf(vote)
	} catch (err) {
		if (err instanceof Error && /not found/i.test(err.message)) return undefined
		throw err
	}
}

/**
 * The id of this address's newest proposal submitted since `since` (ms), to open a proposal just submitted. The LCD
 * ignores a `proposer` filter but honours `depositor`, and a new proposal holds its proposer's initial deposit while it
 * is active: those proposals, newest first, are checked for the proposer.
 */
export async function newProposalBy(proposer: string, since: number, init?: RequestInit): Promise<number | undefined> {
	const { proposals } = await lcd<{ proposals: { id: string; proposer: string; submit_time: string }[] }>(
		`/cosmos/gov/v1/proposals?depositor=${proposer}&pagination.reverse=true&pagination.limit=5`,
		init,
	)
	const p = proposals.find((p) => p.proposer === proposer)
	return p && Date.parse(p.submit_time) >= since - 60_000 ? Number(p.id) : undefined
}
