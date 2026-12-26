// An account's side of governance: its voting power, the account address its validators vote from, and its vote on a
// proposal that has ended (the chain deletes votes when voting ends, so that one comes from the explorer's history).
import { bech32Decode, bech32Encode } from '$lib/bridge/bech32'
import { deadline } from '$lib/deadline'
import { ENDPOINTS } from '$lib/injective/config'
import type { StakeAccount } from '$lib/features/stake/types'
import type { Proposal, Vote, VoteOption } from './types'

/** The INJ (base units) an account's votes carry: its stake with bonded validators (others don't count in a tally). */
export const votingPowerOf = (account: StakeAccount) =>
	account.delegations.reduce((sum, d) => (account.validators[d.validator]?.status === 'bonded' ? sum + d.amount : sum), 0n)

/** A validator votes from its account address: the inj1… of the same bytes as its injvaloper1… address. */
export function validatorAccount(operator: string): string | undefined {
	const decoded = bech32Decode(operator)
	return decoded?.prefix === 'injvaloper' ? bech32Encode('inj', decoded.bytes) : undefined
}

// --- An ended proposal's vote, from the explorer's history ----------------------------------------------------------

const EXPLORER = `${ENDPOINTS.indexer.replace(/\/$/, '')}/api/explorer/v1`
const VOTE_TYPES = ['cosmos.gov.v1.MsgVote', 'cosmos.gov.v1beta1.MsgVote', 'cosmos.gov.v1.MsgVoteWeighted', 'cosmos.gov.v1beta1.MsgVoteWeighted']
const PAGE = 100
const PAGES = 3

type RawOption = string | number
type VoteValue = { proposal_id?: string; voter?: string; option?: RawOption; options?: { option: RawOption; weight: string }[] }
type HistoryTx = { code: number; block_unix_timestamp: number; messages: { type: string; value: VoteValue }[] | null }

// The explorer gives options as enum names ('VOTE_OPTION_YES') or numbers (1–4, as numbers or strings).
const BY_NAME: Record<string, VoteOption> = { VOTE_OPTION_YES: 'yes', VOTE_OPTION_ABSTAIN: 'abstain', VOTE_OPTION_NO: 'no', VOTE_OPTION_NO_WITH_VETO: 'veto' }
const BY_NUMBER: VoteOption[] = ['yes', 'abstain', 'no', 'veto']
const optionOf = (raw: RawOption): VoteOption | undefined => BY_NAME[String(raw)] ?? BY_NUMBER[Number(raw) - 1]

function voteOf(value: VoteValue, voter: string): Vote | undefined {
	const raw = value.options?.length ? value.options : value.option !== undefined ? [{ option: value.option, weight: '1' }] : []
	const options = raw.flatMap((o) => {
		const option = optionOf(o.option)
		return option ? [{ option, weight: Number(o.weight) }] : []
	})
	return options.length ? { voter, options } : undefined
}

/**
 * The account's last vote on a proposal that has ended; null when it didn't vote. Reads its vote transactions within
 * the voting period, newest first (the newest vote on the proposal wins), up to 300 of them; throws when the explorer
 * can't be read or the answer isn't certain (more votes in that window than it reads).
 */
export async function pastVoteOf(
	proposal: Pick<Proposal, 'id' | 'votingStartTime' | 'votingEndTime'>,
	address: string,
	signal?: AbortSignal,
): Promise<Vote | null> {
	if (!proposal.votingStartTime || !proposal.votingEndTime) return null
	const range = `start_time=${Date.parse(proposal.votingStartTime)}&end_time=${Date.parse(proposal.votingEndTime) + 60_000}`
	const id = String(proposal.id)
	for (let page = 0; page < PAGES; page++) {
		const res = await fetch(`${EXPLORER}/accountTxs/${address}?type=${VOTE_TYPES.join(',')}&${range}&limit=${PAGE}&skip=${page * PAGE}`, { signal: deadline(20_000, signal) })
		if (!res.ok) throw new Error(`The explorer API answered ${res.status}.`)
		const { data } = (await res.json()) as { data?: HistoryTx[] | null }
		for (const tx of data ?? []) {
			if (tx.code !== 0) continue
			// A tx may hold several votes; the last one on this proposal is the one that counted.
			const value = (tx.messages ?? [])
				.map((m) => m.value)
				.filter((v) => v.proposal_id === id && v.voter === address)
				.at(-1)
			const vote = value && voteOf(value, address)
			if (vote) return vote
		}
		if ((data?.length ?? 0) < PAGE) return null
	}
	throw new Error('Too many votes to read.')
}
