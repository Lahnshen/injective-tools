// Describers for the Cosmos SDK base modules: bank, authz, feegrant here; vesting, upgrade, crisis, circuit,
// consensus, NFT, auth, mint and evidence in cosmos-other.ts; groups in cosmos-group.ts. (Staking, distribution,
// slashing and gov have their own files.)
import type { Coin } from '../api'
import { allowanceTerms, authorizationTerms } from './cosmos-authz'
import { groupSpecs } from './cosmos-group'
import { otherSpecs } from './cosmos-other'
import { actionOf, actions, anyMsgs, date, objs, paramsSpec, signerOf, strs } from './cosmos-util'
import { tokenInfo } from './lookups'
import { address, asCoins, coins, note, obj, payments, row, rows, str, text, value } from './parts'
import { fromAny, labelOf } from './registry'
import type { AnyMsg, DescribeContext, Description, Part, SpecMap, Value } from './types'

/** "Send 5 INJ to <to>" ("Send to <to>" when the coins are missing). */
const sendSentence = (amount: Coin[], to: string): Part[] => [text(amount.length ? 'Send ' : 'Send to '), ...coins(amount), ...(amount.length ? [text(' to ')] : []), address(to)]
/** The same payment in the list of the account it pays: "Receive 5 INJ from <from>". */
const receiveSentence = (amount: Coin[], from: string): Part[] => [text(amount.length ? 'Receive ' : 'Receive from '), ...coins(amount), ...(amount.length ? [text(' from ')] : []), address(from)]

/** Coins added up per denom (a multi-send's outputs). Undefined if an amount isn't an integer. */
function sum(lists: Coin[][]): Coin[] | undefined {
	const total = new Map<string, bigint>()
	try {
		for (const c of lists.flat()) total.set(c.denom, (total.get(c.denom) ?? 0n) + BigInt(c.amount))
	} catch {
		return
	}
	return [...total].map(([denom, amount]) => ({ denom, amount: String(amount) }))
}

/**
 * authz MsgExec: the grantee runs messages for the granter. Each one is described in the 'Messages' group; exactly one
 * is this message itself (its sentence, rows and groups, then who ran it), so the page reads as the real action and
 * doesn't say it twice.
 */
async function describeExec(grantee: string, msgs: AnyMsg[], ctx: DescribeContext): Promise<Description> {
	const inner = await Promise.all(msgs.map((m) => ctx.describe(m)))
	const execRows = rows(row('Executed by', !!grantee && [address(grantee), note(' with a grant')]))
	if (inner.length === 1) {
		const [only] = inner
		// A message no describer knows keeps its raw fields, in the group.
		if (only.generic) return { title: only.title, summary: only.summary, rows: execRows, groups: [{ label: 'Messages', items: inner }] }
		return { ...only, rows: [...(only.rows ?? []), ...execRows] }
	}
	const groups = inner.length ? [{ label: 'Messages', items: inner }] : undefined
	// Several messages: name the account they act for when they all act for the same one.
	const signers = new Set(msgs.map((m) => signerOf(m.value)))
	const [signer] = signers
	return {
		title: `Run ${inner.length} messages`,
		summary: [text(inner.length ? actions(inner.map((d) => d.title)) : 'Run no messages'), ...(signers.size === 1 && signer ? [text(' on behalf of '), address(signer)] : [])],
		rows: execRows,
		groups,
	}
}

/** MsgExecCompat carries its messages as JSON strings (for EIP-712 signing). */
function compatMsgs(msgs: unknown): AnyMsg[] {
	return strs({ msgs }, 'msgs').flatMap((s) => {
		try {
			const m = fromAny(JSON.parse(s))
			return m ? [m] : []
		} catch {
			return []
		}
	})
}

/** A token's symbol for a sentence that names a token without an amount (bank send-enabled flags). */
async function tokenName(denom: string): Promise<Part> {
	const token = await tokenInfo(denom).catch(() => undefined)
	return value(token?.symbol || denom, { title: denom, mono: !token?.symbol })
}

const bankSpecs: SpecMap = {
	'cosmos.bank.v1beta1.MsgSend': {
		label: 'Send',
		describe: (v, { account }) => {
			const [from, to] = [str(v, 'from_address'), str(v, 'to_address')]
			const received = account === to && from !== to
			return {
				title: received ? 'Receive' : 'Send',
				summary: received ? receiveSentence(asCoins(v.amount), from) : sendSentence(asCoins(v.amount), to),
				rows: rows(row('From', address(from))),
			}
		},
	},
	'cosmos.bank.v1beta1.MsgMultiSend': {
		label: (v) => (new Set(objs(v, 'outputs').map((o) => str(o, 'address'))).size === 1 ? 'Send' : 'Send to many'),
		describe: (v, { account }) => {
			const inputs = objs(v, 'inputs')
			const outputs = objs(v, 'outputs')
			const received = sum(outputs.filter((o) => str(o, 'address') === account).map((o) => asCoins(o.coins)))
			if (received?.length && !inputs.some((i) => str(i, 'address') === account)) return { title: 'Receive', summary: receiveSentence(received, str(inputs[0], 'address')) }
			const from = rows(row('From', inputs.flatMap((input, i) => [...(i ? [text(', ')] : []), address(str(input, 'address'))])))
			const total = sum(outputs.map((o) => asCoins(o.coins)))
			const recipients = new Set(outputs.map((o) => str(o, 'address')))
			if (recipients.size === 1 && total) return { title: 'Send', summary: sendSentence(total, str(outputs[0], 'address')), rows: from }
			return {
				title: 'Send to many',
				summary: [text('Send '), ...(total?.length ? [...coins(total), text(' ')] : []), text(`to ${recipients.size.toLocaleString('en-US')} addresses`)],
				rows: from,
				groups: [payments('Recipients', outputs.map((o) => ({ to: str(o, 'address'), coins: asCoins(o.coins) })))],
			}
		},
	},
	'cosmos.bank.v1beta1.MsgSetSendEnabled': {
		label: 'Set token transfers',
		describe: async (v) => {
			const flags = objs(v, 'send_enabled')
			const names = await Promise.all(flags.map((f) => tokenName(str(f, 'denom'))))
			const items: Description[] = flags.map((f, i) => {
				const verb = f.enabled === true ? 'Enable' : 'Disable'
				return { title: `${verb} transfers`, summary: [text(`${verb} transfers of `), names[i]] }
			})
			const reset = await Promise.all(strs(v, 'use_default_for').map(tokenName))
			return {
				title: 'Set token transfers',
				summary: items.length === 1 ? items[0].summary : [text(`Change transfers of ${items.length + reset.length} tokens`)],
				rows: rows(row('Authority', address(str(v, 'authority'))), row('Back to default', reset.flatMap((p, i) => (i ? [text(', '), p] : [p])))),
				groups: items.length > 1 ? [{ label: 'Tokens', items }] : undefined,
			}
		},
	},
	'cosmos.bank.v1beta1.MsgUpdateParams': paramsSpec('bank'),
}

const authzSpecs: SpecMap = {
	'cosmos.authz.v1beta1.MsgExec': {
		// The registry labels an exec by its first message; this is for an exec with none it can read.
		label: 'Run messages',
		describe: (v, ctx) => describeExec(str(v, 'grantee'), anyMsgs(v.msgs), ctx),
	},
	'cosmos.authz.v1beta1.MsgExecCompat': {
		// The registry can't read the first message of a compat exec (a JSON string): label it here.
		label: (v) => {
			const [first] = compatMsgs(v.msgs)
			return first ? labelOf(first) : 'Run messages'
		},
		describe: (v, ctx) => describeExec(str(v, 'grantee'), compatMsgs(v.msgs), ctx),
	},
	'cosmos.authz.v1beta1.MsgGrant': {
		label: 'Grant permission',
		describe: (v) => {
			const grant = obj(v, 'grant')
			const terms = authorizationTerms(grant?.authorization, str(v, 'grantee'))
			return {
				title: 'Grant permission',
				summary: [text('Allow '), address(str(v, 'grantee')), text(' to '), ...terms.what],
				rows: rows(row('Granter', address(str(v, 'granter'))), row('Expires', date(grant?.expiration) ?? value('Never')), ...terms.rows),
				groups: terms.groups,
			}
		},
	},
	'cosmos.authz.v1beta1.MsgRevoke': {
		label: 'Revoke permission',
		describe: (v) => {
			const msg = str(v, 'msg_type_url')
			return {
				title: 'Revoke permission',
				summary: [text('Revoke '), address(str(v, 'grantee')), text(`'s permission to ${msg ? actionOf(msg) : 'act'}`)],
				rows: rows(row('Granter', address(str(v, 'granter'))), row('Message type', !!msg && value(msg, { mono: true }))),
			}
		},
	},
}

const feegrantSpecs: SpecMap = {
	'cosmos.feegrant.v1beta1.MsgGrantAllowance': {
		label: 'Grant fee allowance',
		describe: (v: Value) => {
			const terms = allowanceTerms(v.allowance)
			return {
				title: 'Grant fee allowance',
				summary: [text('Pay fees for '), address(str(v, 'grantee')), ...terms.limit],
				rows: rows(row('Granter', address(str(v, 'granter'))), ...terms.rows),
			}
		},
	},
	'cosmos.feegrant.v1beta1.MsgRevokeAllowance': {
		label: 'Revoke fee allowance',
		describe: (v) => ({
			title: 'Revoke fee allowance',
			summary: [text('Stop paying fees for '), address(str(v, 'grantee'))],
			rows: rows(row('Granter', address(str(v, 'granter')))),
		}),
	},
	'cosmos.feegrant.v1beta1.MsgPruneAllowances': {
		label: 'Prune fee allowances',
		describe: (v) => ({ title: 'Prune fee allowances', summary: [text('Remove expired fee allowances')], rows: rows(row('By', address(str(v, 'pruner')))) }),
	},
}

export const specs: SpecMap = { ...bankSpecs, ...authzSpecs, ...feegrantSpecs, ...groupSpecs, ...otherSpecs }
