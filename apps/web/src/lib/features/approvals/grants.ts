// Authz grants and fee allowances, read from the LCD in the browser: which this account gave (and, for fee allowances,
// which it received), grouped by who holds them, with what revoking each takes.
import { RFQ_CONTRACT } from '$lib/features/rfq/config'
import { lcd } from '$lib/injective/rpc'

export type Authorization = { '@type': string } & Record<string, unknown>
export type Grant = { granter: string; grantee: string; authorization: Authorization; expiration?: string | null }
export type FeeAllowance = { granter: string; grantee: string; allowance: Authorization }

/** Every grant to one grantee: one row on the page. */
export type GrantGroup = {
	grantee: string
	/** Given by this app's own one-click trading (RFQ). */
	own: boolean
	grants: Grant[]
	/** The soonest expiry of the grants still running (ms); undefined when one of them never expires. */
	expiresAt?: number
	/** All of them expired: nothing to fear, only to clear. */
	expired: boolean
}

/** What this app calls its own grantees: TrueCurrent's contract, and the key each browser keeps. */
export const ownName = (grantee: string) => (grantee === RFQ_CONTRACT ? 'TrueCurrent’s contract (one-click trading)' : 'One-click trading key (this app)')

const typeName = (any: { '@type'?: unknown }) => String(any['@type'] ?? '').split('.').at(-1) ?? ''

/** ms of an RFC 3339 time; undefined for none (never expires) or one that doesn't parse. */
export function timeOf(value: unknown): number | undefined {
	if (typeof value !== 'string' || !value) return undefined
	const ms = Date.parse(value)
	return Number.isFinite(ms) ? ms : undefined
}

/**
 * A grant of this app's one-click trading: to the RFQ contract itself, or to a session key that may only execute the RFQ
 * contract (features/rfq/session.ts gives exactly those).
 */
function ownGrant(g: Grant): boolean {
	if (g.grantee === RFQ_CONTRACT) return true
	if (typeName(g.authorization) !== 'ContractExecutionAuthorization') return false
	const list = Array.isArray(g.authorization.grants) ? (g.authorization.grants as { contract?: unknown }[]) : []
	return list.length > 0 && list.every((c) => c.contract === RFQ_CONTRACT)
}

/** The grants by grantee, in the order their grantees first appear. */
export function groupGrants(grants: Grant[], now = Date.now()): GrantGroup[] {
	const byGrantee = new Map<string, Grant[]>()
	for (const g of grants) byGrantee.set(g.grantee, [...(byGrantee.get(g.grantee) ?? []), g])
	return [...byGrantee].map(([grantee, list]) => {
		const running = list.filter((g) => (timeOf(g.expiration) ?? Infinity) > now)
		const never = running.some((g) => timeOf(g.expiration) === undefined)
		const times = running.map((g) => timeOf(g.expiration)).filter((t): t is number => t !== undefined)
		return {
			grantee,
			own: list.every(ownGrant),
			grants: list,
			expiresAt: never || !times.length ? undefined : Math.min(...times),
			expired: running.length === 0,
		}
	})
}

/** The grantees of this app's own trading, for naming their fee allowances too. */
export const ownGrantees = (groups: GrantGroup[]) => new Set(groups.filter((g) => g.own).map((g) => g.grantee))

const STAKE_MSGS: Record<string, string> = {
	AUTHORIZATION_TYPE_DELEGATE: '/cosmos.staking.v1beta1.MsgDelegate',
	AUTHORIZATION_TYPE_UNDELEGATE: '/cosmos.staking.v1beta1.MsgUndelegate',
	AUTHORIZATION_TYPE_REDELEGATE: '/cosmos.staking.v1beta1.MsgBeginRedelegate',
	AUTHORIZATION_TYPE_CANCEL_UNBONDING_DELEGATION: '/cosmos.staking.v1beta1.MsgCancelUnbondingDelegation',
}

/**
 * The message type a grant covers: what MsgRevoke names to take it back (the chain keys grants by it). Undefined for an
 * authorization this app doesn't know.
 */
export function msgTypeOf(auth: Authorization): string | undefined {
	const type = auth['@type']
	const name = typeName(auth)
	switch (name) {
		case 'GenericAuthorization':
		case 'GenericExchangeAuthorization':
			return typeof auth.msg === 'string' && auth.msg ? auth.msg : undefined
		case 'SendAuthorization':
			return '/cosmos.bank.v1beta1.MsgSend'
		case 'StakeAuthorization':
			return STAKE_MSGS[String(auth.authorization_type)]
		case 'ContractExecutionAuthorization':
			return '/cosmwasm.wasm.v1.MsgExecuteContract'
		case 'ContractMigrationAuthorization':
			return '/cosmwasm.wasm.v1.MsgMigrateContract'
		case 'StoreCodeAuthorization':
			return '/cosmwasm.wasm.v1.MsgStoreCode'
		case 'TransferAuthorization':
			return '/ibc.applications.transfer.v1.MsgTransfer'
	}
	// Injective's exchange authorizations: /injective.exchange.v2.CreateSpotLimitOrderAuthz covers …v2.MsgCreateSpotLimitOrder.
	if (name.endsWith('Authz') && type.startsWith('/injective.exchange.')) return `${type.slice(0, type.lastIndexOf('.'))}.Msg${name.slice(0, -5)}`
	return undefined
}

/** A fee allowance's facts: what's left (undefined: no limit), per what period, until when, for which messages only. */
export type AllowanceFacts = { left?: { denom: string; amount: string }[]; period?: unknown; expiresAt?: number; only: string[] }

const coinList = (v: unknown) =>
	Array.isArray(v) ? (v as { denom?: unknown; amount?: unknown }[]).filter((c) => typeof c.denom === 'string' && typeof c.amount === 'string').map((c) => ({ denom: c.denom as string, amount: c.amount as string })) : undefined

export function allowanceFacts(any: unknown): AllowanceFacts {
	const a = (any ?? {}) as Authorization
	switch (typeName(a)) {
		case 'BasicAllowance': {
			const left = coinList(a.spend_limit)
			return { left: left?.length ? left : undefined, expiresAt: timeOf(a.expiration), only: [] }
		}
		case 'PeriodicAllowance': {
			const basic = (a.basic ?? {}) as Authorization
			const left = coinList(a.period_can_spend)
			return { left: left?.length ? left : undefined, period: a.period, expiresAt: timeOf(basic.expiration), only: [] }
		}
		case 'AllowedMsgAllowance': {
			const inner = allowanceFacts(a.allowance)
			const only = Array.isArray(a.allowed_messages) ? a.allowed_messages.filter((m): m is string => typeof m === 'string') : []
			return { ...inner, only }
		}
	}
	return { only: [] }
}

type Page<K extends string, T> = Record<K, T[]> & { pagination?: { next_key?: string | null } | null }

/** Every page of a paginated LCD list, 100 at a time. */
async function pages<K extends string, T>(path: string, key: K, signal?: AbortSignal): Promise<T[]> {
	const out: T[] = []
	let next: string | undefined
	do {
		const q = new URLSearchParams({ 'pagination.limit': '100' })
		if (next) q.set('pagination.key', next)
		const page = await lcd<Page<K, T>>(`${path}?${q}`, { signal })
		out.push(...(page[key] ?? []))
		next = page.pagination?.next_key ?? undefined
	} while (next)
	return out
}

/** The grants `address` gave. (Who gave grants to it can't be asked: public nodes refuse that query.) */
export const loadGrants = (address: string, signal?: AbortSignal) => pages<'grants', Grant>(`/cosmos/authz/v1beta1/grants/granter/${address}`, 'grants', signal)

/** The fee allowances `address` gave and received. */
export async function loadFeeAllowances(address: string, signal?: AbortSignal): Promise<{ given: FeeAllowance[]; received: FeeAllowance[] }> {
	const [given, received] = await Promise.all([
		pages<'allowances', FeeAllowance>(`/cosmos/feegrant/v1beta1/issued/${address}`, 'allowances', signal),
		pages<'allowances', FeeAllowance>(`/cosmos/feegrant/v1beta1/allowances/${address}`, 'allowances', signal),
	])
	return { given, received }
}
