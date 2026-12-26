// What a transaction from the indexer's list is busy with (its kind) and what it does in a few words (its label), from
// its first message; an authz exec counts as the first message it runs. The labels are the app's explorer's own
// (apps/web/src/lib/features/explorer/describe/*.ts) for the types seen on the chain and the likely ones; any other type
// reads as its name in words, as the explorer's fallbackLabel does. Synchronous and small: it runs on every transaction.
import { bytesToHex, isHex, parseTransaction, toFunctionSelector, type Hex } from 'viem'
import { encodeBech32 } from '../bech32'
import type { LiveKind, LiveTx } from './types'

type Value = Record<string, unknown>
/** A message: its type URL without the leading slash, and its fields. */
export type Msg = { type: string; value: Value }

/** A transaction as the indexer's /api/explorer/v1/txs lists it: only the fields read here. */
export type IndexerTx = {
	hash: string
	tx_number: number
	block_number: number
	block_unix_timestamp: number
	code: number
	messages?: { type: string; value?: Value | null }[] | null
	signatures?: { address?: string }[] | null
}

const isObj = (x: unknown): x is Value => !!x && typeof x === 'object' && !Array.isArray(x)
const str = (v: Value | undefined, key: string) => (typeof v?.[key] === 'string' ? (v[key] as string) : '')
const arr = (v: Value | undefined, key: string): unknown[] => (Array.isArray(v?.[key]) ? (v[key] as unknown[]) : [])
const typeKey = (type: string) => type.replace(/^\//, '')

/** A nested message in its JSON Any form ({ '@type': '/…', …fields }). */
function fromAny(any: unknown): Msg | undefined {
	if (!isObj(any)) return
	const { '@type': type, ...value } = any
	return typeof type === 'string' ? { type: typeKey(type), value } : undefined
}

/** The message an authz exec runs first (an exec in an exec too); any other message as it is. */
export function unwrap(m: Msg, depth = 0): Msg {
	if (depth > 4) return m
	let inner: Msg | undefined
	if (m.type === 'cosmos.authz.v1beta1.MsgExec') inner = fromAny(arr(m.value, 'msgs')[0])
	else if (m.type === 'cosmos.authz.v1beta1.MsgExecCompat') {
		// MsgExecCompat carries its messages as JSON strings.
		const first = arr(m.value, 'msgs')[0]
		try {
			inner = typeof first === 'string' ? fromAny(JSON.parse(first)) : undefined
		} catch {
			inner = undefined
		}
	}
	return inner ? unwrap(inner, depth + 1) : m
}

/** 'injective.exchange.v1beta1.MsgDeposit' → 'injective.exchange.MsgDeposit': labels and kinds don't depend on the version. */
function unversioned(type: string): string {
	return type
		.split('.')
		.filter((p) => !/^v\d+((alpha|beta)\d+)?$/.test(p))
		.join('.')
}

const msgName = (type: string) => type.split('.').at(-1) ?? type

// --- EVM ----------------------------------------------------------------------------------------------------------------

/** Bytes as the indexer gives them: 0x hex, or base64. */
function bytesOf(s: string): Hex | undefined {
	if (!s) return
	if (isHex(s)) return s
	try {
		return bytesToHex(Buffer.from(s, 'base64'))
	} catch {
		return undefined
	}
}

type EvmCall = { to?: string; value: bigint; input: Hex }

/** The signed EVM transaction a MsgEthereumTx carries; undefined when it can't be read. */
function evmCall(v: Value): EvmCall | undefined {
	const raw = bytesOf(str(v, 'raw'))
	if (!raw || raw.length <= 2) return
	try {
		const t = parseTransaction(raw)
		return { to: t.to ?? undefined, value: t.value ?? 0n, input: t.data ?? '0x' }
	} catch {
		return undefined
	}
}

/** A MsgEthereumTx's sender as inj1…: the 20 bytes of `from`. */
function evmSender(v: Value): string | undefined {
	const hex = bytesOf(str(v, 'from'))
	return hex?.length === 42 ? encodeBech32('inj', Buffer.from(hex.slice(2), 'hex')) : undefined
}

const WINJ = '0x0000000088827d2d103ee2d9a6b781773ae03ffb'

/** The selectors everyone knows, by what the explorer calls them. */
const SELECTORS = new Map<string, string>(
	(
		[
			['Transfer token', ['transfer(address,uint256)', 'transferFrom(address,address,uint256)']],
			['Approve token', ['approve(address,uint256)']],
			[
				'Swap',
				[
					// Choice's aggregator: execute(RouteParams).
					'execute((address,address,uint256,uint256,address,uint256,uint16,address,(uint8,address,address,uint16,bytes)[]))',
					// Uniswap v2-style routers.
					'swapExactTokensForTokens(uint256,uint256,address[],address,uint256)',
					'swapTokensForExactTokens(uint256,uint256,address[],address,uint256)',
					'swapExactETHForTokens(uint256,address[],address,uint256)',
					'swapETHForExactTokens(uint256,address[],address,uint256)',
					'swapExactTokensForETH(uint256,uint256,address[],address,uint256)',
					'swapTokensForExactETH(uint256,uint256,address[],address,uint256)',
					'swapExactTokensForTokensSupportingFeeOnTransferTokens(uint256,uint256,address[],address,uint256)',
					'swapExactETHForTokensSupportingFeeOnTransferTokens(uint256,address[],address,uint256)',
					'swapExactTokensForETHSupportingFeeOnTransferTokens(uint256,uint256,address[],address,uint256)',
					// Uniswap v3 routers (SwapRouter and SwapRouter02) and the universal router.
					'exactInputSingle((address,address,uint24,address,uint256,uint256,uint256,uint160))',
					'exactInputSingle((address,address,uint24,address,uint256,uint256,uint160))',
					'exactInput((bytes,address,uint256,uint256,uint256))',
					'exactInput((bytes,address,uint256,uint256))',
					'exactOutputSingle((address,address,uint24,address,uint256,uint256,uint256,uint160))',
					'exactOutputSingle((address,address,uint24,address,uint256,uint256,uint160))',
					'exactOutput((bytes,address,uint256,uint256,uint256))',
					'exactOutput((bytes,address,uint256,uint256))',
					'execute(bytes,bytes[],uint256)',
					'execute(bytes,bytes[])',
				],
			],
			[
				'Buy meme coin',
				[
					'buy(uint256,uint256,uint256,address,uint256)',
					'buyNative(uint256,uint256,address,uint256)',
					'buy(uint256,uint256,address,uint256,bool)',
				],
			],
			['Sell meme coin', ['sell(uint256,uint256,uint256,uint256)', 'sellNative(uint256,uint256,uint256,uint256)', 'sell(uint256,uint256,address,uint256,bool)']],
			['Multicall', ['multicall(bytes[])', 'multicall(uint256,bytes[])', 'aggregate3((address,bool,bytes)[])', 'aggregate((address,bytes)[])']],
			['Deposit', ['deposit()', 'deposit(uint256)', 'deposit(uint256,address)']],
			['Withdraw', ['withdraw(uint256)', 'withdraw(uint256,address,address)']],
		] as const
	).flatMap(([label, signatures]) => signatures.map((s) => [toFunctionSelector(`function ${s}`), label] as const)),
)

function evmLabel(c: EvmCall | undefined): string {
	if (!c) return 'EVM transaction'
	if (!c.to) return 'Create contract'
	if (c.input === '0x') return 'Send'
	const selector = c.input.slice(0, 10).toLowerCase()
	const label = SELECTORS.get(selector)
	// wINJ's deposit and withdraw are wrapping, as the explorer says.
	if (c.to.toLowerCase() === WINJ && label === 'Deposit') return 'Wrap INJ'
	if (c.to.toLowerCase() === WINJ && label === 'Withdraw') return 'Unwrap INJ'
	return label ?? 'Call contract'
}

const isPlainSend = (c: EvmCall | undefined) => !!c?.to && c.input === '0x'

// --- Kinds --------------------------------------------------------------------------------------------------------------

const DERIVATIVE_FIELDS = [
	'derivative_orders_to_create',
	'derivative_market_orders_to_create',
	'derivative_orders_to_cancel',
	'derivative_market_ids_to_cancel_all',
	'binary_options_orders_to_create',
	'binary_options_market_orders_to_create',
	'binary_options_orders_to_cancel',
	'binary_options_market_ids_to_cancel_all',
]

function exchangeKind(name: string, v: Value): LiveKind {
	if (name === 'MsgBatchUpdateOrders') return DERIVATIVE_FIELDS.some((f) => arr(v, f).length > 0) ? 'perps' : 'spot'
	if (/^Msg(Deposit|Withdraw|SubaccountTransfer|ExternalTransfer)$/.test(name)) return 'transfer'
	if (/Derivative|Perpetual|Position|Margin|Binary|RFQ|Rfq/.test(name)) return 'perps'
	if (/Spot/.test(name)) return 'spot'
	return 'other'
}

/** The kind of a message (already unwrapped). */
export function kindOf(m: Msg): LiveKind {
	const t = m.type
	const name = msgName(t)
	if (t.startsWith('injective.exchange.')) return exchangeKind(name, m.value)
	if (t.startsWith('injective.evm.')) return name === 'MsgEthereumTx' && isPlainSend(evmCall(m.value)) ? 'transfer' : 'evm'
	if (t.startsWith('cosmwasm.') || t.startsWith('injective.wasmx.')) return 'contract'
	if (t.startsWith('cosmos.bank.') || t.startsWith('ibc.applications.transfer.') || t === 'injective.peggy.v1.MsgSendToEth') return 'transfer'
	if (t.startsWith('injective.oracle.')) return 'oracle'
	if (t.startsWith('ibc.core.') || t.startsWith('injective.peggy.')) return 'bridge'
	if (t.startsWith('cosmos.staking.') || t.startsWith('cosmos.distribution.') || t.startsWith('cosmos.slashing.')) return 'stake'
	return 'other'
}

// --- Labels -------------------------------------------------------------------------------------------------------------

/** 'MsgCreateSpotLimitOrder' → 'Create spot limit order' (the explorer's humanizeName). */
export function humanizeName(name: string): string {
	const words = name
		.replace(/^Msg/, '')
		.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
		.replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
		.toLowerCase()
	return words.charAt(0).toUpperCase() + words.slice(1)
}

/** What the explorer says for a type it has no words for: 'Update exchange params', else the name in words. */
function fallbackLabel(type: string): string {
	const parts = type.split('.')
	const name = msgName(type).replace(/Compat$/, '')
	const module = parts.length >= 3 ? parts.at(-3) : undefined
	if (module && name === 'MsgUpdateParams') return `Update ${module} params`
	return humanizeName(name)
}

/** 'create_strategy' → 'Create strategy' (the explorer's humanizeKey, for the plain snake_case keys used here). */
function humanizeKey(key: string): string {
	const text = key.split('_').filter(Boolean).join(' ').toLowerCase()
	return text.charAt(0).toUpperCase() + text.slice(1)
}

/** A contract call by its method, when the method is short and plain; else 'Call contract'. */
function callLabel(v: Value): string {
	let msg = v.msg
	if (typeof msg === 'string') {
		try {
			msg = JSON.parse(msg)
		} catch {
			return 'Call contract'
		}
	}
	const method = isObj(msg) ? Object.keys(msg)[0] : undefined
	if (!method || !/^[a-z][a-z0-9_]{0,39}$/.test(method)) return 'Call contract'
	const words = humanizeKey(method)
	return words.split(' ').length <= 4 ? words : 'Call contract'
}

const ORDER_TYPES = ['UNSPECIFIED', 'BUY', 'SELL', 'STOP_BUY', 'STOP_SELL', 'TAKE_BUY', 'TAKE_SELL', 'BUY_PO', 'SELL_PO', 'BUY_ATOMIC', 'SELL_ATOMIC']

function orderType(x: unknown): string {
	if (typeof x === 'number') return ORDER_TYPES[x] ?? ''
	if (typeof x !== 'string') return ''
	return /^\d+$/.test(x) ? (ORDER_TYPES[Number(x)] ?? '') : x.toUpperCase()
}

const isZero = (s: string) => !s || !/[1-9]/.test(s)

/** The explorer's order label: 'Limit buy', 'Market short', 'Limit close long', 'Stop loss'. */
function orderLabel(v: Value, derivative: boolean, market: boolean): string {
	const order = isObj(v.order) ? v.order : {}
	const type = orderType(order.order_type)
	const buy = type.includes('BUY')
	const style = market ? 'Market' : 'Limit'
	if (!derivative) return `${style} ${buy ? 'buy' : 'sell'}`
	const noMargin = isZero(str(order, 'margin'))
	const direction = noMargin ? (buy ? 'close short' : 'close long') : buy ? 'long' : 'short'
	const stop = type.startsWith('STOP_')
	const take = type.startsWith('TAKE_')
	if (noMargin && stop) return 'Stop loss'
	if (noMargin && take) return 'Take profit'
	if (stop) return `Stop ${direction}`
	if (take) return `Take profit ${direction}`
	return `${style} ${direction}`
}

function batchUpdateLabel(v: Value): string {
	const place = ['spot_orders_to_create', 'spot_market_orders_to_create', 'derivative_orders_to_create', 'derivative_market_orders_to_create', 'binary_options_orders_to_create', 'binary_options_market_orders_to_create'].some(
		(f) => arr(v, f).length > 0,
	)
	const cancel = ['spot_orders_to_cancel', 'derivative_orders_to_cancel', 'binary_options_orders_to_cancel', 'spot_market_ids_to_cancel_all', 'derivative_market_ids_to_cancel_all', 'binary_options_market_ids_to_cancel_all'].some(
		(f) => arr(v, f).length > 0,
	)
	if (place && !cancel) return 'Place orders'
	if (!place && cancel) return 'Cancel orders'
	return 'Update orders'
}

const VOTES: Record<string, string> = { YES: 'Vote yes', NO: 'Vote no', ABSTAIN: 'Abstain', NO_WITH_VETO: 'Vote no with veto' }
const VOTE_NUMBERS = ['', 'YES', 'ABSTAIN', 'NO', 'NO_WITH_VETO']
function voteLabel(v: Value): string {
	const o = v.option
	const name = typeof o === 'number' || (typeof o === 'string' && /^\d+$/.test(o)) ? VOTE_NUMBERS[Number(o)] : String(o ?? '').replace(/^VOTE_OPTION_/, '')
	return VOTES[name ?? ''] ?? 'Vote'
}

const port = (v: Value, side: string) => str(isObj(v.packet) ? v.packet : undefined, side)

type Label = string | ((v: Value) => string)
const order = (derivative: boolean, market: boolean) => (v: Value) => orderLabel(v, derivative, market)

/** By unversioned type ('injective.exchange.MsgDeposit'). */
const LABELS: Record<string, Label> = {
	// Bank, authz, feegrant
	'cosmos.bank.MsgSend': 'Send',
	'cosmos.bank.MsgMultiSend': (v) => (arr(v, 'outputs').length === 1 ? 'Send' : 'Send to many'),
	'cosmos.authz.MsgExec': 'Run messages',
	'cosmos.authz.MsgGrant': 'Grant permission',
	'cosmos.authz.MsgRevoke': 'Revoke permission',
	'cosmos.feegrant.MsgGrantAllowance': 'Grant fee allowance',
	'cosmos.feegrant.MsgRevokeAllowance': 'Revoke fee allowance',
	// Staking and distribution
	'cosmos.staking.MsgDelegate': 'Delegate',
	'cosmos.staking.MsgUndelegate': 'Undelegate',
	'cosmos.staking.MsgBeginRedelegate': 'Redelegate',
	'cosmos.staking.MsgCancelUnbondingDelegation': 'Cancel unbonding',
	'cosmos.staking.MsgCreateValidator': 'Create validator',
	'cosmos.staking.MsgEditValidator': 'Edit validator',
	'cosmos.distribution.MsgWithdrawDelegatorReward': 'Claim rewards',
	'cosmos.distribution.MsgWithdrawValidatorCommission': 'Claim commission',
	'cosmos.distribution.MsgSetWithdrawAddress': 'Set reward address',
	'cosmos.distribution.MsgFundCommunityPool': 'Fund community pool',
	'cosmos.slashing.MsgUnjail': 'Unjail',
	// Governance
	'cosmos.gov.MsgSubmitProposal': 'Submit proposal',
	'cosmos.gov.MsgVote': voteLabel,
	'cosmos.gov.MsgDeposit': 'Deposit on proposal',
	// Exchange
	'injective.exchange.MsgCreateSpotLimitOrder': order(false, false),
	'injective.exchange.MsgCreateSpotMarketOrder': order(false, true),
	'injective.exchange.MsgCreateDerivativeLimitOrder': order(true, false),
	'injective.exchange.MsgCreateDerivativeMarketOrder': order(true, true),
	'injective.exchange.MsgCreateBinaryOptionsLimitOrder': order(true, false),
	'injective.exchange.MsgCreateBinaryOptionsMarketOrder': order(true, true),
	'injective.exchange.MsgCancelSpotOrder': 'Cancel order',
	'injective.exchange.MsgCancelDerivativeOrder': 'Cancel order',
	'injective.exchange.MsgCancelBinaryOptionsOrder': 'Cancel order',
	'injective.exchange.MsgBatchCreateSpotLimitOrders': 'Place orders',
	'injective.exchange.MsgBatchCreateDerivativeLimitOrders': 'Place orders',
	'injective.exchange.MsgBatchCancelSpotOrders': 'Cancel orders',
	'injective.exchange.MsgBatchCancelDerivativeOrders': 'Cancel orders',
	'injective.exchange.MsgBatchCancelBinaryOptionsOrders': 'Cancel orders',
	'injective.exchange.MsgBatchUpdateOrders': batchUpdateLabel,
	'injective.exchange.MsgDeposit': 'Deposit',
	'injective.exchange.MsgWithdraw': 'Withdraw',
	'injective.exchange.MsgSubaccountTransfer': 'Subaccount transfer',
	'injective.exchange.MsgExternalTransfer': 'Transfer to subaccount',
	'injective.exchange.MsgIncreasePositionMargin': 'Add margin',
	'injective.exchange.MsgDecreasePositionMargin': 'Remove margin',
	'injective.exchange.MsgLiquidatePosition': 'Liquidate position',
	'injective.exchange.MsgPrivilegedExecuteContract': 'Execute contract',
	'injective.exchange.MsgRewardsOptOut': 'Opt out of rewards',
	// Contracts
	'cosmwasm.wasm.MsgExecuteContract': callLabel,
	'injective.wasmx.MsgExecuteContractCompat': callLabel,
	'cosmwasm.wasm.MsgInstantiateContract': 'Create contract',
	'cosmwasm.wasm.MsgInstantiateContract2': 'Create contract',
	'cosmwasm.wasm.MsgStoreCode': 'Upload code',
	'cosmwasm.wasm.MsgMigrateContract': 'Migrate contract',
	'cosmwasm.wasm.MsgUpdateAdmin': 'Change admin',
	// EVM
	'injective.evm.MsgEthereumTx': (v) => evmLabel(evmCall(v)),
	// Oracle
	'injective.oracle.MsgRelayChainlinkPrices': 'Relay Chainlink prices',
	'injective.oracle.MsgRelayPythPrices': 'Relay Pyth prices',
	'injective.oracle.MsgRelayPythProPrices': 'Relay Pyth Pro prices',
	'injective.oracle.MsgRelaySedaFastPrices': 'Relay SEDA prices',
	'injective.oracle.MsgRelayStorkPrices': 'Relay Stork prices',
	'injective.oracle.MsgRelayCoinbaseMessages': 'Relay Coinbase prices',
	'injective.oracle.MsgRelayProviderPrices': 'Relay provider prices',
	'injective.oracle.MsgRelayPriceFeedPrice': 'Relay price feed',
	'injective.oracle.MsgRelayBandRates': 'Relay Band rates',
	'injective.oracle.MsgRequestBandIBCRates': 'Request Band rates',
	// IBC
	'ibc.applications.transfer.MsgTransfer': 'IBC transfer',
	'ibc.core.channel.MsgRecvPacket': (v) => (port(v, 'destination_port') === 'transfer' ? 'Receive IBC transfer' : port(v, 'destination_port') === 'icahost' ? 'Receive ICA packet' : 'Receive IBC packet'),
	'ibc.core.channel.MsgAcknowledgement': (v) => (port(v, 'source_port') === 'transfer' ? 'Acknowledge transfer' : 'Acknowledge packet'),
	'ibc.core.channel.MsgTimeout': (v) => (port(v, 'source_port') === 'transfer' ? 'Refund IBC transfer' : 'Time out packet'),
	'ibc.core.client.MsgUpdateClient': (v) => (str(isObj(v.client_message) ? v.client_message : undefined, '@type').endsWith('Misbehaviour') ? 'Report misbehaviour' : 'Update IBC client'),
	// Peggy
	'injective.peggy.MsgSendToEth': 'Bridge to Ethereum',
	'injective.peggy.MsgCancelSendToEth': 'Cancel bridge transfer',
	'injective.peggy.MsgRequestBatch': 'Request withdrawal batch',
	'injective.peggy.MsgConfirmBatch': 'Sign withdrawal batch',
	'injective.peggy.MsgValsetConfirm': 'Sign validator set',
	'injective.peggy.MsgDepositClaim': 'Attest deposit',
	'injective.peggy.MsgWithdrawClaim': 'Attest withdrawal',
	'injective.peggy.MsgValsetUpdatedClaim': 'Attest validator set',
	// Tokens, auction, insurance
	'injective.tokenfactory.MsgCreateDenom': 'Create token',
	'injective.tokenfactory.MsgMint': 'Mint',
	'injective.tokenfactory.MsgBurn': 'Burn',
	'injective.tokenfactory.MsgSetDenomMetadata': 'Set token details',
	'injective.auction.MsgBid': 'Bid in burn auction',
	'injective.insurance.MsgUnderwrite': 'Underwrite insurance',
	'injective.insurance.MsgRequestRedemption': 'Redeem insurance',
}

/** What a message (already unwrapped) does, in a few words. */
export function labelOf(m: Msg): string {
	const label = LABELS[unversioned(m.type)]
	if (label === undefined) return fallbackLabel(m.type)
	try {
		return typeof label === 'function' ? label(m.value) : label
	} catch {
		return fallbackLabel(m.type)
	}
}

// --- A transaction ------------------------------------------------------------------------------------------------------

/** A plain send of one coin: what is sent. */
function coinOf(m: Msg): LiveTx['coin'] {
	const one = (coins: unknown[]) => {
		const c = coins[0]
		if (coins.length === 1 && isObj(c) && typeof c.denom === 'string' && typeof c.amount === 'string') return { denom: c.denom, amount: c.amount }
	}
	if (m.type === 'cosmos.bank.v1beta1.MsgSend') return one(arr(m.value, 'amount'))
	// A multi-send to one address reads as "Send" too.
	if (m.type === 'cosmos.bank.v1beta1.MsgMultiSend') {
		const outputs = arr(m.value, 'outputs')
		if (outputs.length === 1 && isObj(outputs[0])) return one(arr(outputs[0], 'coins'))
	}
	if (m.type === 'injective.evm.v1.MsgEthereumTx') {
		const c = evmCall(m.value)
		if (isPlainSend(c) && c!.value > 0n) return { denom: 'inj', amount: c!.value.toString() }
	}
}

/** The few fields kept of a transaction from the indexer's list. */
export function liveTx(tx: IndexerTx): LiveTx {
	const messages = tx.messages ?? []
	const top = messages[0]
	const first = top ? unwrap({ type: typeKey(top.type), value: top.value ?? {} }) : undefined
	const out: LiveTx = {
		hash: tx.hash,
		n: tx.tx_number,
		height: tx.block_number,
		time: tx.block_unix_timestamp,
		kind: first ? kindOf(first) : 'other',
		label: first ? labelOf(first) : 'Transaction',
	}
	const signer = tx.signatures?.[0]?.address
	const sender = signer || (first?.type === 'injective.evm.v1.MsgEthereumTx' ? evmSender(first.value) : undefined)
	if (sender) out.sender = sender
	if (messages.length > 1) out.more = messages.length - 1
	const coin = first && coinOf(first)
	if (coin) out.coin = coin
	if (tx.code !== 0) out.failed = true
	return out
}
