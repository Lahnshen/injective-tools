// Gov v1 proposals on the LCD, slimmed to ProposalSummary. The conversion follows the web app's
// src/lib/features/governance/api.ts (fetchProposal) rule for rule, so the list and the proposal page agree.
import { lcd, UpstreamError } from '../http'
import type { ProposalStatus, ProposalSummary, Tally } from './types'

/** Pages of 20: proposals that store contract code make a page of 100 weigh ~11 MB. */
const PAGE_SIZE = 20
const TIMEOUT_MS = 60_000

type Coin = { denom: string; amount: string }
type LcdTally = { yes_count: string; abstain_count: string; no_count: string; no_with_veto_count: string }
type LcdMessage = { '@type': string; content?: { '@type'?: string; title?: string } }
export type LcdProposal = {
	id: string
	messages: LcdMessage[]
	status: string
	final_tally_result: LcdTally
	submit_time: string
	deposit_end_time: string
	total_deposit: Coin[]
	voting_start_time: string | null
	voting_end_time: string | null
	title: string
	proposer: string
	expedited: boolean
	failed_reason: string
}

const STATUSES: Record<string, ProposalStatus> = {
	PROPOSAL_STATUS_DEPOSIT_PERIOD: 'deposit',
	PROPOSAL_STATUS_VOTING_PERIOD: 'voting',
	PROPOSAL_STATUS_PASSED: 'passed',
	PROPOSAL_STATUS_REJECTED: 'rejected',
	PROPOSAL_STATUS_FAILED: 'failed',
}

const LEGACY = '/cosmos.gov.v1.MsgExecLegacyContent'

const tallyOf = (t: LcdTally): Tally => ({ yes: t.yes_count, abstain: t.abstain_count, no: t.no_count, veto: t.no_with_veto_count })
const injOf = (coins: Coin[]) => coins.find((c) => c.denom === 'inj')?.amount ?? '0'
/** Unset times come as null, or as year 1 on proposals from before gov v1. */
const timeOf = (t: string | null) => (t && !t.startsWith('0001-') ? t : undefined)

/** The summary of one proposal. While voting, its tally is the final one (zeros): the caller reads the live one. */
export function summaryOf(p: LcdProposal): ProposalSummary {
	const legacy = p.messages.find((m) => m['@type'] === LEGACY)?.content
	return {
		id: Number(p.id),
		title: (p.title || legacy?.title || '').trim(),
		status: STATUSES[p.status] ?? 'failed',
		types: p.messages.map((m) => (m['@type'] === LEGACY ? (m.content?.['@type'] ?? LEGACY) : m['@type'])),
		proposer: p.proposer,
		expedited: p.expedited,
		submitTime: p.submit_time,
		depositEndTime: p.deposit_end_time,
		votingStartTime: timeOf(p.voting_start_time),
		votingEndTime: timeOf(p.voting_end_time),
		totalDeposit: injOf(p.total_deposit),
		tally: tallyOf(p.final_tally_result),
		failedReason: p.failed_reason || undefined,
	}
}

/** One page of proposals, newest first, from `key` (the previous page's `next`; none: the newest page). */
export async function readPage(key?: string): Promise<{ proposals: LcdProposal[]; next?: string }> {
	const from = key ? `&pagination.key=${encodeURIComponent(key)}` : ''
	const page = await lcd<{ proposals: LcdProposal[]; pagination: { next_key: string | null } }>(
		`/cosmos/gov/v1/proposals?pagination.reverse=true&pagination.limit=${PAGE_SIZE}${from}`,
		TIMEOUT_MS,
	)
	return { proposals: page.proposals, next: page.pagination.next_key ?? undefined }
}

/** One proposal; undefined when the chain has none with this id (one that missed its minimum deposit is deleted). */
export async function readProposal(id: number): Promise<LcdProposal | undefined> {
	try {
		return (await lcd<{ proposal: LcdProposal }>(`/cosmos/gov/v1/proposals/${id}`, TIMEOUT_MS)).proposal
	} catch (err) {
		if (err instanceof UpstreamError && /proposal \d+ doesn't exist/.test(err.message)) return undefined
		throw err
	}
}

/** The votes counted so far (final_tally_result stays zeros until voting ends). */
export async function readTally(id: number): Promise<Tally> {
	return tallyOf((await lcd<{ tally: LcdTally }>(`/cosmos/gov/v1/proposals/${id}/tally`)).tally)
}
