// cosmos.group.v1: on-chain multisig groups, their policies and proposals. Registered but never used on mainnet, so
// the describers are simple: who, which group, what changes.
import { fromAny } from './registry'
import { addresses, anyMsgs, duration, int, json, maybe, objs, percent, seconds, strs } from './cosmos-util'
import { address, badge, code, row, rows, str, text, value } from './parts'
import type { DescribeContext, Description, DetailRow, Part, SpecMap, Tone, Value } from './types'

const group = (v: Value): Part[] => [text('group '), value(int(v, 'group_id') || '?')]
const proposal = (v: Value): Part[] => [text('group proposal '), value(int(v, 'proposal_id') || '?')]

/** A member request: its address and voting weight (weight 0 removes the member in an update). */
const memberItem = (m: Value, update: boolean): Description => {
	const weight = str(m, 'weight')
	if (update && /^0*(\.0*)?$/.test(weight)) return { title: 'Remove member', summary: [text('Remove '), address(str(m, 'address'))] }
	return {
		title: update ? 'Set member' : 'Add member',
		summary: [text(update ? 'Set ' : 'Add '), address(str(m, 'address')), text(update ? ' to weight ' : ' with weight '), value(weight || '0')],
		rows: rows(row('Metadata', !!str(m, 'metadata') && value(str(m, 'metadata')))),
	}
}

/** A ThresholdDecisionPolicy or PercentageDecisionPolicy (JSON Any) as rows. */
function policyRows(any: unknown): DetailRow[] {
	const policy = fromAny(any)
	if (!policy) return []
	const v = policy.value
	const windows = v.windows && typeof v.windows === 'object' ? (v.windows as Value) : undefined
	const passes =
		typeof v.threshold === 'string'
			? [text('A weight of '), value(v.threshold), text(' votes yes')]
			: typeof v.percentage === 'string'
				? [value(percent(v.percentage)), text(' of the weight votes yes')]
				: [json(v)]
	return rows(
		row('Passes when', passes),
		row('Voting period', maybe(duration(windows?.voting_period))),
		row('Execution delay', seconds(windows?.min_execution_period) !== 0 && maybe(duration(windows?.min_execution_period))),
	)
}

const VOTES: Record<string, [string, Tone]> = {
	VOTE_OPTION_YES: ['Yes', 'success'],
	VOTE_OPTION_ABSTAIN: ['Abstain', 'muted'],
	VOTE_OPTION_NO: ['No', 'destructive'],
	VOTE_OPTION_NO_WITH_VETO: ['No with veto', 'destructive'],
	'1': ['Yes', 'success'],
	'2': ['Abstain', 'muted'],
	'3': ['No', 'destructive'],
	'4': ['No with veto', 'destructive'],
}

/** EXEC_TRY: run the proposal's messages as soon as it passes. */
const execRow = (v: Value) => row('Execute', (v.exec === 'EXEC_TRY' || v.exec === 1) && value('As soon as it passes'))

const metadataRow = (v: Value, key = 'metadata') => row('Metadata', !!str(v, key) && code(str(v, key)))

export const groupSpecs: SpecMap = {
	'cosmos.group.v1.MsgCreateGroup': {
		label: 'Create group',
		describe: (v) => {
			const members = objs(v, 'members')
			return {
				title: 'Create group',
				summary: [text(`Create a group with ${members.length} member${members.length === 1 ? '' : 's'}`)],
				rows: rows(row('Admin', address(str(v, 'admin'))), metadataRow(v)),
				groups: [{ label: 'Members', items: members.map((m) => memberItem(m, false)) }],
			}
		},
	},
	'cosmos.group.v1.MsgCreateGroupWithPolicy': {
		label: 'Create group',
		describe: (v) => {
			const members = objs(v, 'members')
			return {
				title: 'Create group',
				summary: [text(`Create a group with ${members.length} member${members.length === 1 ? '' : 's'} and a policy`)],
				rows: rows(
					row('Admin', address(str(v, 'admin'))),
					...policyRows(v.decision_policy),
					row('Policy admin', v.group_policy_as_admin === true && value('The policy itself')),
					metadataRow(v, 'group_metadata'),
					row('Policy metadata', !!str(v, 'group_policy_metadata') && code(str(v, 'group_policy_metadata'))),
				),
				groups: [{ label: 'Members', items: members.map((m) => memberItem(m, false)) }],
			}
		},
	},
	'cosmos.group.v1.MsgUpdateGroupMembers': {
		label: 'Update group members',
		describe: (v) => {
			const updates = objs(v, 'member_updates')
			return {
				title: 'Update group members',
				summary: [text(`Update ${updates.length} member${updates.length === 1 ? '' : 's'} of `), ...group(v)],
				rows: rows(row('Admin', address(str(v, 'admin')))),
				groups: [{ label: 'Members', items: updates.map((m) => memberItem(m, true)) }],
			}
		},
	},
	'cosmos.group.v1.MsgUpdateGroupAdmin': {
		label: 'Change group admin',
		describe: (v) => ({
			title: 'Change group admin',
			summary: [text('Make '), address(str(v, 'new_admin')), text(' the admin of '), ...group(v)],
			rows: rows(row('Admin', address(str(v, 'admin')))),
		}),
	},
	'cosmos.group.v1.MsgUpdateGroupMetadata': {
		label: 'Update group metadata',
		describe: (v) => ({ title: 'Update group metadata', summary: [text('Update the metadata of '), ...group(v)], rows: rows(row('Admin', address(str(v, 'admin'))), metadataRow(v)) }),
	},
	'cosmos.group.v1.MsgLeaveGroup': {
		label: 'Leave group',
		describe: (v) => ({ title: 'Leave group', summary: [text('Leave '), ...group(v)], rows: rows(row('Member', address(str(v, 'address')))) }),
	},
	'cosmos.group.v1.MsgCreateGroupPolicy': {
		label: 'Create group policy',
		describe: (v) => ({
			title: 'Create group policy',
			summary: [text('Create a policy for '), ...group(v)],
			rows: rows(row('Admin', address(str(v, 'admin'))), ...policyRows(v.decision_policy), metadataRow(v)),
		}),
	},
	'cosmos.group.v1.MsgUpdateGroupPolicyAdmin': {
		label: 'Change policy admin',
		describe: (v) => ({
			title: 'Change policy admin',
			summary: [text('Make '), address(str(v, 'new_admin')), text(' the admin of policy '), address(str(v, 'group_policy_address'))],
			rows: rows(row('Admin', address(str(v, 'admin')))),
		}),
	},
	'cosmos.group.v1.MsgUpdateGroupPolicyDecisionPolicy': {
		label: 'Update decision policy',
		describe: (v) => ({
			title: 'Update decision policy',
			summary: [text('Change when policy '), address(str(v, 'group_policy_address')), text(' passes proposals')],
			rows: rows(row('Admin', address(str(v, 'admin'))), ...policyRows(v.decision_policy)),
		}),
	},
	'cosmos.group.v1.MsgUpdateGroupPolicyMetadata': {
		label: 'Update policy metadata',
		describe: (v) => ({
			title: 'Update policy metadata',
			summary: [text('Update the metadata of policy '), address(str(v, 'group_policy_address'))],
			rows: rows(row('Admin', address(str(v, 'admin'))), metadataRow(v)),
		}),
	},
	'cosmos.group.v1.MsgSubmitProposal': {
		label: 'Submit group proposal',
		describe: async (v, ctx: DescribeContext) => {
			const messages = await Promise.all(anyMsgs(v.messages).map((m) => ctx.describe(m)))
			const title = str(v, 'title')
			return {
				title: 'Submit group proposal',
				summary: [text('Propose '), ...(title ? [value(title)] : [text(`${messages.length} message${messages.length === 1 ? '' : 's'}`)]), text(' to '), address(str(v, 'group_policy_address'))],
				rows: rows(row('Proposers', addresses(strs(v, 'proposers'))), row('Summary', !!str(v, 'summary') && code(str(v, 'summary'))), execRow(v), metadataRow(v)),
				groups: messages.length ? [{ label: 'Messages', items: messages }] : undefined,
			}
		},
	},
	'cosmos.group.v1.MsgWithdrawProposal': {
		label: 'Withdraw group proposal',
		describe: (v) => ({ title: 'Withdraw group proposal', summary: [text('Withdraw '), ...proposal(v)], rows: rows(row('By', address(str(v, 'address')))) }),
	},
	'cosmos.group.v1.MsgVote': {
		label: 'Vote on group proposal',
		describe: (v) => {
			const [option, tone] = VOTES[String(v.option ?? '')] ?? [String(v.option ?? '?'), 'muted' as Tone]
			return {
				title: 'Vote on group proposal',
				summary: [text('Vote '), badge(option, tone), text(' on '), ...proposal(v)],
				rows: rows(row('Voter', address(str(v, 'voter'))), execRow(v), metadataRow(v)),
			}
		},
	},
	'cosmos.group.v1.MsgExec': {
		label: 'Execute group proposal',
		describe: (v) => ({ title: 'Execute group proposal', summary: [text('Execute '), ...proposal(v)], rows: rows(row('Executor', address(str(v, 'executor')))) }),
	},
}
