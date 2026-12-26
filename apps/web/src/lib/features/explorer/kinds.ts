// What a transaction is busy with, by its first message (an authz exec by the first message it runs): the parts of a
// block's bar and the rows of an account's "Active in". Pure.
import type { ExplorerMessage, ExplorerTx } from './api'

export type Kind = 'trading' | 'oracle' | 'transfer' | 'contract' | 'evm' | 'bridge' | 'stake' | 'governance' | 'other'

export const KIND_LABELS: Record<Kind, string> = {
	trading: 'Trading',
	oracle: 'Prices',
	transfer: 'Transfers',
	contract: 'Contracts',
	evm: 'EVM',
	bridge: 'Bridge',
	stake: 'Staking',
	governance: 'Governance',
	other: 'Other',
}

/** '/injective.exchange.v1beta1.MsgDeposit' → 'injective.exchange.v1beta1.MsgDeposit'. */
const typeOf = (t: string) => t.replace(/^\//, '')

/** The message an authz exec runs first (its own type when it runs none). */
function unwrap(m: ExplorerMessage): string {
	const type = typeOf(m.type)
	if (!type.endsWith('authz.v1beta1.MsgExec')) return type
	const inner = (m.value?.msgs as { '@type'?: string; type_url?: string }[] | undefined)?.[0]
	return typeOf(inner?.['@type'] ?? inner?.type_url ?? type)
}

/** The kind of a message type. */
export function kindOfType(type: string): Kind {
	const t = typeOf(type)
	const name = t.split('.').at(-1) ?? ''
	if (t.startsWith('injective.exchange.')) return /^Msg(Deposit|Withdraw|SubaccountTransfer|ExternalTransfer)$/.test(name) ? 'transfer' : 'trading'
	if (t.startsWith('injective.evm.')) return 'evm'
	if (t.startsWith('cosmwasm.') || t.startsWith('injective.wasmx.')) return 'contract'
	if (t.startsWith('cosmos.bank.') || t.startsWith('ibc.applications.transfer.') || t === 'injective.peggy.v1.MsgSendToEth') return 'transfer'
	if (t.startsWith('injective.oracle.')) return 'oracle'
	if (t.startsWith('ibc.core.') || t.startsWith('injective.peggy.')) return 'bridge'
	if (t.startsWith('cosmos.staking.') || t.startsWith('cosmos.distribution.') || t.startsWith('cosmos.slashing.')) return 'stake'
	if (t.startsWith('cosmos.gov.')) return 'governance'
	return 'other'
}

export const kindOf = (tx: ExplorerTx): Kind => (tx.messages?.[0] ? kindOfType(unwrap(tx.messages[0])) : 'other')

export type KindCount = { kind: Kind; count: number }

/**
 * How many of each kind, most first, at most `max` parts: what doesn't fit goes into "Other" (the last part), so a bar
 * with seven colours has seven parts at most.
 */
export function kindCounts(txs: ExplorerTx[], max = 7): KindCount[] {
	const counts = new Map<Kind, number>()
	for (const tx of txs) counts.set(kindOf(tx), (counts.get(kindOf(tx)) ?? 0) + 1)
	const sorted = [...counts].map(([kind, count]) => ({ kind, count })).sort((a, b) => b.count - a.count)
	const named = sorted.filter((k) => k.kind !== 'other')
	const other = sorted.find((k) => k.kind === 'other')?.count ?? 0
	const fits = named.length + (other ? 1 : 0) <= max
	const kept = fits ? named : named.slice(0, max - 1)
	const rest = other + (fits ? 0 : named.slice(max - 1).reduce((sum, k) => sum + k.count, 0))
	return rest ? [...kept, { kind: 'other', count: rest }] : kept
}

/** Whether a transaction's kind is one of a part's: "Other" takes in the kinds that didn't get a part of their own. */
export function inPart(tx: ExplorerTx, part: Kind, parts: KindCount[]): boolean {
	const kind = kindOf(tx)
	return part === 'other' ? kind === 'other' || !parts.some((p) => p.kind === kind) : kind === part
}
