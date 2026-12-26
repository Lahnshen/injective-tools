// What an authz grant or a fee allowance permits, in words: "send up to 5 INJ", "place spot limit orders on
// INJ/USDT", "execute <contract>", "up to 1 INJ every 1 day". MsgGrant and MsgGrantAllowance put these in a sentence.
import { fromAny } from './registry'
import { actionOf, addresses, date, duration, exchangeAuthz, int, joined, json, objs, strs, typeLabel } from './cosmos-util'
import { address, asCoin, asCoins, coin, coins, fmtDec, market, obj, row, rows, str, subaccount, text, value } from './parts'
import type { DetailRow, Group, Part, Value } from './types'

/** The tail of "Allow <grantee> to …", the details, and nested items when one grant covers several things. */
export type Terms = { what: Part[]; rows: DetailRow[]; groups?: Group[] }

/** 'AUTHORIZATION_TYPE_DELEGATE' (or its enum number) → the verb. */
const STAKE_VERBS: Record<string, string> = {
	AUTHORIZATION_TYPE_DELEGATE: 'stake',
	AUTHORIZATION_TYPE_UNDELEGATE: 'unstake',
	AUTHORIZATION_TYPE_REDELEGATE: 'move stake',
	AUTHORIZATION_TYPE_CANCEL_UNBONDING_DELEGATION: 'cancel unstaking',
	'1': 'stake',
	'2': 'unstake',
	'3': 'move stake',
	'4': 'cancel unstaking',
}

const upTo = (list: Part[]): Part[] => (list.length ? [text(' up to '), ...list] : [])
const markets = (ids: string[]): Part[] => joined(ids.map((id) => [market(id)]), ', ')

/** ' on INJ/USDT' for one market, ' on 3 markets' for several (listed in a row). */
const onMarkets = (ids: string[]): Part[] => (ids.length === 1 ? [text(' on '), market(ids[0])] : ids.length > 1 ? [text(` on ${ids.length} markets`)] : [])

/** An authz authorization (JSON Any: { '@type', …fields }) as terms, for `grantee`. */
export function authorizationTerms(any: unknown, grantee: string): Terms {
	const auth = fromAny(any)
	if (!auth) return { what: [text('act for the granter')], rows: [] }
	const v = auth.value
	const name = auth.type.split('.').at(-1) ?? auth.type

	switch (name) {
		case 'GenericAuthorization': {
			const msg = str(v, 'msg')
			// This kind of grant has no limit of its own: for sending, that's everything the account holds.
			const what = /\.bank\.v1beta1\.Msg(Multi)?Send$/.test(msg) ? 'send any amount of any token' : msg ? actionOf(msg) : 'act for the granter'
			return { what: [text(what)], rows: rows(row('Message type', !!msg && value(msg, { mono: true }))) }
		}
		case 'SendAuthorization': {
			const allow = strs(v, 'allow_list')
			return {
				what: [text('send'), ...upTo(coins(asCoins(v.spend_limit))), ...(allow.length === 1 ? (allow[0] === grantee ? [text(' to itself')] : [text(' to '), address(allow[0])]) : [])],
				rows: rows(allow.length > 1 && row('Only to', addresses(allow))),
			}
		}
		case 'StakeAuthorization': {
			const type = String(v.authorization_type ?? '')
			const max = asCoin(v.max_tokens)
			return {
				what: [text(STAKE_VERBS[type] ?? 'stake'), ...upTo(max ? [coin(max)] : [])],
				rows: rows(row('Validators', addresses(strs(obj(v, 'allow_list'), 'address'))), row('Except validators', addresses(strs(obj(v, 'deny_list'), 'address')))),
			}
		}
		case 'ContractExecutionAuthorization':
		case 'ContractMigrationAuthorization':
			return contractTerms(name === 'ContractExecutionAuthorization' ? 'execute' : 'migrate', objs(v, 'grants'))
		case 'StoreCodeAuthorization':
			return { what: [text('upload contract code')], rows: rows(row('Code', json(v.grants))) }
		case 'TransferAuthorization':
			return transferTerms(objs(v, 'allocations'))
		case 'GenericExchangeAuthorization': {
			const msg = str(v, 'msg')
			return {
				what: [text(msg ? actionOf(msg) : 'trade'), ...upTo(coins(asCoins(v.spend_limit)))],
				rows: rows(row('Message type', !!msg && value(msg, { mono: true }))),
			}
		}
		// Injective exchange authorizations (v1beta1 and v2 share names): a subaccount and the markets it may trade.
		case 'BatchUpdateOrdersAuthz': {
			const spot = strs(v, 'spot_markets')
			const derivative = strs(v, 'derivative_markets')
			return {
				what: [text(exchangeAuthz(name)!), ...onMarkets([...spot, ...derivative])],
				rows: rows(
					row('Subaccount', !!str(v, 'subaccount_id') && subaccount(str(v, 'subaccount_id'))),
					spot.length + derivative.length > 1 && row('Spot markets', markets(spot)),
					spot.length + derivative.length > 1 && row('Derivative markets', markets(derivative)),
				),
			}
		}
	}
	const verb = exchangeAuthz(name)
	if (verb) {
		const ids = strs(v, 'market_ids')
		return {
			what: [text(verb), ...onMarkets(ids)],
			rows: rows(row('Subaccount', !!str(v, 'subaccount_id') && subaccount(str(v, 'subaccount_id'))), ids.length > 1 && row('Markets', markets(ids))),
		}
	}
	return { what: [text('use '), value(name)], rows: rows(row('Authorization', json(v))) }
}

/** A CosmWasm grant's limit (calls, funds) and filter (which messages) as rows. */
function contractGrantRows(g: Value): DetailRow[] {
	const limit = fromAny(g.limit)
	const filter = fromAny(g.filter)
	const out: DetailRow[] = []
	if (limit) {
		const calls = int(limit.value, 'remaining') || int(limit.value, 'calls_remaining')
		out.push(row('Calls allowed', !!calls && value(fmtDec(calls))), row('Funds allowed', coins(asCoins(limit.value.amounts))))
	}
	if (filter) {
		const kind = filter.type.split('.').at(-1)
		if (kind === 'AllowAllMessagesFilter') out.push(row('Messages', value('Any')))
		else if (kind === 'AcceptedMessageKeysFilter') out.push(row('Messages', joined(strs(filter.value, 'keys').map((k) => [value(k, { mono: true })]), ', ')))
		else out.push(row('Messages', json(strs(filter.value, 'messages').map(decodeMessage))))
	}
	return rows(...out)
}

/** An AcceptedMessagesFilter message: raw JSON bytes, which the API gives as base64. */
function decodeMessage(b64: string): unknown {
	try {
		return JSON.parse(atob(b64))
	} catch {
		return b64
	}
}

function contractTerms(verb: 'execute' | 'migrate', grants: Value[]): Terms {
	if (grants.length === 1) return { what: [text(`${verb} `), address(str(grants[0], 'contract'))], rows: contractGrantRows(grants[0]) }
	const title = verb === 'execute' ? 'Execute' : 'Migrate'
	return {
		what: [text(`${verb} ${grants.length} contracts`)],
		rows: [],
		groups: [{ label: 'Contracts', items: grants.map((g) => ({ title, summary: [text(`${title} `), address(str(g, 'contract'))], rows: contractGrantRows(g) })) }],
	}
}

/** An IBC TransferAuthorization allocation: its channel, limit and allowed receivers (other chains' addresses). */
function allocationRows(a: Value): DetailRow[] {
	return rows(
		row('Channel', value(`${str(a, 'source_port') || 'transfer'}/${str(a, 'source_channel')}`, { mono: true })),
		row('Only to', joined(strs(a, 'allow_list').map((r) => [value(r, { mono: true })]), ', ')),
		row('Allowed packet data', joined(strs(a, 'allowed_packet_data').map((d) => [value(d, { mono: true })]), ', ')),
	)
}

function transferTerms(allocations: Value[]): Terms {
	if (allocations.length === 1) {
		return { what: [text('transfer over IBC'), ...upTo(coins(asCoins(allocations[0].spend_limit)))], rows: allocationRows(allocations[0]) }
	}
	return {
		what: [text(`transfer over IBC on ${allocations.length} channels`)],
		rows: [],
		groups: [
			{
				label: 'Channels',
				items: allocations.map((a) => ({ title: 'Transfer', summary: [text('Transfer over IBC'), ...upTo(coins(asCoins(a.spend_limit)))], rows: allocationRows(a) })),
			},
		],
	}
}

/** A fee allowance (BasicAllowance, PeriodicAllowance, AllowedMsgAllowance wrapping either) as the tail of "Pay fees for <grantee>…". */
export function allowanceTerms(any: unknown): { limit: Part[]; rows: DetailRow[] } {
	const allowance = fromAny(any)
	if (!allowance) return { limit: [], rows: [] }
	const v = allowance.value
	switch (allowance.type.split('.').at(-1)) {
		case 'BasicAllowance':
			return { limit: upTo(coins(asCoins(v.spend_limit))), rows: rows(row('Expires', date(v.expiration) ?? value('Never'))) }
		case 'PeriodicAllowance': {
			const basic = obj(v, 'basic')
			const every = duration(v.period)
			return {
				limit: [...upTo(coins(asCoins(v.period_spend_limit))), ...(every ? [text(` every ${every}`)] : [])],
				rows: rows(
					row('Total limit', coins(asCoins(basic?.spend_limit))),
					row('Expires', date(basic?.expiration) ?? value('Never')),
					row('Next reset', date(v.period_reset)),
				),
			}
		}
		case 'AllowedMsgAllowance': {
			const inner = allowanceTerms(v.allowance)
			const allowed = strs(v, 'allowed_messages')
			return { limit: inner.limit, rows: [...inner.rows, ...rows(allowed.length > 0 && row('Only for', text(allowed.map(typeLabel).join(', '))))] }
		}
	}
	return { limit: [], rows: rows(row('Allowance', json(v))) }
}
