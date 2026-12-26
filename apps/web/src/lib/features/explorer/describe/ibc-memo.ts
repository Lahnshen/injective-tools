// An ICS-20 transfer's memo in words. JSON memos are instructions for middleware on the receiving chain: packet
// forwarding ({ forward }) or a contract call (IBC hooks' { wasm }, e.g. Skip Go's swap_and_action); those get a
// one-line hint and their JSON, pretty. Any other memo shows as written.
import { channelChain, onChain } from './ibc-chains'
import { jsonObject } from './ibc-packets'
import { address, amount, code, obj, row, rows, str, text, value } from './parts'
import type { DetailRow, Part, Value } from './types'

/** An address that may be Injective's (linked, named) or another chain's (plain mono text). */
export const accountPart = (a: string): Part => (/^inj1[02-9ac-hj-np-z]+$/.test(a) ? address(a) : value(shortForeign(a), { mono: true, title: a }))

/** Another chain's address (osmo1…, 0x…) shortened like an Injective one ('osmo1abcd…uvwxyz'); it links nowhere here. */
function shortForeign(a: string): string {
	if (a.length <= 24) return a
	const head = a.startsWith('0x') ? 6 : a.indexOf('1') + 5
	return `${a.slice(0, head)}…${a.slice(-6)}`
}

/** A nested memo object, also when a middleware nests it as a JSON string ({ "next": "{\"forward\":…}" }). */
const nested = (v: Value | undefined, key: string): Value | undefined => obj(v, key) ?? jsonObject(str(v, key))

/**
 * What a JSON memo asks for. `local`: the memo runs on Injective (a received packet), so its channels are Injective's
 * (their chain can be named) and its denoms are Injective's (amounts can be shown).
 */
async function memoHint(memo: Value, local: boolean): Promise<Part[]> {
	const forward = nested(memo, 'forward')
	if (forward) {
		const channel = str(forward, 'channel')
		const chain = local ? await channelChain(str(forward, 'port') || 'transfer', channel) : undefined
		const again = nested(nested(forward, 'next'), 'forward') ? [text(', then forward again')] : []
		return [text('Forward to '), accountPart(str(forward, 'receiver')), ...onChain(chain, channel), ...again]
	}
	const wasm = nested(memo, 'wasm')
	if (!wasm) return []
	const msg = nested(wasm, 'msg')
	const swap = obj(msg, 'swap_and_action')
	if (swap) return swapHint(swap, local)
	const action = Object.keys(msg ?? {})[0]
	return [text('Execute contract '), accountPart(str(wasm, 'contract')), ...(action ? [text(' with '), value(action, { mono: true })] : [])]
}

/** Skip Go's entry point: swap what arrives, then do the post-swap action (send it, or send it on over IBC). */
async function swapHint(swap: Value, local: boolean): Promise<Part[]> {
	const min = obj(obj(swap, 'min_asset'), 'native')
	const head =
		local && min && str(min, 'denom') && /^\d+$/.test(str(min, 'amount'))
			? [text('Swap to at least '), amount(str(min, 'denom'), str(min, 'amount'))]
			: [text('Swap')]
	const post = obj(swap, 'post_swap_action')
	const send = obj(post, 'transfer')
	if (send) return [...head, text(', then send to '), accountPart(str(send, 'to_address'))]
	const ibc = obj(obj(post, 'ibc_transfer'), 'ibc_info')
	if (ibc) {
		const channel = str(ibc, 'source_channel')
		const where = local ? onChain(await channelChain('transfer', channel), channel) : [text(' over IBC')]
		return [...head, text(', then send to '), accountPart(str(ibc, 'receiver')), ...where]
	}
	const other = Object.keys(post ?? {})[0]
	return other ? [...head, text(`, then ${other.replace(/_/g, ' ')}`)] : head
}

/** The memo's rows: 'Memo action' (when the memo is an instruction we know) and 'Memo'. [] for an empty memo. */
export async function memoRows(memo: string, local: boolean): Promise<DetailRow[]> {
	const m = memo.trim()
	if (!m) return []
	const json = jsonObject(m)
	if (!json) return [row('Memo', m.length > 80 || m.includes('\n') ? code(m) : value(m))]
	const hint = await memoHint(json, local).catch((): Part[] => [])
	return rows(row('Memo action', hint), row('Memo', code(JSON.stringify(json, null, 2))))
}
