// Describers for staking (delegations, validators), distribution (rewards, commission, community pool) and slashing
// (unjail). What a message did beyond its fields comes from its events: delegating, undelegating and redelegating
// first pay out the pending rewards (withdraw_rewards), and an unbonding says when the tokens come back (unbond).
import { blockPath } from '../links'
import { address, asCoin, asCoins, code, coin, coins, fmtDec, link, obj, row, rows, str, text, value } from './parts'
import { addr, date, eventCoins, eventsOf, json, paidTo, pct } from './staking-util'
import type { DescribeContext, Description, DetailRow, MsgSpec, Part, SpecMap, Value } from './types'

const BOND_DENOM = 'inj'

/** A staking message's bond amount ({ denom, amount }) for a sentence; nothing when it's missing. */
const bondParts = (v: Value): Part[] => {
	const c = asCoin(v.amount)
	return c ? [coin(c)] : []
}

/**
 * The rewards a message paid out to `delegator` from `validators` (withdraw_rewards events), and where they went when
 * the delegator has set a withdraw address.
 */
function rewardRows(ctx: DescribeContext, delegator: string, validators: string[], label = 'Rewards claimed'): DetailRow[] {
	const events = eventsOf(ctx, 'withdraw_rewards', { delegator, validator: validators })
	const claimed = eventCoins(events)
	if (!claimed.length) return []
	const to = paidTo(ctx, delegator, events.map((a) => a.amount))
	return rows(row(label, coins(claimed)), row('Paid to', addr(to ?? '')))
}

/** A module's MsgUpdateParams: the authority (the governance module) and the new params as JSON. */
export function updateParams(module: string): MsgSpec {
	const label = `Update ${module} params`
	return {
		label,
		describe: (v) => ({
			title: label,
			summary: [],
			rows: rows(row('Authority', addr(str(v, 'authority'))), row('Params', obj(v, 'params') && code(json(v.params)))),
		}),
	}
}

// --- Staking ----------------------------------------------------------------------------------------------------------

function delegate(v: Value, ctx: DescribeContext): Description {
	const delegator = str(v, 'delegator_address')
	const validator = str(v, 'validator_address')
	return {
		title: 'Stake',
		summary: [text('Stake '), ...bondParts(v), text(' with '), address(validator)],
		rows: rows(row('Staker', addr(delegator)), ...rewardRows(ctx, delegator, [validator])),
	}
}

function undelegate(v: Value, ctx: DescribeContext): Description {
	const delegator = str(v, 'delegator_address')
	const validator = str(v, 'validator_address')
	const unbond = eventsOf(ctx, 'unbond', { delegator, validator })[0]
	// Shares round down: the tokens actually unbonding can be a few base units less than asked.
	const unbonding = unbond && asCoins(unbond.amount)[0]
	return {
		title: 'Unstake',
		summary: [text('Unstake '), ...bondParts(v), text(' from '), address(validator)],
		rows: rows(
			row('Available', unbond?.completion_time ? date(unbond.completion_time) : undefined),
			row('Unstaking', unbonding && unbonding.amount !== asCoin(v.amount)?.amount && coin(unbonding)),
			row('Staker', addr(delegator)),
			...rewardRows(ctx, delegator, [validator]),
		),
	}
}

function redelegate(v: Value, ctx: DescribeContext): Description {
	const delegator = str(v, 'delegator_address')
	const src = str(v, 'validator_src_address')
	const dst = str(v, 'validator_dst_address')
	const moved = eventsOf(ctx, 'redelegate', { source_validator: src, destination_validator: dst })[0]
	return {
		title: 'Move stake',
		summary: [text('Move '), ...bondParts(v), text(' from '), address(src), text(' to '), address(dst)],
		rows: rows(
			// date() leaves out the zero time: the move completed at once (the source validator wasn't bonded).
			row('Completes', moved?.completion_time ? date(moved.completion_time) : undefined),
			row('Staker', addr(delegator)),
			...rewardRows(ctx, delegator, [src, dst]),
		),
	}
}

function cancelUnbonding(v: Value, ctx: DescribeContext): Description {
	const delegator = str(v, 'delegator_address')
	const validator = str(v, 'validator_address')
	const height = str(v, 'creation_height')
	return {
		title: 'Cancel unstaking',
		summary: [text('Cancel unstaking of '), ...bondParts(v), text(' from '), address(validator)],
		rows: rows(
			row('Staker', addr(delegator)),
			row('Unstaked in block', /^\d+$/.test(height) && link(blockPath(height), fmtDec(height))),
			...rewardRows(ctx, delegator, [validator]),
		),
	}
}

// Injective's addition: hand a delegation to another account without unbonding it.
function transferDelegation(v: Value, ctx: DescribeContext): Description {
	const delegator = str(v, 'delegator_address')
	const validator = str(v, 'validator_address')
	const receiver = str(v, 'receiver_address')
	return {
		title: 'Transfer stake',
		summary: [text('Transfer a '), ...bondParts(v), text(' stake with '), address(validator), text(' to '), address(receiver)],
		rows: rows(
			row('From', addr(delegator)),
			...rewardRows(ctx, delegator, [validator]),
			// The receiver's pending rewards on that validator are paid out too, before their delegation grows.
			...rewardRows(ctx, receiver, [validator], "Receiver's rewards claimed"),
		),
	}
}

// The fields an edit leaves unchanged hold this placeholder.
const UNCHANGED = '[do-not-modify]'

/** A validator's description fields (website, identity…) as rows, without the unchanged ones. */
function profileRows(d: Value | undefined): DetailRow[] {
	const field = (key: string) => {
		const s = str(d, key).trim()
		return s === UNCHANGED ? '' : s
	}
	const website = field('website')
	const identity = field('identity')
	const contact = field('security_contact')
	const details = field('details')
	return rows(
		row('Website', !!website && (/^https?:\/\/\S+$/.test(website) ? link(website, website.replace(/^https?:\/\//, '').replace(/\/$/, '')) : value(website))),
		row('Identity', !!identity && value(identity, { mono: true })),
		row('Security contact', !!contact && value(contact)),
		row('Details', !!details && text(details)),
	)
}

/** Min self-delegation, in base units of the bond token. */
const minSelfRow = (v: Value) => {
	const amount = str(v, 'min_self_delegation')
	return row('Least own stake', /^\d+$/.test(amount) && coin({ denom: asCoin(v.value)?.denom ?? BOND_DENOM, amount }))
}

function createValidator(v: Value): Description {
	const validator = str(v, 'validator_address')
	const moniker = str(obj(v, 'description'), 'moniker').trim()
	const commission = obj(v, 'commission')
	const self = asCoin(v.value)
	const key = str(obj(v, 'pubkey'), 'key')
	return {
		title: 'Create validator',
		summary: [text('Create validator '), moniker ? value(moniker) : address(validator), ...(self ? [text(' with a stake of its own of '), coin(self)] : [])],
		rows: rows(
			row('Validator', addr(validator)),
			row('Commission', pct(str(commission, 'rate'))),
			row('Max commission', pct(str(commission, 'max_rate'))),
			row('Max daily change', pct(str(commission, 'max_change_rate'))),
			minSelfRow(v),
			...profileRows(obj(v, 'description')),
			row('Operator account', addr(str(v, 'delegator_address'))),
			row('Consensus key', !!key && value(key, { mono: true })),
		),
	}
}

function editValidator(v: Value): Description {
	const moniker = str(obj(v, 'description'), 'moniker').trim()
	return {
		title: 'Edit validator',
		summary: [text('Edit validator '), address(str(v, 'validator_address'))],
		rows: rows(
			row('Moniker', !!moniker && moniker !== UNCHANGED && value(moniker)),
			row('Commission', pct(str(v, 'commission_rate'))),
			minSelfRow(v),
			...profileRows(obj(v, 'description')),
		),
	}
}

// --- Distribution -------------------------------------------------------------------------------------------------------

function withdrawRewards(v: Value, ctx: DescribeContext): Description {
	const delegator = str(v, 'delegator_address')
	const validator = str(v, 'validator_address')
	return {
		title: 'Claim rewards',
		summary: [text('Claim rewards from '), address(validator)],
		rows: rows(...rewardRows(ctx, delegator, [validator], 'Claimed'), row('Staker', addr(delegator))),
	}
}

function withdrawCommission(v: Value, ctx: DescribeContext): Description {
	// withdraw_commission doesn't name the validator: inside an authz exec claiming for several, the amounts can't be
	// told apart, so the row is left out.
	const events = eventsOf(ctx, 'withdraw_commission')
	const claimed = events.length === 1 ? eventCoins(events) : []
	return {
		title: 'Claim commission',
		summary: [text('Claim commission of '), address(str(v, 'validator_address'))],
		rows: rows(row('Claimed', coins(claimed))),
	}
}

function setWithdrawAddress(v: Value): Description {
	return {
		title: 'Set reward address',
		summary: [text('Send future rewards to '), address(str(v, 'withdraw_address'))],
		rows: rows(row('Staker', addr(str(v, 'delegator_address')))),
	}
}

function fundCommunityPool(v: Value): Description {
	return {
		title: 'Fund community pool',
		summary: [text('Fund the community pool with '), ...coins(asCoins(v.amount))],
		rows: rows(row('Depositor', addr(str(v, 'depositor')))),
	}
}

function communityPoolSpend(v: Value): Description {
	const amount = asCoins(v.amount)
	const recipient = str(v, 'recipient')
	return {
		title: 'Spend community pool',
		summary: amount.length
			? [text('Send '), ...coins(amount), text(' from the community pool to '), address(recipient)]
			: [text('Pay '), address(recipient), text(' from the community pool')],
		rows: rows(row('Authority', addr(str(v, 'authority')))),
	}
}

function depositValidatorRewards(v: Value): Description {
	return {
		title: 'Fund validator rewards',
		summary: [text('Add '), ...coins(asCoins(v.amount)), text(' to the rewards of '), address(str(v, 'validator_address'))],
		rows: rows(row('Depositor', addr(str(v, 'depositor')))),
	}
}

export const specs: SpecMap = {
	'cosmos.staking.v1beta1.MsgDelegate': { label: 'Stake', describe: delegate },
	'cosmos.staking.v1beta1.MsgUndelegate': { label: 'Unstake', describe: undelegate },
	'cosmos.staking.v1beta1.MsgBeginRedelegate': { label: 'Move stake', describe: redelegate },
	'cosmos.staking.v1beta1.MsgCancelUnbondingDelegation': { label: 'Cancel unstaking', describe: cancelUnbonding },
	'cosmos.staking.v1beta1.MsgTransferDelegation': { label: 'Transfer stake', describe: transferDelegation },
	'cosmos.staking.v1beta1.MsgCreateValidator': { label: 'Create validator', describe: createValidator },
	'cosmos.staking.v1beta1.MsgEditValidator': { label: 'Edit validator', describe: editValidator },
	'cosmos.staking.v1beta1.MsgUpdateParams': updateParams('staking'),

	'cosmos.distribution.v1beta1.MsgWithdrawDelegatorReward': { label: 'Claim rewards', describe: withdrawRewards },
	'cosmos.distribution.v1beta1.MsgWithdrawValidatorCommission': { label: 'Claim commission', describe: withdrawCommission },
	'cosmos.distribution.v1beta1.MsgSetWithdrawAddress': { label: 'Set reward address', describe: setWithdrawAddress },
	'cosmos.distribution.v1beta1.MsgFundCommunityPool': { label: 'Fund community pool', describe: fundCommunityPool },
	'cosmos.distribution.v1beta1.MsgCommunityPoolSpend': { label: 'Spend community pool', describe: communityPoolSpend },
	'cosmos.distribution.v1beta1.MsgDepositValidatorRewardsPool': { label: 'Fund validator rewards', describe: depositValidatorRewards },
	'cosmos.distribution.v1beta1.MsgUpdateParams': updateParams('distribution'),

	'cosmos.slashing.v1beta1.MsgUnjail': {
		label: 'Unjail',
		describe: (v) => ({ title: 'Unjail', summary: [text('Unjail '), address(str(v, 'validator_addr'))] }),
	},
	'cosmos.slashing.v1beta1.MsgUpdateParams': updateParams('slashing'),
}
