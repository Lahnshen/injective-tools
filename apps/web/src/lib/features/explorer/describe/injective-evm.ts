// MsgEthereumTx: an Injective EVM transaction wrapped in a Cosmos one. The signed EVM transaction (`raw`) says it all:
// a plain INJ send, a contract creation, wINJ wrapping, the standard ERC-20 calls, NFTs (nft-calls.ts), a trade
// (evm-trades.ts), USDC to or from another network (cctp.ts), or any other contract call. Kept short: the rich EVM view (logs, token transfers, names) is the EVM transaction page's.
import {
	bytesToHex,
	decodeFunctionData,
	erc20Abi,
	erc721Abi,
	getAddress,
	getContractAddress,
	isHex,
	maxUint256,
	parseTransaction,
	type Address,
	type Hex,
} from 'viem'
import { WINJ_ADDRESS } from '$lib/features/wrap/winj'
import { USDC_DENOM } from '$lib/injective/config'
import { methodName, signatureOf } from '../signatures'
import { bridgeCall, bridgeSummary, type BridgeCall } from './cctp'
import { tradeKind, tradeOf, type TradeKind } from './evm-trades'
import { eventsOf, listed, pick, pickStr, plural, tokenAmount, tokenName, updateParams } from './injective-common'
import { nftSend, type NftSend } from './nft-calls'
import { address, amount, id, obj, row, rows, text, value } from './parts'
import { permit2Call, permit2Summary, type Permit2Call } from './permit2'
import type { DescribeContext, Description, Part, SpecMap, Value } from './types'
import { called, humanizeKey } from './wasm-call'

const EVM = 'injective.evm.v1'

/** What an EVM transaction carries, whichever form the message has. */
type EvmCall = { from?: Address; to?: Address; value: bigint; input: Hex; nonce?: number }

/** Bytes as the explorer gives them: 0x hex, or base64. */
function bytesOf(s: string): Hex | undefined {
	if (!s) return
	if (isHex(s)) return s
	try {
		return bytesToHex(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)))
	} catch {
		return undefined
	}
}

/** A 20-byte address field (base64 or hex) as a checksummed 0x address. */
function addressOf(s: string): Address | undefined {
	const hex = bytesOf(s)
	return hex && hex.length === 42 ? getAddress(hex) : undefined
}

/** Who sent a MsgEthereumTx, from its fields. */
export const evmSender = (v: Value): Address | undefined => addressOf(pickStr(v, 'from')) ?? addressOf(pickStr(v, 'deprecated_from', 'deprecatedFrom'))

const bigintOf = (x: unknown): bigint => {
	try {
		return typeof x === 'string' || typeof x === 'number' ? BigInt(x) : 0n
	} catch {
		return 0n
	}
}

/**
 * The EVM transaction of a message: decoded from `raw` (the signed transaction), or, for messages from before `raw`,
 * read from `data` (the transaction's fields as an Any). Sync, so labels can use it.
 */
function evmCall(v: Value): EvmCall | undefined {
	const from = evmSender(v)
	const raw = bytesOf(pickStr(v, 'raw'))
	if (raw && raw.length > 2) {
		try {
			const t = parseTransaction(raw)
			return { from, to: t.to ? getAddress(t.to) : undefined, value: t.value ?? 0n, input: t.data ?? '0x', nonce: t.nonce }
		} catch {
			return undefined
		}
	}
	const data = obj(v, 'data')
	if (!data) return
	const to = pickStr(data, 'to')
	return {
		from,
		to: to && isHex(to) && to.length === 42 ? getAddress(to) : undefined,
		value: bigintOf(pick(data, 'value', 'amount')),
		input: bytesOf(pickStr(data, 'data', 'input')) ?? '0x',
		nonce: pickStr(data, 'nonce') ? Number(pickStr(data, 'nonce')) : undefined,
	}
}

/** What the transaction does, from its call data. */
type Action =
	| { kind: 'send' | 'create' | 'wrap' | 'call' | TradeKind }
	| { kind: 'unwrap'; amount: bigint }
	| { kind: 'transfer'; from?: Address; to: Address; amount: bigint }
	| { kind: 'approve'; spender: Address; amount: bigint }
	| Permit2Call
	| BridgeCall
	| ({ kind: 'nft' } & NftSend)
	| { kind: 'operator'; operator: Address; approved: boolean }

const WINJ = getAddress(WINJ_ADDRESS)
const DEPOSIT = '0xd0e30db0' // deposit(): wrap the INJ sent
const WITHDRAW = '0x2e1a7d4d' // withdraw(uint256): unwrap
const APPROVE_ALL = '0xa22cb465' // setApprovalForAll(operator, approved), of ERC-721 and ERC-1155

function actionOf(c: EvmCall): Action {
	if (!c.to) return { kind: 'create' }
	if (c.input === '0x') return { kind: 'send' }
	const selector = c.input.slice(0, 10).toLowerCase() as Hex
	if (c.to === WINJ && selector === DEPOSIT) return { kind: 'wrap' }
	if (c.to === WINJ && selector === WITHDRAW && c.input.length === 74) return { kind: 'unwrap', amount: BigInt(`0x${c.input.slice(10)}`) }
	const trade = tradeKind({ to: c.to, input: c.input })
	if (trade) return { kind: trade }
	const known = permit2Call({ to: c.to, input: c.input }) ?? bridgeCall({ to: c.to, input: c.input })
	if (known) return known
	// ERC-721's transferFrom shares ERC-20's selector, so it reads as a token transfer.
	const nfts = nftSend(c.input)
	if (nfts) return { kind: 'nft', ...nfts }
	try {
		if (selector === APPROVE_ALL) {
			const { args } = decodeFunctionData({ abi: erc721Abi, data: c.input })
			return { kind: 'operator', operator: args![0] as Address, approved: args![1] as boolean }
		}
		const call = decodeFunctionData({ abi: erc20Abi, data: c.input })
		if (call.functionName === 'transfer') return { kind: 'transfer', to: call.args[0], amount: call.args[1] }
		if (call.functionName === 'transferFrom') return { kind: 'transfer', from: call.args[0], to: call.args[1], amount: call.args[2] }
		if (call.functionName === 'approve') return { kind: 'approve', spender: call.args[0], amount: call.args[1] }
	} catch {
		// Not an ERC-20 call: a call like any other.
	}
	return { kind: 'call' }
}

const LABELS: Record<Action['kind'], string> = {
	send: 'Send',
	create: 'Create contract',
	wrap: 'Wrap INJ',
	unwrap: 'Unwrap INJ',
	transfer: 'Transfer token',
	approve: 'Approve token',
	allow: 'Approve token',
	revoke: 'Revoke approval',
	nft: 'Transfer NFT',
	operator: 'Approve NFTs',
	swap: 'Swap',
	buy: 'Buy meme coin',
	sell: 'Sell meme coin',
	'bridge-out': 'Bridge out',
	'bridge-in': 'Bridge in',
	call: 'Call contract',
}
const labelFor = (a: Action) => (a.kind === 'nft' && a.count > 1n ? 'Transfer NFTs' : LABELS[a.kind])

/** The signer when the message doesn't carry it: the evm module's message event, then the Cosmos signer. */
function senderOf(ctx: DescribeContext): Address | undefined {
	const evmSender = eventsOf(ctx, 'message').find((a) => a.module === 'evm' && a.sender)?.sender
	return addressOf(evmSender ?? '')
}

async function describeEthereumTx(v: Value, ctx: DescribeContext): Promise<Description> {
	const c = evmCall(v)
	if (!c) return { title: 'EVM transaction', summary: [] }

	const from = c.from ?? senderOf(ctx)
	const action = actionOf(c)
	const withValue: Part[] = c.value > 0n ? [text(' with '), amount('inj', c.value)] : []
	let title = labelFor(action)
	let summary: Part[]
	let tokenRow = false
	/** A call nobody here knows: the function it calls, by its signature, else by its selector. */
	let method: Part | undefined
	switch (action.kind) {
		case 'send':
			summary = [text('Send '), amount('inj', c.value), text(' to '), address(c.to!)]
			break
		case 'create':
			summary = [text('Create EVM contract'), ...withValue]
			break
		case 'wrap':
			summary = [text('Wrap '), amount('inj', c.value)]
			break
		case 'unwrap':
			summary = [text('Unwrap '), amount('inj', action.amount)]
			break
		case 'transfer': {
			const what = await tokenAmount(c.to!, action.amount)
			tokenRow = await listed(c.to!)
			summary = [text('Transfer '), ...what, ...(action.from ? [text(' from '), address(action.from)] : []), text(' to '), address(action.to)]
			break
		}
		case 'approve': {
			tokenRow = await listed(c.to!)
			const spender = address(action.spender)
			const token = tokenRow ? await tokenName(`erc20:${c.to!}`) : address(c.to!)
			if (action.amount === 0n) summary = [text('Revoke the approval of '), spender, text(' for '), token]
			// Wallets approve "unlimited" as 2^256 - 1 or thereabouts.
			else if (action.amount >= maxUint256 / 2n) summary = [text('Approve '), spender, text(' to spend any amount of '), token]
			else summary = [text('Approve '), spender, text(' to spend '), ...(await tokenAmount(c.to!, action.amount))]
			break
		}
		case 'allow':
		case 'revoke':
			summary = await permit2Summary(action)
			break
		case 'bridge-out':
		case 'bridge-in':
			summary = bridgeSummary(action)
			break
		case 'nft': {
			const fromOther = from && action.from.toLowerCase() !== from.toLowerCase() ? [text(' from '), address(action.from)] : []
			summary = [text(`Transfer ${plural(Number(action.count), 'NFT')} of `), address(c.to!), ...fromOther, text(' to '), address(action.to)]
			break
		}
		case 'operator': {
			const [operator, collection] = [address(action.operator), address(c.to!)]
			summary = action.approved ? [text('Approve '), operator, text(' to transfer all '), collection] : [text('Revoke the approval of '), operator, text(' for all '), collection]
			break
		}
		default: {
			const trade = await tradeOf({ to: c.to!, input: c.input, value: c.value })
			if (trade) {
				title = LABELS[trade.kind]
				summary = trade.summary
				break
			}
			const selector = c.input.slice(0, 10)
			const signature = await signatureOf(selector)
			const name = signature && methodName(signature)
			if (name && humanizeKey(name).split(' ').length <= 4) title = humanizeKey(name)
			summary = [text('Call '), ...(name ? [value(called(name), { title: name }), text(' on ')] : []), address(c.to!), ...withValue]
			method = value(signature ?? selector, { mono: true, title: selector })
		}
	}

	// A created contract's address follows from the sender and nonce; shown once it exists.
	const created =
		action.kind === 'create' && from && c.nonce !== undefined && ctx.tx.code === 0 ? getContractAddress({ from, nonce: BigInt(c.nonce) }) : undefined
	// Its hash and its gas are the transaction's own: the page shows them.
	return {
		title,
		summary,
		rows: rows(
			created && row('Contract', address(created)),
			tokenRow && row('Token', address(c.to!)),
			action.kind === 'nft' && action.ids.length === 1 && row('Token id', id(String(action.ids[0]))),
			action.kind === 'bridge-out' && action.to && row('Recipient', id(action.to)),
			(action.kind === 'bridge-out' || action.kind === 'bridge-in') && action.fee > 0n && row(action.kind === 'bridge-out' ? 'Fee, at most' : 'Fee', amount(USDC_DENOM, action.fee)),
			method && row('Method', method),
			from && row('From', address(from)),
			c.nonce !== undefined && row('Nonce', value(String(c.nonce))),
		),
		groups:
			action.kind === 'nft' && action.ids.length > 1
				? [{ table: { columns: [{ label: 'Token id' }], sections: [{ label: 'Token ids', rows: action.ids.map((n) => [[id(String(n))]]) }], abreast: true } }]
				: undefined,
	}
}

export const specs: SpecMap = {
	[`${EVM}.MsgEthereumTx`]: {
		label: (v) => {
			const c = evmCall(v)
			return c ? labelFor(actionOf(c)) : 'EVM transaction'
		},
		describe: describeEthereumTx,
	},
	[`${EVM}.MsgUpdateParams`]: updateParams('EVM'),
}
