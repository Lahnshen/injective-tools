// What an EVM transaction does, in words, like Etherscan's "Transaction Action": "Send 1.5 INJ to 0x…", "Approve 0x… to
// spend 5 USDT", "Swap 10 USDT for 2.01 INJ on LaunchpadCore". Pure: built from the node's transaction and Blockscout's
// view of it (method, token transfers). A sentence states the intent, read from the input where it can be, so it reads
// right for a failed transaction too; one has no transfers, so a swap then falls back to "Call <method> on <contract>".
// A token that takes a listed token's symbol without being it is marked.
import { decodeFunctionData, parseAbi, type Hex } from 'viem'
import { fmtRaw, short, toHuman } from '$lib/format'
import { copycat } from '$lib/tokens/copycat'
import { WINJ_ADDRESS } from '$lib/features/wrap/winj'
import { address, amount, link, text, value } from './describe/parts'
import type { Part } from './describe/types'
import { called } from './describe/wasm-call'
import { contractName, EVM_NAMES, type BsToken, type BsTokenTransfer, type BsTx, type EvmTx } from './evm'
import { symbolOf, tokenView } from './evm-token'
import { addressPath } from './links'

const INJ = 'inj'
const ZERO = '0x0000000000000000000000000000000000000000'
const MAX_UINT256 = (1n << 256n) - 1n

// The token standards' methods (ERC-20, ERC-721, ERC-1155) and wINJ's: decoded here from the input, so the intent reads
// the same whether Blockscout decodes the contract or not, and whether the transaction succeeded or not.
export const STANDARD_ABI = parseAbi([
	'function transfer(address to, uint256 value)',
	'function transferFrom(address from, address to, uint256 value)',
	'function approve(address spender, uint256 value)',
	'function safeTransferFrom(address from, address to, uint256 tokenId)',
	'function safeTransferFrom(address from, address to, uint256 tokenId, bytes data)',
	'function safeTransferFrom(address from, address to, uint256 id, uint256 value, bytes data)',
	'function safeBatchTransferFrom(address from, address to, uint256[] ids, uint256[] values, bytes data)',
	'function setApprovalForAll(address operator, bool approved)',
	'function burn(uint256 value)',
	'function deposit()',
	'function withdraw(uint256 wad)',
])

type Call = { name: string; args: readonly unknown[] }

/** The input as one of the standard methods; undefined when it is none of them. */
function standardCall(input: Hex): Call | undefined {
	if (input.length < 10) return
	try {
		const { functionName, args } = decodeFunctionData({ abi: STANDARD_ABI, data: input })
		return { name: functionName, args: args ?? [] }
	} catch {
		return undefined
	}
}

const same = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.toLowerCase() === b.toLowerCase()

const isNft = (t: BsToken) => t.type === 'ERC-721' || t.type === 'ERC-1155'

const collectionOf = (t: BsToken) => t.name || t.symbol || short(t.address_hash)

/** An address by the name Blockscout knows it by, linked to its page; the address itself when it has none. */
const named = (hash: string, name: string | undefined, token?: BsToken | null): Part => (name ? link(addressPath(hash), name, mark(token)) : address(hash))

/** What a sentence adds to a token's symbol: its exact amount on hover, and a warning when the symbol is a listed token's. */
function mark(t: BsToken | null | undefined, exact?: string): { title?: string; warn?: boolean } {
	if (!t || !copycat(tokenView(t))) return { title: exact }
	const listed = `the listed ${symbolOf(t)}`
	return { title: exact ? `${exact} (not ${listed})` : `Not ${listed}`, warn: true }
}

/** A fungible token amount in Blockscout's decimals and symbol, exact on hover. */
function tokenAmount(t: BsToken, raw: bigint): Part {
	const decimals = Number(t.decimals ?? 0)
	const symbol = symbolOf(t)
	return value(`${fmtRaw(raw, decimals)} ${symbol}`, mark(t, `${toHuman(raw, decimals)} ${symbol}`))
}

/** An NFT: "Panda Warrior #1117", "3 × Items #5" for several of one ERC-1155 id. */
function nft(t: BsToken, id: unknown, count?: unknown): Part {
	const qty = t.type === 'ERC-1155' && typeof count === 'bigint' && count !== 1n ? `${count} × ` : ''
	const name = collectionOf(t)
	return value(`${qty}${name} #${short(String(id), 8, 4)}`, { title: `${qty}${name} #${id}` })
}

/** The called contract as a token, when one of the transaction's transfers moves it (no request needed). */
export const tokenFromTransfers = (details: BsTx | null | undefined, to: string | null): BsToken | undefined =>
	details?.token_transfers?.find((t) => same(t.token.address_hash, to))?.token

/** The called contract's name for a sentence: a token's symbol, else Blockscout's name, else one the app knows. */
function targetName(tx: EvmTx, details: BsTx | null, token: BsToken | null | undefined): string | undefined {
	if (!tx.to) return
	return (token && (token.symbol || token.name)) || contractName(details?.to) || EVM_NAMES[tx.to.toLowerCase()]
}

/**
 * The transaction's action, one sentence per line: several lines only when it moves several things on their own (an
 * ERC-1155 batch, a multi-send). `token`: the called contract as a token (from a transfer or Blockscout's /tokens), null
 * when it isn't one. `details`: Blockscout's view, null when it has none. `method`: the called function's name, when
 * something else than Blockscout knows it.
 */
export function evmAction(tx: EvmTx, details: BsTx | null, token: BsToken | null | undefined, method?: string): Part[][] {
	if (!tx.to) return [creation(tx, details)]
	const to = tx.to
	const target = named(to, targetName(tx, details, token), token)
	const call = standardCall(tx.input)

	if (same(to, WINJ_ADDRESS)) {
		// wINJ's receive() wraps too: a plain INJ send to it is a deposit.
		if (tx.input === '0x' || call?.name === 'deposit') return [[text('Wrap '), amount(INJ, tx.value)]]
		if (call?.name === 'withdraw' && typeof call.args[0] === 'bigint') return [[text('Unwrap '), amount(INJ, call.args[0])]]
	}
	if (tx.input === '0x') return [[text('Send '), amount(INJ, tx.value), text(' to '), target]]

	const standard = token && call ? tokenCall(tx, token, call) : undefined
	if (standard) return standard
	const transfers = details?.token_transfers ?? []
	const swapped = swap(tx, transfers, target)
	return swapped ? [swapped] : (multiSend(tx, transfers) ?? [callLine(tx, details?.method || method || tx.input.slice(0, 10), target)])
}

function creation(tx: EvmTx, details: BsTx | null): Part[] {
	// A failed creation deploys nothing, though its receipt may still name the address it would have had.
	const created = tx.receipt?.success ? (tx.receipt.contractAddress ?? details?.created_contract?.hash) : undefined
	return created ? [text('Create contract '), named(created, contractName(details?.created_contract))] : [text('Create contract')]
}

/** A standard token method called on the token itself: transfer, approve, burn, NFT transfers and approvals. */
function tokenCall(tx: EvmTx, t: BsToken, { name, args }: Call): Part[][] | undefined {
	const [a, b, c, d] = args
	// "from" only when someone moves another's tokens (an allowance, an operator).
	const from = (owner: unknown): Part[] => (typeof owner === 'string' && !same(owner, tx.from) ? [text(' from '), address(owner)] : [])
	const moved = (x: unknown) => (isNft(t) ? nft(t, x) : typeof x === 'bigint' ? tokenAmount(t, x) : undefined)

	if (name === 'burn') {
		const what = moved(a)
		return what && [[text('Burn '), what]]
	}
	if (typeof a !== 'string') return
	switch (name) {
		case 'transfer': {
			const what = moved(b)
			return what && [[text('Transfer '), what, text(' to '), address(a)]]
		}
		case 'transferFrom': {
			const what = moved(c)
			return typeof b === 'string' && what ? [[text('Transfer '), what, ...from(a), text(' to '), address(b)]] : undefined
		}
		case 'safeTransferFrom':
			if (!isNft(t) || typeof b !== 'string') return
			return [[text('Transfer '), nft(t, c, args.length === 5 ? d : undefined), ...from(a), text(' to '), address(b)]]
		case 'safeBatchTransferFrom': {
			if (!isNft(t) || typeof b !== 'string' || !Array.isArray(c) || !Array.isArray(d)) return
			const counts: readonly unknown[] = d
			return c.map((id: unknown, i) => [text('Transfer '), nft(t, id, counts[i]), ...from(a), text(' to '), address(b)])
		}
		case 'approve':
			if (isNft(t)) return [[text('Approve '), address(a), text(' to transfer '), nft(t, b)]]
			if (typeof b !== 'bigint') return
			if (b === 0n) return [[text('Revoke '), address(a), text('’s '), value(symbolOf(t), mark(t)), text(' allowance')]]
			return [[text('Approve '), address(a), text(' to spend '), b === MAX_UINT256 ? value(`unlimited ${symbolOf(t)}`, mark(t)) : tokenAmount(t, b)]]
		case 'setApprovalForAll':
			if (!isNft(t)) return
			return b
				? [[text('Approve '), address(a), text(' to transfer all '), value(collectionOf(t))]]
				: [[text('Revoke '), address(a), text('’s '), value(collectionOf(t)), text(' approval')]]
	}
}

/** What the sender holds of one asset after the transaction, net: INJ (no token), a fungible token, or one NFT. */
type Flow = { token?: BsToken; id?: string; raw: bigint }

const flowPart = (f: Flow): Part => (!f.token ? amount(INJ, f.raw) : f.id !== undefined ? nft(f.token, f.id, f.raw) : tokenAmount(f.token, f.raw))

/** The sender's net flows: what they paid (INJ value, tokens out) and what they received (tokens in). */
function flows(tx: EvmTx, transfers: BsTokenTransfer[]): { sent: Flow[]; got: Flow[] } {
	const net = new Map<string, Flow>()
	const add = (key: string, flow: Flow) => net.set(key, { ...flow, raw: (net.get(key)?.raw ?? 0n) + flow.raw })
	if (tx.value > 0n) add(INJ, { raw: -tx.value })
	for (const t of transfers) {
		const out = same(t.from.hash, tx.from)
		if (out === same(t.to.hash, tx.from)) continue // not the sender's, or to themselves
		const id = t.total?.token_id ?? undefined
		const qty = t.total?.value && /^\d+$/.test(t.total.value) ? BigInt(t.total.value) : id !== undefined ? 1n : 0n
		add(`${t.token.address_hash.toLowerCase()}#${id ?? ''}`, { token: t.token, id, raw: out ? -qty : qty })
	}
	const all = [...net.values()]
	const sent = all.filter((f) => f.raw < 0n).map((f) => ({ ...f, raw: -f.raw }))
	const got = all.filter((f) => f.raw > 0n)
	// INJ paid out to the sender is an internal transfer, which Blockscout doesn't list with the token transfers. A
	// contract that pays INJ unwraps wINJ first, so a wINJ burn by the contract stands for it.
	if (sent.length && !got.length) {
		const burned = transfers
			.filter((t) => same(t.token.address_hash, WINJ_ADDRESS) && same(t.to.hash, ZERO) && !same(t.from.hash, tx.from))
			.reduce((sum, t) => sum + BigInt(t.total?.value ?? 0), 0n)
		if (burned > 0n) got.push({ raw: burned })
	}
	return { sent, got }
}

/** One asset paid for one asset received: a swap, or buying or selling an NFT. */
function swap(tx: EvmTx, transfers: BsTokenTransfer[], target: Part): Part[] | undefined {
	const { sent, got } = flows(tx, transfers)
	if (sent.length !== 1 || got.length !== 1) return
	const [paid, received] = [sent[0], got[0]]
	const nftPaid = paid.id !== undefined
	const nftReceived = received.id !== undefined
	if (nftReceived && !nftPaid) return [text('Buy '), flowPart(received), text(' for '), flowPart(paid), text(' on '), target]
	if (nftPaid && !nftReceived) return [text('Sell '), flowPart(paid), text(' for '), flowPart(received), text(' on '), target]
	return [text('Swap '), flowPart(paid), text(' for '), flowPart(received), text(' on '), target]
}

/** A multi-send (disperse, airdrop): the sender pays several others and gets nothing back. One line per transfer. */
function multiSend(tx: EvmTx, transfers: BsTokenTransfer[]): Part[][] | undefined {
	const mine = transfers.filter((t) => same(t.from.hash, tx.from) || same(t.to.hash, tx.from))
	if (mine.length < 2 || mine.some((t) => !same(t.from.hash, tx.from) || same(t.to.hash, tx.to))) return
	return mine.map((t) => {
		const id = t.total?.token_id
		const qty = t.total?.value && /^\d+$/.test(t.total.value) ? BigInt(t.total.value) : undefined
		const what = id !== undefined ? nft(t.token, id, qty) : tokenAmount(t.token, qty ?? 0n)
		return [text('Transfer '), what, text(' to '), named(t.to.hash, contractName(t.to))]
	})
}

/** "Call swap exact tokens on Choice router with 1 INJ"; `method` is a function's name, or its selector. */
function callLine(tx: EvmTx, method: string, target: Part): Part[] {
	const name = /^0x[0-9a-f]{8}$/i.test(method) ? value(method, { mono: true }) : value(called(method), { title: method })
	const paid: Part[] = tx.value > 0n ? [text(' with '), amount(INJ, tx.value)] : []
	return [text('Call '), name, text(' on '), target, ...paid]
}
