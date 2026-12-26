// Names and colors for vote options, and which statuses are open, shared by the list and the proposal page.
import type { ProposalStatus, VoteOption } from './types'

/** In the order a tally reads: Yes, No, No with veto, Abstain. `bar` fills a result bar, `text` colors the option's word. */
export const VOTE_OPTIONS: VoteOption[] = ['yes', 'no', 'veto', 'abstain']

export const VOTE: Record<VoteOption, { label: string; bar: string; text: string }> = {
	yes: { label: 'Yes', bar: 'bg-success', text: 'text-success' },
	no: { label: 'No', bar: 'bg-destructive', text: 'text-destructive' },
	veto: { label: 'No with veto', bar: 'bg-warning', text: 'text-warning' },
	abstain: { label: 'Abstain', bar: 'bg-muted-foreground/50', text: 'text-muted-foreground' },
}

/** Voting or collecting deposits: votes and deposits can still change. */
export const isActive = (status: ProposalStatus) => status === 'deposit' || status === 'voting'
