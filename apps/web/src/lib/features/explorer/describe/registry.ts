// Every message type the explorer can put in words, gathered from the module files, and the two ways the UI asks:
// labelOf (sync, for tables) and describe (async, for a transaction's page). A type no module knows still gets a
// readable label ('MsgUpdateParams' of exchange → 'Update exchange params') and its raw fields.
import { logIndex, signersOf, type ExplorerMessage, type ExplorerTx } from '../api'
import { specs as cosmos } from './cosmos'
import { specs as exchangeAccount } from './exchange-account'
import { specs as exchangeOrders } from './exchange-orders'
import { specs as gov } from './gov'
import { specs as ibc } from './ibc'
import { specs as injective } from './injective'
import { evmSender } from './injective-evm'
import { humanizeName, text } from './parts'
import { specs as peggy } from './peggy'
import { specs as staking } from './staking'
import type { AnyMsg, DescribeContext, Description, MsgSpec, Part, Value } from './types'
import { specs as wasm } from './wasm'

const SPECS: Record<string, MsgSpec> = { ...cosmos, ...staking, ...gov, ...exchangeOrders, ...exchangeAccount, ...wasm, ...ibc, ...peggy, ...injective }

/** A type URL without its leading slash: '/cosmos.bank.v1beta1.MsgSend' → 'cosmos.bank.v1beta1.MsgSend'. */
const typeKey = (type: string) => type.replace(/^\//, '')

/** A message as the explorer lists it ({ type, value }), as an AnyMsg. */
export const fromExplorer = (m: ExplorerMessage): AnyMsg => ({ type: typeKey(m.type), value: m.value ?? {} })

/** A nested message in its JSON Any form ({ '@type': '/…', …fields }), as an AnyMsg; undefined when it isn't one. */
export function fromAny(any: unknown): AnyMsg | undefined {
	if (!any || typeof any !== 'object' || Array.isArray(any)) return
	const { '@type': type, ...value } = any as Value
	return typeof type === 'string' ? { type: typeKey(type), value } : undefined
}

const specOf = (type: string): MsgSpec | undefined => SPECS[typeKey(type)]

/** 'cosmos.bank.v1beta1.MsgSend' → 'Send'; 'injective.exchange.v2.MsgUpdateParams' → 'Update exchange params'. */
function fallbackLabel(type: string): string {
	const parts = typeKey(type).split('.')
	const name = (parts.at(-1) ?? type).replace(/Compat$/, '')
	const module = parts.length >= 3 ? parts.at(-3) : undefined
	if (module && /^MsgUpdateParams$/.test(name)) return `Update ${module} params`
	return humanizeName(name)
}

/** The short action for a table row. An authz MsgExec reads as the first message it runs. */
export function labelOf(msg: AnyMsg): string {
	if (msg.type === 'cosmos.authz.v1beta1.MsgExec' || msg.type === 'cosmos.authz.v1beta1.MsgExecCompat') {
		const inner = Array.isArray(msg.value.msgs) ? fromAny(msg.value.msgs[0]) : undefined
		if (inner) return labelOf(inner)
	}
	const spec = specOf(msg.type)
	if (!spec) return fallbackLabel(msg.type)
	try {
		return typeof spec.label === 'function' ? spec.label(msg.value) : spec.label
	} catch {
		return fallbackLabel(msg.type)
	}
}

/**
 * A type's label with no message to read, for a sentence that names the type (an authz grant: "Allow … to place
 * limit order"). A label that depends on the message's fields ('Buy' / 'Sell') can't apply, so those read as the name.
 */
export function typeLabel(type: string): string {
	const label = specOf(type)?.label
	return typeof label === 'string' ? label : fallbackLabel(type)
}

/** The generic description: the label, no sentence; the view shows the raw fields. */
const generic = (msg: AnyMsg): Description => ({ title: labelOf(msg), summary: [], generic: true, value: msg.value })

/** One message in words. A describer that fails (a shape it didn't expect) falls back to the generic view. */
export async function describe(msg: AnyMsg, ctx: DescribeContext): Promise<Description> {
	const spec = specOf(msg.type)
	if (!spec?.describe) return generic(msg)
	try {
		return await spec.describe(msg.value, ctx)
	} catch (err) {
		if (import.meta.env.DEV) console.warn(`describe ${msg.type} failed`, err)
		return generic(msg)
	}
}

/** The context for a transaction's top-level message `index`, in `account`'s list when given. */
function contextFor(tx: ExplorerTx, index: number, account?: string): DescribeContext {
	const events = tx.logs?.find((l) => logIndex(l) === index)?.events ?? []
	const ctx: DescribeContext = { tx, account, msgIndex: index, events, describe: (msg) => describe(msg, ctx) }
	return ctx
}

/**
 * The context for a message outside any transaction (a governance proposal's messages): a successful, empty
 * transaction with no events, so describers say what the message would do and leave out what only events tell.
 */
export function standaloneContext(): DescribeContext {
	const tx: ExplorerTx = { hash: '', block_number: 0, block_unix_timestamp: 0, code: 0, error_log: '', memo: '', messages: [], logs: [] }
	const ctx: DescribeContext = { tx, msgIndex: 0, events: [], describe: (msg) => describe(msg, ctx) }
	return ctx
}

/** Every top-level message of a transaction, described (in order). */
export const describeTx = (tx: ExplorerTx): Promise<Description[]> => Promise.all((tx.messages ?? []).map((m, i) => describe(fromExplorer(m), contextFor(tx, i))))

/** A transaction in one sentence, for a list (`account`'s, when given): its first message's, and that message's action. */
export async function sentenceFor(tx: ExplorerTx, account?: string): Promise<{ title: string; parts: Part[] }> {
	const first = tx.messages?.[0]
	if (!first) return { title: '', parts: [text('–')] }
	const { summary, title } = await describe(fromExplorer(first), contextFor(tx, 0, account))
	return { title, parts: summary.length ? summary : [text(title)] }
}

/** Who sent a transaction, for a list: its signer, or an EVM transaction's own sender where the list has no signer. */
export const senderOf = (tx: ExplorerTx): string | undefined => signersOf(tx)[0] ?? evmSender(tx.messages?.[0]?.value ?? {})
