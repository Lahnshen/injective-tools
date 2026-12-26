// The RFQ auto-sign session. Makers' quotes expire 2–3 s after they arrive, too soon for a wallet popup, so (like
// TrueCurrent's own app) trades are signed by a session key that lives in this browser:
//
// - Enabling is ONE tx signed by the user's wallet through broadcast(): the authz grants the RFQ contract needs from any
//   taker (when missing), a grant letting the session key execute the RFQ contract on the user's behalf, a fee allowance
//   so the session's gas comes from the user, and a tiny INJ transfer so the session account exists on chain.
// - Each trade is MsgExec{ MsgExecuteContract{ sender: user, accept_quote } } signed by the session key, with the user as
//   fee granter, and broadcast straight to the LCD (sync), then polled until it's in a block.
//
// That second path is an exception to "every tx goes through broadcast() in $lib/injective/tx.ts": broadcast() signs
// with the user's wallet (a popup each time), and a popup can't happen inside a quote's lifetime. The session key
// can do nothing but send accept_quote to the RFQ contract (no other message of it, no funds attached) and spend at most
// 0.1 INJ of the user's gas; it is stored in localStorage for this address only, never sent anywhere and never logged.
// It can't move funds out, but it CAN trade: whoever holds it can open or flip positions with the user's USDC margin
// until the session expires or is disabled. Disable revokes everything this module granted, the contract grants too.
import {
	BaseAccount,
	ContractExecutionAuthz,
	GenericAuthz,
	MsgAuthzExec,
	MsgExecuteContract,
	MsgGrantAllowance,
	MsgGrantWithAuthorization,
	MsgRevoke,
	MsgRevokeAllowance,
	MsgSend,
	PrivateKey,
	TxClient,
	createTransaction,
	type Msgs,
} from '@injectivelabs/sdk-ts'
import { DEFAULT_GAS_PRICE, getStdFee } from '@injectivelabs/utils'
import { generatePrivateKey } from 'viem/accounts'
import { restAuth, restTendermint } from '$lib/injective/clients'
import { CHAIN_ID, ENDPOINTS, INJ_DENOM } from '$lib/injective/config'
import { lcd } from '$lib/injective/rpc'
import { fateOf } from '$lib/injective/settle'
import { broadcast, readableTxError, TxUnconfirmed, type TxResult } from '$lib/injective/tx'
import {
	CONTRACT_GRANTS,
	FOLLOW_MS,
	GAS_FIRST_QUOTE,
	GAS_PER_EXTRA_QUOTE,
	INCLUSION_POLL_MS,
	INCLUSION_TIMEOUT_MS,
	POST_TIMEOUT_MS,
	RFQ_CONTRACT,
	SESSION_DAYS,
	SESSION_FUNDING,
	SESSION_GAS_ALLOWANCE,
	SESSION_MAX_CALLS,
	TX_TIMEOUT_BLOCKS,
} from './config'

/** The message type a ContractExecutionAuthorization covers (what the session's MsgExec carries). */
const WASM_EXECUTE = '/cosmwasm.wasm.v1.MsgExecuteContract'
const CONTRACT_AUTHZ = '/cosmwasm.wasm.v1.ContractExecutionAuthorization'
const KEYS_FILTER = '/cosmwasm.wasm.v1.AcceptedMessageKeysFilter'
/** The one RFQ contract message the session may send. Its other messages (cancel_all_intents, …) stay with the wallet. */
const SESSION_MESSAGE = 'accept_quote'
const DAY_MS = 86_400_000

export type Session = {
	/** The session key's inj1… address. */
	address: string
	/** When its grant and fee allowance end (ms). */
	expiresAt: number
	key: PrivateKey
}

// --- Storage: one session per user address, in this browser only ----------------------------------------------------

type Stored = { key: string; address: string; expiresAt: number }
const storageKey = (user: string) => `hub-rfq-session:${user}`

/** The session stored for this user, unless it's missing, damaged or expired. */
export function loadSession(user: string): Session | undefined {
	try {
		const raw = localStorage.getItem(storageKey(user))
		if (!raw) return undefined
		const stored = JSON.parse(raw) as Stored
		const key = PrivateKey.fromHex(stored.key)
		if (key.toBech32() !== stored.address || !(stored.expiresAt > Date.now())) {
			forgetSession(user)
			return undefined
		}
		return { address: stored.address, expiresAt: stored.expiresAt, key }
	} catch {
		return undefined
	}
}

function saveSession(user: string, session: Session) {
	const stored: Stored = { key: session.key.toPrivateKeyHex(), address: session.address, expiresAt: session.expiresAt }
	localStorage.setItem(storageKey(user), JSON.stringify(stored))
}

function forgetSession(user: string) {
	try {
		localStorage.removeItem(storageKey(user))
	} catch {
		// Storage blocked: nothing was stored either.
	}
}

// --- On-chain state ---------------------------------------------------------------------------------------------------

type LcdContractGrant = { contract: string; filter?: { '@type': string; keys?: string[] } }
type LcdGrant = { authorization: { '@type': string; msg?: string; grants?: LcdContractGrant[] }; expiration: string | null }
type LcdAllowance = { allowance?: { allowance?: { spend_limit?: { denom: string; amount: string }[]; expiration?: string | null } } }

const expiresMs = (expiration: string | null | undefined) => (expiration ? Date.parse(expiration) : Infinity)

async function grants(granter: string, grantee: string): Promise<LcdGrant[]> {
	const { grants } = await lcd<{ grants: LcdGrant[] }>(`/cosmos/authz/v1beta1/grants?granter=${granter}&grantee=${grantee}&pagination.limit=100`)
	return grants
}

/** The session's fee allowance left (INJ base units), or undefined when it has none. */
async function allowanceLeft(user: string, session: string): Promise<bigint | undefined> {
	try {
		const res = await lcd<LcdAllowance>(`/cosmos/feegrant/v1beta1/allowance/${user}/${session}`)
		const allowance = res.allowance?.allowance
		if (!allowance || expiresMs(allowance.expiration) <= Date.now()) return undefined
		return BigInt(allowance.spend_limit?.find((c) => c.denom === INJ_DENOM)?.amount ?? '0')
	} catch (err) {
		if (/not found/i.test(String((err as Error).message))) return undefined
		throw err
	}
}

/** Whether a stored session still works on chain, and how much gas allowance it has left. */
export type SessionStatus = { active: boolean; gasLeft: bigint }

export async function sessionStatus(user: string, session: Session): Promise<SessionStatus> {
	const [granted, gasLeft, contract] = await Promise.all([grants(user, session.address), allowanceLeft(user, session.address), grants(user, RFQ_CONTRACT)])
	const canExec = granted.some((g) => g.authorization['@type'] === CONTRACT_AUTHZ && expiresMs(g.expiration) > Date.now() && acceptOnly(g))
	const contractOk = missingContractGrants(contract, Date.now()).length === 0
	return { active: canExec && contractOk && gasLeft !== undefined, gasLeft: gasLeft ?? 0n }
}

// The session grant as enableSession makes it: the RFQ contract, accept_quote only. An older, broader grant (any RFQ
// message) doesn't count, so the user renews it and the renewal revokes it.
function acceptOnly(g: LcdGrant): boolean {
	const [only, ...others] = g.authorization.grants ?? []
	return !!only && !others.length && only.contract === RFQ_CONTRACT && only.filter?.['@type'] === KEYS_FILTER && only.filter.keys?.join() === SESSION_MESSAGE
}

/** The contract grants absent, or ending before `until` (ms). */
function missingContractGrants(existing: LcdGrant[], until: number): string[] {
	return CONTRACT_GRANTS.filter((type) => !existing.some((g) => g.authorization.msg === type && expiresMs(g.expiration) > until))
}

// --- Enable / disable (the user's wallet signs, through broadcast()) --------------------------------------------------

/** Gas one settlement costs at most (fee in INJ base units), for "allowance used up" checks. */
export const settlementFee = (quotes: number) => BigInt(gasFor(quotes)) * BigInt(DEFAULT_GAS_PRICE)

/**
 * Creates a new session key and authorises it in one tx: the RFQ contract's taker grants (only those missing or ending
 * before the session does), the session's grant to execute the RFQ contract, its 0.1 INJ fee allowance, and 0.0001 INJ
 * so its account exists. A previous session of this browser, if still granted, is revoked in the same tx. Saved after
 * the tx lands.
 */
export async function enableSession(user: string, previous?: Session): Promise<{ session: Session; result: TxResult }> {
	const key = PrivateKey.fromHex(generatePrivateKey())
	const address = key.toBech32()
	const expiresAt = Date.now() + SESSION_DAYS * DAY_MS
	const expiration = Math.floor(expiresAt / 1000)

	const [contractGrants, sessionAccount, revokes] = await Promise.all([
		grants(user, RFQ_CONTRACT),
		accountExists(address),
		previous ? revokeMsgs(user, previous.address) : Promise.resolve([]),
	])

	const msgs: Msgs[] = [...revokes]
	for (const messageTypeUrl of missingContractGrants(contractGrants, expiresAt))
		msgs.push(MsgGrantWithAuthorization.fromJSON({ granter: user, grantee: RFQ_CONTRACT, authorization: GenericAuthz.fromJSON({ messageTypeUrl }), expiration }))
	msgs.push(
		MsgGrantWithAuthorization.fromJSON({
			granter: user,
			grantee: address,
			// Only the RFQ contract, only accept_quote (without the filter, every message the contract has, such as
			// cancel_all_intents, could be sent as the user), a capped number of calls, and (the 1-wei funds limit) no
			// tokens attached to a call: a leaked session key can't move the user's funds.
			authorization: ContractExecutionAuthz.fromJSON({
				contract: RFQ_CONTRACT,
				limit: { maxCalls: SESSION_MAX_CALLS, amounts: [{ denom: INJ_DENOM, amount: '1' }] },
				filter: { acceptedMessagesKeys: [SESSION_MESSAGE] },
			}),
			expiration,
		}),
		MsgGrantAllowance.fromJSON({
			granter: user,
			grantee: address,
			allowance: { spendLimit: [{ denom: INJ_DENOM, amount: SESSION_GAS_ALLOWANCE.toString() }], expiration },
		}),
	)
	// An account the chain doesn't know has no account number and can't sign.
	if (!sessionAccount) msgs.push(MsgSend.fromJSON({ srcInjectiveAddress: user, dstInjectiveAddress: address, amount: { denom: INJ_DENOM, amount: SESSION_FUNDING.toString() } }))

	const result = await broadcast(msgs)
	const session: Session = { address, expiresAt, key }
	try {
		saveSession(user, session)
	} catch {
		throw new Error('This browser blocks storage, so the session key can’t be kept. Allow site data for this page and try again.')
	}
	return { session, result }
}

/**
 * Turns one-click trading off completely in one tx: revokes the session's grant and fee allowance and the contract grants
 * (those still on chain), then deletes the key from this browser. The contract grants include a bank MsgSend
 * authorization, so they shouldn't outlive the user's intent to trade (TrueCurrent's app asks for them again if needed).
 */
export async function disableSession(user: string, session: Session): Promise<TxResult | undefined> {
	const [sessionRevokes, contract] = await Promise.all([revokeMsgs(user, session.address), grants(user, RFQ_CONTRACT)])
	const contractRevokes = CONTRACT_GRANTS.filter((type) => contract.some((g) => g.authorization.msg === type)).map((messageType) =>
		MsgRevoke.fromJSON({ granter: user, grantee: RFQ_CONTRACT, messageType }),
	)
	const msgs = [...sessionRevokes, ...contractRevokes]
	const result = msgs.length ? await broadcast(msgs) : undefined
	forgetSession(user)
	return result
}

async function revokeMsgs(user: string, session: string): Promise<Msgs[]> {
	const [granted, allowance] = await Promise.all([grants(user, session), allowanceLeft(user, session).catch(() => undefined)])
	const msgs: Msgs[] = []
	if (granted.some((g) => g.authorization['@type'] === CONTRACT_AUTHZ)) msgs.push(MsgRevoke.fromJSON({ granter: user, grantee: session, messageType: WASM_EXECUTE }))
	if (allowance !== undefined) msgs.push(MsgRevokeAllowance.fromJSON({ granter: user, grantee: session }))
	return msgs
}

async function accountExists(address: string): Promise<boolean> {
	try {
		await restAuth.fetchCosmosAccount(address)
		return true
	} catch (err) {
		if (/not found/i.test(String((err as { originalMessage?: string; message?: string }).originalMessage ?? (err as Error).message))) return false
		throw err
	}
}

// --- Settling with the session key (no wallet popup) -------------------------------------------------------------------

/** What signing needs from the chain, fetched while quotes are being collected. */
export type Prepared = { accountNumber: number; sequence: number; timeoutHeight: number }

// The next sequence this browser will use per session, so back-to-back trades don't wait for the LCD to catch up.
const nextSequence = new Map<string, number>()

export async function prepareSettlement(session: Session): Promise<Prepared> {
	const [account, block] = await Promise.all([restAuth.fetchCosmosAccount(session.address), restTendermint.fetchLatestBlock()])
	const base = BaseAccount.fromRestCosmosApi(account)
	return {
		accountNumber: base.accountNumber,
		sequence: Math.max(base.sequence, nextSequence.get(session.address) ?? 0),
		timeoutHeight: Number(block.header.height) + TX_TIMEOUT_BLOCKS,
	}
}

const gasFor = (quotes: number) => GAS_FIRST_QUOTE + GAS_PER_EXTRA_QUOTE * Math.max(0, quotes - 1)

export type Settlement = { txHash: string; height: number; results: { maker: string; q: string; m: string }[] }

/**
 * Signs MsgExec{ MsgExecuteContract{ sender: user, contract: RFQ, msg: accept_quote, funds: [] } } with the session key
 * (fee granted by the user, fixed gas by quote count), broadcasts it (sync) and follows it until it's in a block, or can't
 * get into one any more. Resolves with the wasm-rfq-accept-quote results; throws the chain's reason when it fails
 * (SettleError), or TxUnconfirmed when what became of it isn't known.
 */
export async function settle(session: Session, user: string, msg: object, quoteCount: number, prepared: Prepared): Promise<Settlement> {
	const exec = MsgAuthzExec.fromJSON({
		grantee: session.address,
		msgs: MsgExecuteContract.fromJSON({ sender: user, contractAddress: RFQ_CONTRACT, msg, funds: [] }),
	})
	const fee = getStdFee({ gas: String(gasFor(quoteCount)), gasPrice: DEFAULT_GAS_PRICE, granter: user })
	const signed = (sequence: number) => {
		const { txRaw, signBytes } = createTransaction({
			message: exec,
			memo: '',
			fee,
			chainId: CHAIN_ID,
			pubKey: session.key.toPublicKey().toBase64(),
			accountNumber: prepared.accountNumber,
			sequence,
			timeoutHeight: prepared.timeoutHeight,
		})
		txRaw.signatures = [session.key.sign(signBytes)]
		return { bytes: TxClient.encode(txRaw), txHash: TxClient.hash(txRaw) }
	}
	const send = async (sequence: number) => {
		const tx = signed(sequence)
		await postTx(tx.bytes)
		return tx.txHash
	}

	let sequence = prepared.sequence
	let sent: string
	try {
		sent = await send(sequence)
	} catch (err) {
		// The sequence this browser expected isn't the chain's (a lagging node, a tx that never landed, a reload): once
		// more at the one the chain names, at once, while the quotes are still fresh. CheckTx refused the first try, so
		// only one of the two can ever land.
		const expected = err instanceof SettleError ? /account sequence mismatch, expected (\d+)/i.exec(err.raw)?.[1] : undefined
		if (expected === undefined) throw err
		sequence = Number(expected)
		try {
			sent = await send(sequence)
		} catch (retryErr) {
			nextSequence.delete(session.address) // the next trade reads it from the chain again
			throw retryErr
		}
	}
	// The tx passed CheckTx and holds this sequence now, whatever happens in the block.
	nextSequence.set(session.address, sequence + 1)
	const tx = await landed(sent, prepared.timeoutHeight)
	if (tx === 'never') {
		nextSequence.delete(session.address)
		throw new SettleError('', undefined, 'The chain didn’t take it in time: nothing was traded. Try again.')
	}
	if (!tx) throw new TxUnconfirmed('', { txHash: sent, timeoutHeight: prepared.timeoutHeight })
	if (tx.code !== 0) throw new SettleError(tx.raw_log, sent)
	const results = attribute(tx.events?.find((e) => e.type === 'wasm-rfq-accept-quote'), 'results')
	return { txHash: sent, height: Number(tx.height), results: Array.isArray(results) ? results : [] }
}

type LcdTxResponse = { txhash: string; code: number; raw_log: string; height: string; events?: { type: string; attributes: { key: string; value: string }[] }[] }

/**
 * Posts a signed tx; throws the reason when the node refuses it. An answer that got lost (no connection, a gateway error)
 * isn't a refusal: the tx may be on its way, so the caller looks for it all the same.
 */
async function postTx(txBytes: string): Promise<void> {
	let res: Response
	try {
		res = await fetch(`${ENDPOINTS.lcd.replace(/\/$/, '')}/cosmos/tx/v1beta1/txs`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ tx_bytes: txBytes, mode: 'BROADCAST_MODE_SYNC' }),
			signal: AbortSignal.timeout(POST_TIMEOUT_MS),
		})
	} catch {
		return
	}
	const body = (await res.json().catch(() => undefined)) as { tx_response?: LcdTxResponse; message?: string } | undefined
	const tx = body?.tx_response
	if (tx ? tx.code === 0 : !body?.message && res.status >= 500) return
	throw new SettleError(tx?.raw_log || body?.message || `The Injective node answered ${res.status}.`)
}

/** The tx once a block has it; 'never' when none can take it any more; undefined when that isn't known after a while. */
async function landed(txHash: string, timeoutHeight: number): Promise<LcdTxResponse | 'never' | undefined> {
	const lookFor = async () => {
		const until = Date.now() + INCLUSION_TIMEOUT_MS
		while (Date.now() < until) {
			await new Promise((r) => setTimeout(r, INCLUSION_POLL_MS))
			try {
				return (await lcd<{ tx_response: LcdTxResponse }>(`/cosmos/tx/v1beta1/txs/${txHash}`)).tx_response
			} catch {
				// Not in a block yet (404), or a node hiccup: ask again.
			}
		}
	}
	const tx = await lookFor()
	if (tx) return tx
	const fate = await fateOf({ txHash, timeoutHeight }, ENDPOINTS.lcd, FOLLOW_MS)
	return fate === 'never' ? fate : fate && lookFor()
}

// The contract writes its event attributes as JSON ("\"0.05\"", "[{…}]").
function attribute(event: { attributes: { key: string; value: string }[] } | undefined, key: string): unknown {
	const value = event?.attributes.find((a) => a.key === key)?.value
	if (value === undefined) return undefined
	try {
		return JSON.parse(value)
	} catch {
		return value
	}
}

// The chain's words without its noise: a failed execute echoes the whole accept_quote (every quote and signature, and
// "margin", which would pass for a margin problem), wraps the contract's reason in reply/dispatch layers, prints the
// fee granter as raw bytes, and gives "insufficient funds" as its bare SDK code.
function chainReason(raw: string): string {
	return raw
		.replace(/failed to execute message; message sender:"[^"]*" contract:"[^"]*" msg:"(?:[^"\\]|\\.)*" : /g, '')
		.replace(/(?:reply: |dispatch: |kind: Other, error: )+/g, '')
		.replace(/^[\s\S]*does not allow to pay fees for [\s\S]*?: (?=basic allowance|fee-grant|fee allowance)/, 'session gas allowance: ')
		.replace(/codespace: sdk, code: 5\b/g, 'insufficient funds')
}

/** A failed settlement: `raw` is the chain's own words (noise removed), '' when it said nothing; `message` a readable sentence. */
export class SettleError extends Error {
	raw: string
	txHash?: string
	constructor(raw: string, txHash?: string, message?: string) {
		const reason = chainReason(raw)
		super(message ?? readableTxError(reason))
		this.raw = reason
		this.txHash = txHash
	}
}
