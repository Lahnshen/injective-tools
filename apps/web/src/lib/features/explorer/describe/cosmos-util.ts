// Small helpers the Cosmos base-module describers share: field readers, dates and durations in words, message type
// URLs as actions, and the generic "Update <module> params" spec.
import { fromAny, typeLabel } from './registry'
import { address, code, fmtDec, list, row, rows, shiftDec, str, text, time, value } from './parts'
import type { AnyMsg, MsgSpec, Part, Value } from './types'

/** A list field's strings. */
export const strs = (v: Value | undefined, key: string): string[] => list(v, key).filter((x): x is string => typeof x === 'string')

/** A list field's objects. */
export const objs = (v: Value | undefined, key: string): Value[] =>
	list(v, key).filter((x): x is Value => !!x && typeof x === 'object' && !Array.isArray(x))

/** An integer field (uint64s come as strings, small ints as numbers), as a string; '' when missing. */
export function int(v: Value | undefined, key: string): string {
	const x = v?.[key]
	if (typeof x === 'number' && Number.isFinite(x)) return String(x)
	return typeof x === 'string' && /^\d+$/.test(x) ? x : ''
}

/** 'Place limit order' → 'place limit order', for the middle of a sentence; acronyms ('IBC transfer') stay. */
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s)

/** A message type's action label: '/cosmos.bank.v1beta1.MsgSend' → 'Send'. */
export { typeLabel }

// Exchange messages whose label depends on their fields ('Buy', 'Swap'), as what a grant of the type allows.
const EXCHANGE_VERBS: Record<string, string> = {
	MsgCreateSpotLimitOrder: 'place spot limit orders',
	MsgCreateSpotMarketOrder: 'place spot market orders',
	MsgBatchCreateSpotLimitOrders: 'place spot limit orders in batches',
	MsgCancelSpotOrder: 'cancel spot orders',
	MsgBatchCancelSpotOrders: 'cancel spot orders in batches',
	MsgCreateDerivativeLimitOrder: 'place derivative limit orders',
	MsgCreateDerivativeMarketOrder: 'place derivative market orders',
	MsgBatchCreateDerivativeLimitOrders: 'place derivative limit orders in batches',
	MsgCancelDerivativeOrder: 'cancel derivative orders',
	MsgBatchCancelDerivativeOrders: 'cancel derivative orders in batches',
	MsgBatchUpdateOrders: 'place and cancel orders in batches',
	MsgPrivilegedExecuteContract: 'call contracts with trading funds',
}

/** What a message type does, mid-sentence: '/cosmos.bank.v1beta1.MsgSend' → 'send'. */
export const actionOf = (typeUrl: string) => EXCHANGE_VERBS[typeUrl.split('.').at(-1) ?? ''] ?? lowerFirst(typeLabel(typeUrl))

/** What one of the exchange's own authorizations allows: 'CreateSpotLimitOrderAuthz' → 'place spot limit orders'. */
export const exchangeAuthz = (name: string): string | undefined => (name.endsWith('Authz') ? EXCHANGE_VERBS[`Msg${name.slice(0, -5)}`] : undefined)

/** Parts joined for a sentence or a row: a, b and c. */
export function joined(items: Part[][], last = ' and '): Part[] {
	return items.flatMap((parts, i) => (i === 0 ? parts : [text(i === items.length - 1 ? last : ', '), ...parts]))
}

/** What several messages do, by their titles, in one line: "Claim rewards, stake and 2 more", "Vote 3 times". */
export function actions(titles: string[]): string {
	const kinds = [...new Set(titles)]
	if (kinds.length === 1) return titles.length === 1 ? kinds[0] : `${kinds[0]} ${titles.length} times`
	const named = kinds.length > 3 ? kinds.slice(0, 2) : kinds
	const rest = titles.filter((t) => !named.includes(t)).length
	const words = [named[0], ...named.slice(1).map(lowerFirst), ...(rest ? [`${rest} more`] : [])]
	return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
}

/** Addresses joined with commas (for rows). */
export const addresses = (list: string[]): Part[] => joined(list.map((a) => [address(a)]), ', ')

/** A time as ms since the epoch: an RFC 3339 string, unix seconds (string or number), or { seconds }. The zero time is none. */
function toMs(t: unknown): number | undefined {
	if (t && typeof t === 'object' && 'seconds' in t) return toMs((t as { seconds: unknown }).seconds)
	if (typeof t === 'number' || (typeof t === 'string' && /^\d+$/.test(t))) {
		const s = Number(t)
		return s > 0 ? s * 1000 : undefined
	}
	if (typeof t !== 'string') return
	const ms = Date.parse(t)
	// Protobuf's zero Timestamp ('0001-01-01T00:00:00Z') means "not set".
	return Number.isNaN(ms) || ms <= 0 ? undefined : ms
}

/** A date and time. Undefined when unset. */
export function date(t: unknown): Part | undefined {
	const ms = toMs(t)
	return ms === undefined ? undefined : time(ms)
}

/** Unix seconds plus a number of seconds, as a date part (vesting periods). */
export const dateAfter = (startSeconds: bigint, plusSeconds: bigint) => date(String(startSeconds + plusSeconds))

/** Seconds of a protobuf Duration: '86400s', '0.5s', { seconds }. */
export function seconds(d: unknown): number | undefined {
	if (d && typeof d === 'object' && 'seconds' in d) return seconds(`${(d as { seconds: unknown }).seconds}s`)
	const m = typeof d === 'string' ? /^(\d+(?:\.\d+)?)s?$/.exec(d.trim()) : undefined
	return m ? Number(m[1]) : undefined
}

const plural = (n: number, unit: string) => `${n.toLocaleString('en-US')} ${unit}${n === 1 ? '' : 's'}`

/** A duration in words, in the largest whole unit: '1 day', '21 days', '36 hours', '90 seconds'. */
export function duration(d: unknown): string | undefined {
	const s = seconds(d)
	if (s === undefined) return
	if (s >= 86_400 && s % 86_400 === 0) return plural(s / 86_400, 'day')
	if (s >= 3600 && s % 3600 === 0) return plural(s / 3600, 'hour')
	if (s >= 60 && s % 60 === 0) return plural(s / 60, 'minute')
	return plural(s, 'second')
}

/** The account a message acts for (its signer field), when it names one. */
const SIGNER_KEYS = ['sender', 'from_address', 'delegator_address', 'granter', 'voter', 'depositor', 'proposer', 'admin', 'authority', 'creator', 'owner', 'signer', 'executor', 'validator_address', 'submitter', 'address']
export function signerOf(v: Value): string | undefined {
	for (const key of SIGNER_KEYS) if (typeof v[key] === 'string' && v[key]) return v[key] as string
}

/** Nested messages in their JSON Any form ({ '@type', … }) as AnyMsgs; anything else is skipped. */
export const anyMsgs = (msgs: unknown): AnyMsg[] => (Array.isArray(msgs) ? msgs.map(fromAny).filter((m): m is AnyMsg => !!m) : [])

/** A decimal fraction as a percentage: '0.5' → '50%'. */
export const percent = (fraction: string) => `${fmtDec(shiftDec(fraction, 2), 4)}%`

/** A value part for optional text: undefined when there is none. */
export const maybe = (s: string | undefined): Part | undefined => (s ? value(s) : undefined)

/** Pretty JSON for a code row. */
export const json = (v: unknown) => code(JSON.stringify(v, null, 2))

/** MsgUpdateParams of a module: who changed what, the new params as JSON. */
export function paramsSpec(module: string): MsgSpec {
	const label = `Update ${module} params`
	return {
		label,
		describe: (v) => {
			// Most carry one `params` object; consensus carries its sections side by side (unchanged ones null).
			const rest = Object.fromEntries(Object.entries(v).filter(([k, x]) => k !== 'authority' && x !== null && x !== undefined))
			const authority = str(v, 'authority')
			const body = Object.keys(rest).length === 1 && rest.params ? rest.params : rest
			return { title: label, summary: [], rows: rows(row('Authority', !!authority && address(authority)), row('Params', json(body))) }
		},
	}
}
