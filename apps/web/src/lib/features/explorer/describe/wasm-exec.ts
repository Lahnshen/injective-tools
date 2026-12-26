// Contract calls in words, in layers: a CW20 send whose hook a describer knows reads as that hook (CW20 sent to a pool
// with a swap hook is a swap); then the protocols this app knows and the token standards; then any other call as
// "Call <method> on <contract>", with its funds, its message and what its events say happened.
import type { ExplorerEvent } from '../api'
import { address, code, coins, fmtDec, row, rows, text, value } from './parts'
import type { DescribeContext, Description, DetailRow, Part, Value } from './types'
import { type Call, type Known, type Matcher, attr, humanizeKey, isAmount, known, lower, ownEvents, parseCall, received, wasmEvents } from './wasm-call'
import { buybackKnown, gridKnown, hydroKnown, lendingKnown, rfqKnown, swapKnown } from './wasm-protocols'
import { adapterKnown, cw20Hook, cw20Known, cw721Known, talisKnown } from './wasm-tokens'

/** Contract-bound describers first, then shapes; CW20 last, its send/burn/mint share names with other standards. */
const MATCHERS: Matcher[] = [adapterKnown, buybackKnown, hydroKnown, rfqKnown, swapKnown, lendingKnown, gridKnown, talisKnown, cw721Known, cw20Known]

/** What a CW20 send's hook can mean: the receiving contract's business, never another token transfer. */
const HOOK_MATCHERS: Matcher[] = [adapterKnown, swapKnown, lendingKnown]

const firstOf = (matchers: Matcher[], call: Call) => {
	for (const match of matchers) {
		const found = match(call)
		if (found) return found
	}
}

// --- Any other call -----------------------------------------------------------------------------------------------------

/** Attributes worth showing from an unknown contract's events: the numbers it reports moving. */
const NOTABLE = /amount|claimed|refund|reward/

/**
 * The called contract's own wasm events as Result rows: each event's action and the numbers it reports (in the
 * contract's base units: the tokens are in Received and in the transfers). Repeats are counted, not listed.
 */
function resultRows(events: ExplorerEvent[], { contract, method }: Call): DetailRow[] {
	const seen = new Map<string, { parts: Part[]; n: number }>()
	for (const e of wasmEvents(events, contract)) {
		const name = (e.type === 'wasm' ? attr(e, 'action') || attr(e, 'method') : e.type.slice('wasm-'.length)).split('/').pop() ?? ''
		if (!name) continue
		const hit = seen.get(name)
		if (hit) {
			hit.n++
			continue
		}
		const numbers = (e.attributes ?? []).filter((a) => NOTABLE.test(a.key) && isAmount(a.value)).slice(0, 3)
		// An event named after the method that reports no numbers says only what the summary says.
		if (name === method && numbers.length === 0) continue
		seen.set(name, {
			n: 1,
			parts: [value(humanizeKey(name), { title: name }), ...numbers.flatMap((a) => [text(`, ${lower(humanizeKey(a.key))} `), value(fmtDec(a.value), { title: a.value })])],
		})
	}
	return [...seen.values()].slice(0, 4).map(({ parts, n }) => row('Result', parts, n > 1 && text(` ×${n}`)))
}

/** 'Execute orders multiple' for a table when the method reads as a short action; 'Call contract' otherwise. */
function genericLabel(call: Call): string {
	const words = call.method ? humanizeKey(call.method) : ''
	return words && words.split(' ').length <= 4 ? words : 'Call contract'
}

function genericKnown(call: Call): Known {
	return known(genericLabel(call), ({ events }) => {
		const got = received(events, call.sender)
		return {
			title: 'Call contract',
			summary: [
				text('Call '),
				...(call.method ? [value(lower(humanizeKey(call.method)), { title: call.method }), text(' on ')] : []),
				address(call.contract),
				...(call.funds.length ? [text(' with '), ...coins(call.funds)] : []),
			],
			rows: rows(
				row('Contract', address(call.contract)),
				call.funds.length > 0 && row('Funds', coins(call.funds)),
				...resultRows(events, call),
				got.length > 0 && row('Received', coins(got)),
				row('Message', code(call.raw)),
			),
		}
	})
}

// --- Entry points (MsgExecuteContract, wasmx MsgExecuteContractCompat) --------------------------------------------------------

/** The describer for a call: its hook's when it is a CW20 send the hook describers know, else the first that knows it. */
function knownCall(call: Call): Known {
	const hook = cw20Hook(call)
	return (hook && firstOf(HOOK_MATCHERS, hook)) || firstOf(MATCHERS, call) || genericKnown(call)
}

/** The table label of a contract call: 'Swap', 'Send', 'Transfer NFT', the method ('Claim rewards'), or 'Call contract'. */
export const callLabel = (v: Value): string => knownCall(parseCall(v)).label

/** A contract call in words, with what its events say happened when the transaction succeeded. */
export const describeCall = (v: Value, ctx: DescribeContext): Promise<Description> | Description =>
	knownCall(parseCall(v)).describe({ ctx, events: ownEvents(v, ctx) })
