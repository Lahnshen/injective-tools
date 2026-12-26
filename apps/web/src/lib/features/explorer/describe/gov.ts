// Describers for governance (gov v1 and the legacy v1beta1): proposals, votes, deposits. A vote or deposit names its
// proposal by id only, so its title is read from the LCD (once per id). A v1 proposal's messages are described by their
// own modules' describers; a legacy proposal's content by gov-content.ts.
import { lcd } from '$lib/injective/rpc'
import { contentName, contentTitle, describeContent } from './gov-content'
import { asCoins, badge, code, coins, link, list, obj, row, rows, str, text, untitled, value } from './parts'
import { fromAny } from './registry'
import { addr, eventCoins, eventsOf, pct } from './staking-util'
import { updateParams } from './staking'
import type { AnyMsg, DescribeContext, Description, DetailRow, Part, SpecMap, Tone, Value } from './types'

// --- Votes --------------------------------------------------------------------------------------------------------------

type Vote = { name: string; tone: Tone }

const VOTES: Record<string, Vote> = {
	VOTE_OPTION_YES: { name: 'Yes', tone: 'success' },
	VOTE_OPTION_ABSTAIN: { name: 'Abstain', tone: 'muted' },
	VOTE_OPTION_NO: { name: 'No', tone: 'destructive' },
	VOTE_OPTION_NO_WITH_VETO: { name: 'No with veto', tone: 'destructive' },
}
// The same options by their enum number, as events (and some encoders) give them.
const VOTE_NUMBERS = ['', 'VOTE_OPTION_YES', 'VOTE_OPTION_ABSTAIN', 'VOTE_OPTION_NO', 'VOTE_OPTION_NO_WITH_VETO']

const voteOf = (option: unknown): Vote | undefined => VOTES[/^\d$/.test(String(option)) ? VOTE_NUMBERS[Number(option)] : String(option)]

/** 'Vote yes', 'Vote no with veto', 'Abstain'. */
const voteLabel = (vote: Vote | undefined) => (!vote ? 'Vote' : vote.name === 'Abstain' ? 'Abstain' : `Vote ${vote.name.toLowerCase()}`)

/** '#512', linked to the proposal's page in the app's governance section. */
const proposalRef = (id: string): Part => (/^\d+$/.test(id) ? link(`/governance/${id}`, `#${id}`) : value(`#${id}`))

/** "Vote Yes on proposal #512", the option as a badge. */
const voteSentence = (vote: Vote | undefined, id: string): Part[] => [
	text('Vote '),
	...(vote ? [badge(vote.name, vote.tone), text(' ')] : []),
	text('on proposal '),
	proposalRef(id),
]

/** A weighted vote's options: the single one when it carries the whole weight. */
function weightedOptions(v: Value) {
	const options = list(v, 'options')
		.filter((o): o is Value => !!o && typeof o === 'object')
		.map((o) => ({ vote: voteOf(o.option), weight: str(o, 'weight') }))
		.filter((o): o is { vote: Vote; weight: string } => !!o.vote)
	return { options, single: options.length === 1 ? options[0].vote : undefined }
}

// --- Proposals ------------------------------------------------------------------------------------------------------------

type ProposalInfo = { title: string; status: string }
type LcdProposal = { proposal?: { title?: string; status?: string; messages?: { content?: { title?: string } }[] } }

const STATUSES: Record<string, Vote> = {
	PROPOSAL_STATUS_DEPOSIT_PERIOD: { name: 'Deposit period', tone: 'muted' },
	PROPOSAL_STATUS_VOTING_PERIOD: { name: 'Voting', tone: 'warning' },
	PROPOSAL_STATUS_PASSED: { name: 'Passed', tone: 'success' },
	PROPOSAL_STATUS_REJECTED: { name: 'Rejected', tone: 'destructive' },
	PROPOSAL_STATUS_FAILED: { name: 'Failed', tone: 'destructive' },
}

// One request per proposal for the page's life, shared by every vote on it; a failure is forgotten (retried next time).
const proposals = new Map<string, Promise<ProposalInfo | undefined>>()

function proposalInfo(id: string): Promise<ProposalInfo | undefined> {
	let p = proposals.get(id)
	if (!p) {
		p = lcd<LcdProposal>(`/cosmos/gov/v1/proposals/${id}`, { signal: AbortSignal.timeout(10_000) }).then(({ proposal }) => ({
			// Proposals from before gov v1 carry their title in their legacy content.
			title: (proposal?.title || proposal?.messages?.[0]?.content?.title || '').trim(),
			status: proposal?.status ?? '',
		}))
		proposals.set(id, p)
		p.catch(() => proposals.delete(id))
	}
	return p.catch(() => undefined)
}

/** The 'Proposal' row of a vote or deposit: the proposal's title and current status; left out when it can't be read. */
async function proposalRow(id: string): Promise<DetailRow | undefined> {
	const p = /^\d+$/.test(id) ? await proposalInfo(id) : undefined
	if (!p?.title) return
	const status = STATUSES[p.status]
	return row('Proposal', link(`/governance/${id}`, p.title), status && [text(' '), badge(status.name, status.tone)])
}

/** A deposit that reached the minimum starts the voting period (an attribute on the message's event). */
const votingRow = (ctx: DescribeContext, event: string) =>
	row('Voting period', eventsOf(ctx, event).some((a) => 'voting_period_start' in a) && badge('Started', 'success'))

/** A submitted proposal's id, from its submit_proposal event. */
const submittedId = (ctx: DescribeContext) => eventsOf(ctx, 'submit_proposal').find((a) => a.proposal_id)?.proposal_id ?? ''

/** A proposal's text, often submitted from a shell with its line breaks escaped ('\\n'): restored. */
const prose = (s: string) => s.replace(/\\n/g, '\n').trim()

/** v1 metadata: usually '' or '.', sometimes a link or JSON. */
function metadataPart(s: string): Part | undefined {
	const m = s.trim()
	if (!m || m === '.') return
	return m.length > 120 || m.includes('\n') ? code(m) : value(m, { mono: !/\s/.test(m) })
}

// --- Describers -----------------------------------------------------------------------------------------------------------

async function submitV1(v: Value, ctx: DescribeContext): Promise<Description> {
	const id = submittedId(ctx)
	const summary = prose(str(v, 'summary'))
	const msgs = list(v, 'messages')
		.map(fromAny)
		.filter((m): m is AnyMsg => !!m)
	const title = str(v, 'title').trim()
	const items = await Promise.all(msgs.map(async (m) => untitled(await ctx.describe(m), title)))
	return {
		title: 'Submit proposal',
		summary: [text('Submit proposal: '), value(title)],
		rows: rows(
			row('Proposal', !!id && proposalRef(id)),
			row('Initial deposit', coins(asCoins(v.initial_deposit))),
			row('Proposer', addr(str(v, 'proposer'))),
			row('Expedited', v.expedited === true && badge('Yes', 'warning')),
			votingRow(ctx, 'submit_proposal'),
			row('Summary', !!summary && code(summary)),
			row('Metadata', metadataPart(str(v, 'metadata'))),
		),
		...(items.length ? { groups: [{ label: 'Proposal messages', items }] } : {}),
	}
}

async function submitV1beta1(v: Value, ctx: DescribeContext): Promise<Description> {
	const content = obj(v, 'content') ?? {}
	const id = submittedId(ctx)
	const description = prose(str(content, 'description'))
	const item = contentName(content) === 'TextProposal' ? undefined : await describeContent(content)
	const hasItem = item && (item.summary.length || item.rows?.length || item.groups?.length)
	return {
		title: 'Submit proposal',
		summary: [text('Submit proposal: '), value(str(content, 'title').trim())],
		rows: rows(
			row('Proposal', !!id && proposalRef(id)),
			row('Initial deposit', coins(asCoins(v.initial_deposit))),
			row('Proposer', addr(str(v, 'proposer'))),
			votingRow(ctx, 'submit_proposal'),
			row('Description', !!description && code(description)),
		),
		...(item && hasItem ? { groups: [{ label: 'Proposal content', items: [item] }] } : {}),
	}
}

async function vote(v: Value): Promise<Description> {
	const id = str(v, 'proposal_id')
	return {
		title: 'Vote',
		summary: voteSentence(voteOf(v.option), id),
		rows: rows(await proposalRow(id), row('Voter', addr(str(v, 'voter'))), row('Metadata', metadataPart(str(v, 'metadata')))),
	}
}

async function voteWeighted(v: Value): Promise<Description> {
	const id = str(v, 'proposal_id')
	const { options, single } = weightedOptions(v)
	const split = options.flatMap((o, i) => [...(i > 0 ? [text(', ')] : []), badge(o.vote.name, o.vote.tone), text(' '), ...(pct(o.weight) ? [pct(o.weight)!] : [])])
	return {
		title: 'Vote',
		summary: single ? voteSentence(single, id) : [text('Split a vote on proposal '), proposalRef(id)],
		rows: rows(
			row('Votes', !single && split),
			await proposalRow(id),
			row('Voter', addr(str(v, 'voter'))),
			row('Metadata', metadataPart(str(v, 'metadata'))),
		),
	}
}

async function deposit(v: Value, ctx: DescribeContext): Promise<Description> {
	const id = str(v, 'proposal_id')
	return {
		title: 'Deposit',
		summary: [text('Deposit '), ...coins(asCoins(v.amount)), text(' on proposal '), proposalRef(id)],
		rows: rows(await proposalRow(id), row('Depositor', addr(str(v, 'depositor'))), votingRow(ctx, 'proposal_deposit')),
	}
}

async function cancelProposal(v: Value, ctx: DescribeContext): Promise<Description> {
	const id = str(v, 'proposal_id')
	// Cancelling burns part of the deposits (the rest goes back to the depositors).
	const burned = eventCoins(eventsOf(ctx, 'burn'))
	return {
		title: 'Cancel proposal',
		summary: [text('Cancel proposal '), proposalRef(id)],
		rows: rows(await proposalRow(id), row('Proposer', addr(str(v, 'proposer'))), row('Deposits burned', coins(burned))),
	}
}

/** Gov v1 running a legacy content (only ever inside a proposal): the content in words, its title as the label. */
async function execLegacyContent(v: Value): Promise<Description> {
	const content = obj(v, 'content')
	if (!content) return { title: 'Run legacy proposal', summary: [], rows: rows(row('Authority', addr(str(v, 'authority')))) }
	return describeContent(content)
}

const voteSpec = { label: (v: Value) => voteLabel(voteOf(v.option)), describe: vote }
const voteWeightedSpec = {
	label: (v: Value) => {
		const { single } = weightedOptions(v)
		return single ? voteLabel(single) : 'Split vote'
	},
	describe: voteWeighted,
}

export const specs: SpecMap = {
	'cosmos.gov.v1.MsgSubmitProposal': { label: 'Submit proposal', describe: submitV1 },
	'cosmos.gov.v1.MsgVote': voteSpec,
	'cosmos.gov.v1.MsgVoteWeighted': voteWeightedSpec,
	'cosmos.gov.v1.MsgDeposit': { label: 'Deposit on proposal', describe: deposit },
	'cosmos.gov.v1.MsgCancelProposal': { label: 'Cancel proposal', describe: cancelProposal },
	'cosmos.gov.v1.MsgExecLegacyContent': {
		label: (v) => {
			const content = obj(v, 'content')
			return content ? contentTitle(contentName(content)) : 'Run legacy proposal'
		},
		describe: execLegacyContent,
	},
	'cosmos.gov.v1.MsgUpdateParams': updateParams('gov'),

	'cosmos.gov.v1beta1.MsgSubmitProposal': { label: 'Submit proposal', describe: submitV1beta1 },
	'cosmos.gov.v1beta1.MsgVote': voteSpec,
	'cosmos.gov.v1beta1.MsgVoteWeighted': voteWeightedSpec,
	'cosmos.gov.v1beta1.MsgDeposit': { label: 'Deposit on proposal', describe: deposit },
}
