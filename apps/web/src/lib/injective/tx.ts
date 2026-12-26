// Every page sends transactions through these two functions, whatever wallet is connected.
//
// Cosmos side (broadcast): account number, sequence and pubkey from the LCD; timeout height = latest block + 120
// (opts.timeoutBlocks); gas simulated (+30%) over chain gRPC-web, so a tx the chain would refuse is reported, with the
// chain's reason, before the wallet is asked to sign; fee at sdk-ts's default gas price, in INJ. Then signed by the
// connected wallet: EVM wallets sign EIP-712 v2 typed data (with the Web3 extension), Keplr/Leap and the dev key sign the
// SignDoc (SIGN_MODE_DIRECT). Broadcast (REST) in sync mode, then polled until it's in a block; when that isn't known
// after a minute, looked up until it is (settle.ts). The signing part needs sdk-ts, so it lives in tx-cosmos.ts, which
// broadcast() loads on its first call: pages that can send a Cosmos tx don't load sdk-ts until the user sends one.
import type { Msgs } from '@injectivelabs/sdk-ts'
import type { EvmChain } from '$lib/bridge/api'
import * as evm from '$lib/bridge/wallet.svelte'
import { refreshBalances } from '$lib/stores/balances.svelte'
import { dismiss, toast } from '$lib/stores/toasts.svelte'
import { wallet, walletMessage, type Hex } from '$lib/wallet/wallet.svelte'
import { ENDPOINTS, EVM_CHAIN_ID, MAINNET, type Net } from './config'
import { fateOf } from './settle'

export type TxResult = { txHash: string; height?: number }

/** A signed transaction: it can get into a block up to `timeoutHeight`, and never after. */
export type SignedTx = { txHash: string; timeoutHeight: number }

export type TxOptions = {
	memo?: string
	/** The network it goes to; default mainnet. */
	net?: Net
	/** How many blocks it stays valid for, the time to sign it included; default 120 (about 70 s). */
	timeoutBlocks?: number
	/**
	 * Called once it's signed, just before it's sent: from here on it may get into a block, whatever fails next. Whoever
	 * asks for this also looks it up when its fate isn't known (TxUnconfirmed comes after a minute, not five).
	 */
	onsigned?: (tx: SignedTx) => void
}

/** How long a sent transaction is followed before it's called unconfirmed. */
const FOLLOW_MS = 300_000

/** Thrown when the user rejects the request in the wallet; pages show nothing for it. */
export class UserRejected extends Error {
	constructor() {
		super('Request rejected in the wallet.')
	}
}

/** Injective EVM as the bridge's wallet code takes a chain (switchChain, sendTx, waitForReceipt). */
export const INJECTIVE_EVM: EvmChain = {
	kind: 'evm',
	id: 'injective-evm',
	name: 'Injective EVM',
	chainId: EVM_CHAIN_ID,
	rpc: ENDPOINTS.evmRpc,
	native: { address: '0x0000000000000000000000000000000000000000', symbol: 'INJ', name: 'Injective', decimals: 18 },
	explorer: 'https://blockscout.injective.network/tx/{tx}',
	via: [],
	send: true,
}

/**
 * Signs and broadcasts Cosmos-side messages (sdk-ts Msg classes) from the connected account, waits until the tx is in a
 * block, and resolves with its hash. Gas is simulated, with some to spare. Throws UserRejected, or an Error with a short
 * readable message when simulation, signing or the tx fails (a ChainError when it's the chain that said no), or
 * TxUnconfirmed when it was sent and what became of it isn't known.
 */
export async function broadcast(msgs: Msgs | Msgs[], opts: TxOptions = {}): Promise<TxResult> {
	const list = Array.isArray(msgs) ? msgs : [msgs]
	const { kind, injectiveAddress: address } = wallet
	if (!kind || !address) throw new Error('Connect a wallet first.')
	if (!list.length) throw new Error('Nothing to send.')
	try {
		const { signAndSend } = await import('./tx-cosmos')
		const send = (minSequence?: number) =>
			signAndSend(kind, address, list, opts, minSequence).catch((err) => {
				if (err instanceof TxUnconfirmed && !opts.onsigned) return follow(err, opts.net)
				throw err
			})
		let result: TxResult
		try {
			result = await send()
		} catch (err) {
			// Another tx from this account got in first (sent twice quickly, or from elsewhere): once more, at the
			// sequence the chain expects. The refused one can't get in any more: its sequence is used up.
			const expected = err instanceof TxUnconfirmed ? undefined : expectedSequence(err)
			if (expected === undefined) throw err
			result = await send(expected)
		}
		if (opts.net?.id !== 'testnet') refreshBalances().catch(() => {})
		return result
	} catch (err) {
		throw txError(err)
	}
}

/** Looks a sent transaction up until it's known what became of it: sending the same again before that could pay twice. */
async function follow(sent: TxUnconfirmed, net: Net = MAINNET): Promise<TxResult> {
	const { txHash, timeoutHeight } = sent
	const id = toast({ kind: 'pending', title: 'Not confirmed yet', body: 'It was sent. Looking it up…', href: net.txUrl(txHash) })
	try {
		const fate = timeoutHeight === undefined ? undefined : await fateOf({ txHash, timeoutHeight }, net.lcd, FOLLOW_MS)
		if (!fate) throw sent
		if (fate === 'never') throw new ChainError('not included', 'It didn’t get into a block, so nothing happened. Try again.')
		if (fate.code !== 0) throw new ChainError(fate.raw)
		return { txHash, height: fate.height }
	} finally {
		dismiss(id)
	}
}

/**
 * What broadcast(msgs) would cost, without signing or sending: the gas the simulation used, the limit it would set, and
 * the fee in INJ base units. Throws like broadcast() when the chain would refuse the tx (insufficient funds…).
 */
export async function estimateFee(msgs: Msgs | Msgs[], opts: Pick<TxOptions, 'memo' | 'net'> = {}): Promise<{ used: number; gas: number; fee: bigint }> {
	const list = Array.isArray(msgs) ? msgs : [msgs]
	const { kind, injectiveAddress: address } = wallet
	if (!kind || !address) throw new Error('Connect a wallet first.')
	if (!list.length) throw new Error('Nothing to send.')
	try {
		const { simulateFee } = await import('./tx-cosmos')
		return await simulateFee(kind, address, list, opts)
	} catch (err) {
		throw txError(err)
	}
}

/**
 * Sends a transaction on Injective EVM (chain 1776) from the connected account (EVM wallets and the dev key only),
 * switching the wallet's chain if needed, and waits for the receipt. Throws on revert, and TxUnconfirmed when there's no
 * receipt after five minutes.
 */
export async function sendEvmTx(tx: { to: Hex; data?: Hex; value?: bigint; gas?: bigint }): Promise<TxResult> {
	const { kind, evmAddress } = wallet
	if (!kind || !evmAddress) throw new Error('Connect a wallet first.')
	if (kind === 'keplr' || kind === 'leap') throw new Error('Connect an EVM wallet (MetaMask, Rabby…) for this action.')
	try {
		const result = kind === 'dev' ? await sendFromDevKey(tx) : await sendFromEvmWallet(evmAddress, tx)
		refreshBalances().catch(() => {})
		return result
	} catch (err) {
		if (err instanceof ChainError) throw err
		const message = walletMessage(err)
		if (message === undefined) throw new UserRejected()
		// viem's errors: the first line of its short message.
		throw new Error(((err as { shortMessage?: string }).shortMessage ?? message).split('\n')[0])
	}
}

async function sendFromEvmWallet(from: Hex, tx: { to: Hex; data?: Hex; value?: bigint; gas?: bigint }): Promise<TxResult> {
	await evm.switchChain(INJECTIVE_EVM)
	if (evm.wallet.address?.toLowerCase() !== from.toLowerCase()) throw new Error('Your wallet switched accounts. Check the account, then try again.')
	const txHash = await evm.sendTx(INJECTIVE_EVM, { to: tx.to, data: tx.data ?? '0x', value: tx.value, gas: tx.gas }, { padGas: true })
	const ok = await evm.waitForReceipt(txHash, INJECTIVE_EVM, FOLLOW_MS).catch(() => {
		throw new TxUnconfirmed('no receipt', { txHash })
	})
	if (!ok) throw new ChainError('reverted', 'The transaction reverted on Injective EVM.')
	return { txHash }
}

async function sendFromDevKey(tx: { to: Hex; data?: Hex; value?: bigint; gas?: bigint }): Promise<TxResult> {
	if (import.meta.env.DEV) {
		const { sendDevEvmTx } = await import('$lib/wallet/dev')
		return sendDevEvmTx(tx)
	}
	throw new Error('The dev key exists only in development.')
}

/** Whether the connected wallet can send Injective EVM transactions. */
export const canSendEvm = (): boolean => (wallet.kind === 'evm' || wallet.kind === 'dev') && !!wallet.evmAddress

// A failure the chain reported, already made readable; `raw` keeps the chain's own words. Exported (with rawMessage) for
// tx-cosmos.ts only.
export class ChainError extends Error {
	raw: string
	constructor(raw: string, message = readableTxError(raw)) {
		super(message)
		this.raw = raw
	}
}

/**
 * The tx was signed and sent, and what became of it isn't known: it didn't show up in a block in time, or the connection
 * failed as it went out. It may still get into a block, until its timeout height (an EVM one has none): look `txHash` up
 * before sending the same thing again.
 */
export class TxUnconfirmed extends ChainError {
	txHash: string
	timeoutHeight?: number
	constructor(raw: string, { txHash, timeoutHeight }: { txHash: string; timeoutHeight?: number }) {
		super(raw, 'Not confirmed yet. It may still go through: check it before trying again.')
		this.txHash = txHash
		this.timeoutHeight = timeoutHeight
	}
}

/** The messages take more gas than the chain allows one transaction: they have to go out in several. */
export class TooMuchGas extends ChainError {
	constructor() {
		super('too much gas', 'This is more than one transaction can hold.')
	}
}

// The chain's own message: sdk-ts exceptions keep it in originalMessage (message may be their rewording).
export function rawMessage(err: unknown): string {
	const e = err as { raw?: string; originalMessage?: string; message?: string } | undefined
	return String(e?.raw || e?.originalMessage || e?.message || err)
}

function expectedSequence(err: unknown): number | undefined {
	const match = rawMessage(err).match(/account sequence mismatch, expected (\d+)/i)
	return match ? Number(match[1]) : undefined
}

function txError(err: unknown): Error {
	if (err instanceof UserRejected || err instanceof ChainError) return err
	const message = walletMessage(err)
	if (message === undefined) return new UserRejected()
	// sdk-ts exceptions (LCD, simulation, broadcast) carry the chain's words; wallet errors are already short sentences.
	const fromSdk = typeof err === 'object' && err !== null && 'originalMessage' in err
	return new Error(readableTxError(fromSdk ? rawMessage(err) : message))
}

/** The chain's raw_log (or an LCD error) as one short sentence. */
export function readableTxError(raw: string): string {
	const text = raw
		.replace(/^[\s\S]*?desc = /, '') // the gRPC wrapping of simulation errors
		.replace(/\s*\[[^\]]*\.go:\d+\]/g, '') // Go source locations
		.replace(/\s*With gas wanted:[\s\S]*$/, '')
		.replace(/failed to execute message; message index: \d+:\s*/gi, '')
		// authz (MsgExec: session keys, grants) echoes the message it ran before the reason: sender:"…" contract:"…"
		// msg:"{…}" funds:<…> up to " : ". Quoted parts are skipped whole, since the msg JSON may hold " : " itself.
		.replace(/failed to execute message; message (?:"(?:[^"\\]|\\.)*"|[^"])*? : /g, '')
		// wasm's layers around the contract's (or a submessage's) own reason.
		.replace(/(^|: )(?:reply: |dispatch: |submessages: |kind: Other, error: )+/g, '$1')
		.replace(/codespace: sdk, code: 5\b/g, 'insufficient funds') // the bank's error as its bare code
		.replace(/:\s*(unknown|invalid) request\s*$/i, '')
		.trim()
	const wasm = text.match(/^([\s\S]*?):?\s*execute wasm contract failed/i)
	if (wasm) return `The contract refused it: ${sentence(wasm[1]!.replace(/^generic error:\s*/i, '')) || 'no reason given.'}`
	if (/out of gas/i.test(text)) return 'The transaction ran out of gas. Try again.'
	if (/insufficient fee/i.test(text)) return 'The fee was too low for the network. Try again.'
	if (/insufficient funds|insufficient balance|is smaller than/i.test(text)) return 'Not enough balance for this amount plus the gas fee.'
	if (/account sequence mismatch|incorrect account sequence/i.test(text))
		return 'Another transaction from this account is still pending. Wait a few seconds and try again.'
	if (/timeout height|tx timeout/i.test(text)) return 'The transaction expired before it got into a block. Try again.'
	if (/too many requests/i.test(text)) return 'The Injective node is busy right now. Wait a few seconds and try again.'
	return sentence(text) || 'The transaction failed.'
}

const sentence = (text: string) => {
	const t = text.trim().replace(/[\s.:;,]+$/, '')
	return t ? `${t[0]!.toUpperCase()}${t.slice(1, 220)}.` : ''
}
