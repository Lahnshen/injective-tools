// Token standards spoken by many contracts, recognized by their message shapes: CW20 (fungible tokens: transfer, send,
// allowances…), CW721 (NFTs: transfer_nft, send_nft, approvals…), Injective's CW20 adapter (CW20 ⇄ bank denom), and
// the Talis marketplace's NFT orders.
import { CW20_ADAPTER } from './contracts'
import { address, amount, code, coins, row, rows, text, time, value } from './parts'
import type { Part, Value } from './types'
import {
	type Call,
	type Env,
	type Known,
	fromBase64,
	humanizeKey,
	isAmount,
	isStr,
	known,
	makeCall,
	parseJson,
	prettyJson,
	received,
	wholeUnits,
} from './wasm-call'

/** A CW20/CW721 allowance's expiry ({ at_height } | { at_time: ns } | { never }), as a row value. */
function expiry(v: unknown): Part[] {
	if (!v || typeof v !== 'object') return []
	const e = v as Value
	// Heights are JSON numbers (u64), times nanosecond strings.
	if (typeof e.at_height === 'number' || isAmount(e.at_height)) return [text('Block '), value(String(e.at_height))]
	if (isAmount(e.at_time)) return [time(Number(BigInt(wholeUnits(e.at_time)) / 1_000_000n))]
	return []
}

/** A hook message (base64 JSON) for the rows: its action and its fields when it has any. */
function hookRows(b64: unknown) {
	if (typeof b64 !== 'string') return []
	const decoded = fromBase64(b64)
	const parsed = decoded ? parseJson(decoded) : undefined
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return rows(!!decoded && row('Message', code(decoded)))
	const keys = Object.keys(parsed)
	const args = keys.length === 1 ? (parsed as Value)[keys[0]] : parsed
	const hasArgs = !!args && typeof args === 'object' && Object.keys(args).length > 0
	return rows(keys.length === 1 && row('Action', value(humanizeKey(keys[0]), { title: keys[0] })), hasArgs && row('Message', code(prettyJson(parsed))))
}

// --- CW20 ---------------------------------------------------------------------------------------------------------------

/** A CW20 `send` (or `send_from`) as the call its hook makes on the receiving contract, the tokens as its funds. */
export function cw20Hook(call: Call): Call | undefined {
	if (call.method !== 'send' && call.method !== 'send_from') return
	const { contract, amount: base, msg } = call.args
	if (!isStr(contract) || !isAmount(base) || typeof msg !== 'string') return
	const hook = fromBase64(msg)
	if (hook === undefined) return
	return makeCall(call.sender, contract, hook === '' ? {} : hook, [{ denom: `cw20:${call.contract}`, amount: wholeUnits(base) }])
}

/** CW20 messages, told apart from CW721 ones by their `amount`. */
export function cw20Known(call: Call): Known | undefined {
	const a = call.args
	if (!isAmount(a.amount)) return
	const token = amount(`cw20:${call.contract}`, wholeUnits(a.amount))
	const receivedRow = ({ events }: Env) => {
		const got = received(events, call.sender)
		return got.length > 0 && row('Received', coins(got))
	}
	switch (call.method) {
		case 'transfer':
			if (!isStr(a.recipient)) return
			return known('Send', () => ({ title: 'Send', summary: [text('Send '), token, text(' to '), address(a.recipient as string)] }))
		case 'transfer_from':
			if (!isStr(a.recipient) || !isStr(a.owner)) return
			return known('Send', () => ({
				title: 'Send from allowance',
				summary: [text('Send '), token, text(' from '), address(a.owner as string), text(' to '), address(a.recipient as string)],
			}))
		case 'send':
		case 'send_from':
			if (!isStr(a.contract)) return
			return known('Send', (env) => ({
				title: 'Send',
				summary: [text('Send '), token, ...(isStr(a.owner) ? [text(' from '), address(a.owner)] : []), text(' to '), address(a.contract as string)],
				rows: rows(...hookRows(a.msg), receivedRow(env)),
			}))
		case 'burn':
			return known('Burn', () => ({ title: 'Burn', summary: [text('Burn '), token] }))
		case 'burn_from':
			if (!isStr(a.owner)) return
			return known('Burn', () => ({ title: 'Burn', summary: [text('Burn '), token, text(' from '), address(a.owner as string)] }))
		case 'mint':
			if (!isStr(a.recipient)) return
			return known('Mint', () => ({ title: 'Mint', summary: [text('Mint '), token, text(' to '), address(a.recipient as string)] }))
		case 'increase_allowance':
		case 'decrease_allowance': {
			if (!isStr(a.spender)) return
			const more = call.method === 'increase_allowance'
			return known(more ? 'Approve' : 'Reduce allowance', () => ({
				title: more ? 'Increase allowance' : 'Decrease allowance',
				summary: more
					? [text('Allow '), address(a.spender as string), text(' to spend '), token, text(' more')]
					: [text('Lower the allowance of '), address(a.spender as string), text(' by '), token],
				rows: rows(row('Expires', expiry(a.expires))),
			}))
		}
	}
}

// --- CW721 --------------------------------------------------------------------------------------------------------------

/** 'NFT #12 of <collection>'. */
const nft = (call: Call, id: string): Part[] => [text('NFT '), value(`#${id}`, { mono: id.length > 12 }), text(' of '), address(call.contract)]

/** CW721 messages: every one names a token_id, an operator, or both. */
export function cw721Known(call: Call): Known | undefined {
	const a = call.args
	const id = typeof a.token_id === 'string' || typeof a.token_id === 'number' ? String(a.token_id) : ''
	switch (call.method) {
		case 'transfer_nft':
			if (!id || !isStr(a.recipient)) return
			return known('Transfer NFT', () => ({ title: 'Transfer NFT', summary: [text('Transfer '), ...nft(call, id), text(' to '), address(a.recipient as string)] }))
		case 'send_nft':
			if (!id || !isStr(a.contract)) return
			return known('Send NFT', () => ({ title: 'Send NFT', summary: [text('Send '), ...nft(call, id), text(' to '), address(a.contract as string)], rows: hookRows(a.msg) }))
		case 'approve':
			if (!id || !isStr(a.spender)) return
			return known('Approve NFT', () => ({
				title: 'Approve NFT',
				summary: [text('Allow '), address(a.spender as string), text(' to transfer '), ...nft(call, id)],
				rows: rows(row('Expires', expiry(a.expires))),
			}))
		case 'revoke':
			if (!id || !isStr(a.spender)) return
			return known('Revoke NFT approval', () => ({ title: 'Revoke NFT approval', summary: [text('Revoke the approval of '), address(a.spender as string), text(' for '), ...nft(call, id)] }))
		case 'approve_all':
			if (!isStr(a.operator)) return
			return known('Approve all NFTs', () => ({
				title: 'Approve all NFTs',
				summary: [text('Allow '), address(a.operator as string), text(' to transfer every NFT of '), address(call.contract)],
				rows: rows(row('Expires', expiry(a.expires))),
			}))
		case 'revoke_all':
			if (!isStr(a.operator)) return
			return known('Revoke NFT approvals', () => ({ title: 'Revoke NFT approvals', summary: [text('Revoke the approval of '), address(a.operator as string), text(' for '), address(call.contract)] }))
		case 'mint':
			if (!id || !isStr(a.owner)) return
			return known('Mint NFT', () => ({
				title: 'Mint NFT',
				summary: [text('Mint '), ...nft(call, id), text(' to '), address(a.owner as string)],
				rows: rows(isStr(a.token_uri) && row('Metadata', value(a.token_uri, { mono: true }))),
			}))
		case 'burn':
			if (!id) return
			return known('Burn NFT', () => ({ title: 'Burn NFT', summary: [text('Burn '), ...nft(call, id)] }))
	}
}

// --- Talis marketplace (CosmWasm) ----------------------------------------------------------------------------------------

/** Talis's NFT orders: { token_id, contract_address } with the price in funds (buy) or in the message (sell). */
export function talisKnown(call: Call): Known | undefined {
	const a = call.args
	const id = typeof a.token_id === 'string' ? a.token_id : ''
	if (!id || !isStr(a.contract_address)) return
	const token = nft({ ...call, contract: a.contract_address }, id)
	const on = [text(' on '), address(call.contract)]
	switch (call.method) {
		case 'buy_token':
			return known('Buy NFT', () => ({ title: 'Buy NFT', summary: [text('Buy '), ...token, ...(call.funds.length ? [text(' for '), ...coins(call.funds)] : []), ...on] }))
		case 'sell_token': {
			const price = (a.price as Value | undefined)?.native
			const asked = Array.isArray(price) ? price.flatMap((c) => (c && typeof c === 'object' && isAmount((c as Value).amount) && isStr((c as Value).denom) ? [c as { denom: string; amount: string }] : [])) : []
			return known('List NFT', () => ({ title: 'List NFT', summary: [text('List '), ...token, ...(asked.length ? [text(' for '), ...coins(asked)] : []), ...on] }))
		}
		case 'cancel_sell':
			return known('Cancel NFT listing', () => ({ title: 'Cancel NFT listing', summary: [text('Cancel the listing of '), ...token, ...on] }))
	}
}

// --- Injective's CW20 adapter ---------------------------------------------------------------------------------------------

/** The CW20 a factory/<adapter>/<cw20> denom stands for. */
const adapterCw20 = (denom: string) => (denom.startsWith(`factory/${CW20_ADAPTER}/`) ? denom.split('/')[2] : undefined)

/**
 * The adapter: CW20 sent to it comes back as its bank denom; the bank denom sent with redeem_and_transfer/send comes
 * back as the CW20; register_cw20_contract enables a CW20 (paid with a small INJ fee).
 */
export function adapterKnown(call: Call): Known | undefined {
	if (call.contract !== CW20_ADAPTER) return
	const a = call.args
	const funds = call.funds[0]
	if (call.method === 'register_cw20_contract' && isStr(a.addr)) {
		return known('Register CW20', () => ({
			title: 'Register CW20 token',
			summary: [text('Register '), address(a.addr as string), text(' with the CW20 adapter')],
			rows: rows(call.funds.length > 0 && row('Fee', coins(call.funds))),
		}))
	}
	if ((call.method === 'redeem_and_transfer' || call.method === 'redeem_and_send') && funds && adapterCw20(funds.denom)) {
		const to = isStr(a.recipient) ? a.recipient : call.sender
		return known('Convert', () => ({
			title: 'Convert to CW20',
			summary: [text('Convert '), amount(funds.denom, funds.amount), text(' from bank to CW20')],
			rows: rows(to !== call.sender && row('Recipient', address(to)), isStr(a.submessage) && row('Message', code(fromBase64(a.submessage) ?? a.submessage))),
		}))
	}
	// A CW20 sent to the adapter (its hook message is ignored).
	if (funds?.denom.startsWith('cw20:') && call.funds.length === 1) {
		return known('Convert', () => ({ title: 'Convert to bank', summary: [text('Convert '), amount(funds.denom, funds.amount), text(' from CW20 to bank')] }))
	}
}
