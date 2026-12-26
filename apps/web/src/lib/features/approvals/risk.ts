// How risky an approval or a grant is, in one plain sentence. An expiry soon is a fact, not a risk; an expired one has
// none (it can still be cleared).
import { msgTypeOf, ownName, timeOf, type Authorization, type GrantGroup } from './grants'
import type { Approval } from './types'

export type Level = 'high' | 'medium' | 'low'
export type Risk = { level: Level; why: string }

export const RANK: Record<Level, number> = { low: 0, medium: 1, high: 2 }
const worse = (a: Risk, b: Risk) => (RANK[b.level] > RANK[a.level] ? b : a)

/** Whether an approval or grant has expired (a time in the past). */
export const isExpired = (expiresAt: number | undefined, now = Date.now()) => expiresAt !== undefined && expiresAt <= now

export function approvalRisk(a: Approval, now = Date.now()): Risk {
	const name = a.spenderName ?? 'a contract nobody has named'
	if (isExpired(a.expiresAt, now)) return { level: 'low', why: 'Expired' }
	if (BigInt(a.balance) === 0n) return { level: 'low', why: 'You hold none now, but it would apply to what you receive' }
	if (!a.spenderIsContract) return { level: 'high', why: 'A personal wallet can take these at any time. Apps never need this.' }
	if (a.kind === 'operator' && !a.tokenId) return { level: a.spenderName ? 'low' : 'medium', why: `Every item, to ${name}` }
	if (a.unlimited) return { level: a.spenderName ? 'low' : 'medium', why: `Unlimited, to ${name}` }
	return { level: 'low', why: `Limited, to ${name}` }
}

// Message types that, granted without a limit, let the grantee move funds, act as the account anywhere, or hand its
// rights on.
const HIGH: [RegExp, string][] = [
	[/\.bank\.v1beta1\.Msg(Multi)?Send$/, 'May send any of your tokens, without a limit'],
	[/\.wasmx?\.v1\.MsgExecuteContract(Compat)?$/, 'May run any contract for you'],
	[/\.evm\.v1\.MsgEthereumTx$/, 'May make any EVM call for you'],
	[/\.authz\.v1beta1\.Msg(Grant|Exec)$/, 'May give your rights to others'],
	[/\.feegrant\.v1beta1\.MsgGrantAllowance$/, 'May let others spend your INJ on fees'],
	[/\.distribution\.v1beta1\.MsgSetWithdrawAddress$/, 'May send your staking rewards elsewhere'],
	[/\.transfer\.v1\.MsgTransfer$/, 'May send any of your tokens to other chains'],
	[/\.exchange\.v\w+\.Msg(Withdraw|ExternalTransfer|SubaccountTransfer)$/, 'May move your trading funds'],
]
const LOW: [RegExp, string][] = [
	[/\.gov\.v1(beta1)?\.MsgVote(Weighted)?$/, 'Only votes'],
	[/\.distribution\.v1beta1\.MsgWithdraw(DelegatorReward|ValidatorCommission)$/, 'Only claims rewards'],
]

/** '/cosmos.staking.v1beta1.MsgBeginRedelegate' → 'begin redelegate'. */
const verb = (msg: string) =>
	(msg.split('.').at(-1) ?? msg)
		.replace(/^Msg/, '')
		.replace(/([a-z])([A-Z])/g, '$1 $2')
		.toLowerCase()

/** One authorization's risk. */
export function authorizationRisk(auth: Authorization): Risk {
	const kind = auth['@type'].split('.').at(-1) ?? ''
	const msg = msgTypeOf(auth) ?? ''
	if (kind === 'GenericAuthorization') {
		const high = HIGH.find(([r]) => r.test(msg))
		if (high) return { level: 'high', why: high[1] }
		const low = LOW.find(([r]) => r.test(msg))
		if (low) return { level: 'low', why: low[1] }
		if (/\.exchange\./.test(msg)) return { level: 'medium', why: 'May trade for you' }
		return { level: 'medium', why: msg ? `May ${verb(msg)} for you` : 'May act for you' }
	}
	if (kind === 'SendAuthorization') {
		const limit = Array.isArray(auth.spend_limit) && auth.spend_limit.length > 0
		return limit ? { level: 'medium', why: 'May send your tokens, up to a limit' } : { level: 'high', why: 'May send your tokens, without a limit' }
	}
	if (kind === 'ContractExecutionAuthorization') return { level: 'medium', why: 'May run a contract for you' }
	if (kind === 'ContractMigrationAuthorization') return { level: 'high', why: 'May change a contract’s code for you' }
	if (kind === 'StakeAuthorization') return { level: 'medium', why: 'May change your staking' }
	if (kind === 'TransferAuthorization') return { level: 'medium', why: 'May send your tokens to other chains, up to a limit' }
	if (/\.exchange\./.test(msg) || kind.endsWith('Authz')) return { level: 'medium', why: 'May trade for you' }
	return { level: 'medium', why: 'May act for you' }
}

/** A grantee's risk: its worst grant, unless they're all this app's own or all expired. */
export function grantRisk(group: GrantGroup, now = Date.now()): Risk {
	if (group.expired) return { level: 'low', why: 'Expired' }
	if (group.own) return { level: 'low', why: ownName(group.grantee) }
	const running = group.grants.filter((g) => !isExpired(timeOf(g.expiration), now))
	return running.map((g) => authorizationRisk(g.authorization)).reduce(worse, { level: 'low', why: '' })
}
