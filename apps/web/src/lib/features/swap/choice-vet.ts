// Every Choice /route answer is checked here before anything is signed, the way Choice's own app checks it
// (choice_v2_frontend src/routing/aggregator.ts, calldata.ts, wasm.ts; docs/research/choice.md §4.4). The API describes
// a route; the transaction is what executes, so every field that decides what is spent and where the output goes is
// held to the request and to addresses this app knows, never to the API's word. Pure functions (viem only), so a
// script can run them against real and tampered answers.
import { decodeAbiParameters, decodeFunctionData, parseAbiParameters, type Hex } from 'viem'

// --- What this app signs for (mainnet) ---

/** Choice's EVM executors (choice.md §1): the aggregator, the UniversalRouter and the ChoiceRouter. */
export const CHOICE_AGGREGATOR: Hex = '0xa705d0D5f549Af25024038dc575E3074B9Bd37c9'
const EVM_EXECUTORS: readonly Hex[] = [CHOICE_AGGREGATOR, '0xDF242D1937Cfaf2F3f5245CFBd5A8F2012cda856', '0xe9Bc816a9aBbF49c47c3540f77650ceaEF5B95e0']
/** The CosmWasm aggregator a WASM route executes on (dex-aggregator 2.2.0), and Injective's CW20 adapter. */
const WASM_AGGREGATOR = 'inj1520rsss9aykhkfmuf89nh5hp2jww770z4u3eu0'
export const CW20_ADAPTER = 'inj14ejqjyq8um4p3xfqj74yld5waqljf88f9eneuk'
/** wINJ: the EVM aggregator may name INJ input in this form (it wraps msg.value itself). */
const WINJ: Hex = '0x0000000088827d2d103ee2d9A6b781773AE03FfB'
/** Choice's treasury, the only recipient an aggregator route fee may have; the contract caps the fee at 1%. */
const TREASURY: Hex = '0xE176FeE809C388113eb022EB11bb830f6260AA1d'
const MAX_FEE_BPS = 100
/** Launch-curve adapters Choice's app trusts (config/adapters.ts): an adapter runs its own code mid-route. */
const TRUSTED_ADAPTERS: readonly Hex[] = ['0xc4907c25789bc92d3D047446086279C7EB41217b', '0xA47DB6B1e393092306D791e657Fa44b3c8410aeD', '0x6f8a9badA85A27BfbED15da2be15f9d31Fa46Af9']
const DEADLINE_HORIZON_S = 86_400n
const ADAPTER_STEP = 5
const CW20 = /^inj1(?:[02-9ac-hj-np-z]{38}|[02-9ac-hj-np-z]{58})$/

// --- Choice's answer (only the fields read here) ---

export type ChoiceLeg = { venue: string; poolId: string; tokenIn: string; tokenOut: string; portionBps: number; amountIn?: string; amountOut?: string }
type WasmExecute = { contract: string; msg: Record<string, unknown>; funds: { denom: string; amount: string }[] }
export type ChoiceRoute = {
	vm?: 'evm' | 'wasm'
	tokenIn: string
	tokenOut: string
	amountIn: string
	amountOut: string
	amountOutMinimum: string
	executor: string
	spender: string | null
	legs?: ChoiceLeg[]
	tx: { to: string; data: string; value: string } | null
	valueRange?: { min: string; max: string } | null
	fee?: { bps: number; amount: string; recipient: string } | null
	inputCap?: unknown
	wasm?: { tokenIn: string; tokenOut: string; minimumReceive: string; tx: WasmExecute; convert?: WasmExecute | null }
}

/** What was asked, in the forms Choice uses: route forms (0x / inj1… / denom) and CosmWasm forms (bank denom / CW20). */
export type Expect = {
	tokenIn: string
	tokenOut: string
	/** CosmWasm forms of the same tokens. */
	wasmIn: string
	wasmOut: string
	amountIn: bigint
	slippageBps: number
	/** The wallet that receives the output (an EVM route bakes it into the calldata). */
	recipient?: Hex
}

/** A Choice answer this app will not sign; the message says why. */
export class Refused extends Error {}

const refuse = (why: string): never => {
	throw new Refused(why)
}
const same = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.toLowerCase() === b.toLowerCase()
const big = (v: unknown): bigint | null => (typeof v === 'string' && /^\d+$/.test(v) ? BigInt(v) : null)
const nativeIn = (e: Expect) => same(e.tokenIn, '0x0000000000000000000000000000000000000000')

/** Checks shared by both VMs: the pair, the amount, and a minimum that is exactly the user's slippage floor. */
function vetCommon(r: ChoiceRoute, e: Expect): { amountOut: bigint; minOut: bigint } {
	// e's ERC-20 forms are the chain's token pairs (forms.ts chainErc20): Choice naming another one is another token.
	if (!same(r.tokenIn, e.tokenIn) || !same(r.tokenOut, e.tokenOut)) refuse('Choice’s route uses a different token than the one you picked.')
	if (r.inputCap) refuse('Choice would fill only part of this amount.')
	if (big(r.amountIn) !== e.amountIn) refuse('Choice answered for a different amount.')
	const amountOut = big(r.amountOut)
	const minOut = big(r.amountOutMinimum)
	if (amountOut === null || minOut === null) refuse('Choice answered without amounts.')
	// The minimum is the whole guard on what comes back: exactly floor(out × (10000 − slippage) / 10000), never zero.
	if (minOut! <= 0n || minOut! > amountOut! || minOut !== (amountOut! * BigInt(10_000 - e.slippageBps)) / 10_000n)
		refuse('Choice set a minimum outside your slippage setting.')
	return { amountOut: amountOut!, minOut: minOut! }
}

/**
 * Checks an answer asked without a wallet (no recipient, so an EVM answer carries no transaction): only a price to
 * show, never one to sign. Throws Refused.
 */
export function vetPriceOnly(r: ChoiceRoute, e: Expect): { amountOut: bigint; minOut: bigint } {
	if (r.vm === 'wasm') return vetWasm(r, e)
	// Only aggregator routes can be signed (see vetEvm), so a price through another executor isn't offered either.
	if (r.executor !== 'aggregator') refuse(UNCHECKED_EXECUTOR)
	return vetCommon(r, e)
}

// --- EVM ---

const UNCHECKED_EXECUTOR = "Choice routed this swap through a contract whose instructions this app can't check."

const routeParams = parseAbiParameters(
	'(address currencyIn, address currencyOut, uint256 amountIn, uint256 minimumReceive, address recipient, uint256 deadline, uint16 feeBps, address feeRecipient, (uint8 kind, address tokenIn, address tokenOut, uint16 shareBps, bytes data)[] steps)',
)
/** ChoiceAggregator 1.1.0 `execute(RouteParams)`, selector 0xddab6e8d. */
export const aggregatorAbi = [{ type: 'function', name: 'execute', stateMutability: 'payable', inputs: [{ ...routeParams[0], name: 'p' }], outputs: [{ name: 'amountOut', type: 'uint256' }] }] as const

export type VettedEvm = {
	amountOut: bigint
	minOut: bigint
	tx: { to: Hex; data: Hex; value: bigint }
	/** Who pulls the ERC-20 input through Permit2 (null: native INJ only, nothing pulled). */
	spender: Hex | null
	fee: { bps: number; amount: bigint } | null
}

/** Checks an EVM answer (a transaction for an EVM wallet) and returns what to sign. Throws Refused. */
export function vetEvm(r: ChoiceRoute, e: Expect, now = Date.now()): VettedEvm {
	if (r.vm === 'wasm') refuse('Choice answered with a CosmWasm route where an EVM one was expected.')
	const { amountOut, minOut } = vetCommon(r, e)
	if (!r.tx) refuse('Choice answered without a transaction.')
	const tx = r.tx!
	const executor = EVM_EXECUTORS.find((a) => same(a, tx.to))
	if (!executor) refuse('Choice named a contract this app does not know. Refusing to sign it.')
	// The aggregator's calldata is decoded and checked field by field below; the routers' isn't, so they aren't signed.
	if (!same(executor, CHOICE_AGGREGATOR)) refuse(UNCHECKED_EXECUTOR)
	const amountIn = e.amountIn
	const native = nativeIn(e)

	// Native INJ goes as msg.value, all of it; an ERC-20 input sends none.
	const value = big(tx.value || '0')
	if (value !== (native ? amountIn : 0n)) refuse('Choice asked for a different amount of INJ than this swap spends.')
	const range = r.valueRange ?? null
	if (range && (!native || !same(executor, CHOICE_AGGREGATOR) || big(range.min) !== 0n || big(range.max) !== amountIn))
		refuse('Choice offered a way to pay that this route cannot take.')

	// The spender pulls the input through Permit2, so it must be the executor itself; only native INJ may name none.
	let spender: Hex | null = null
	if (r.spender === null) {
		if (!native) refuse('Choice named no spender for a token it has to pull.')
	} else {
		if (!EVM_EXECUTORS.some((a) => same(a, r.spender)) || !same(r.spender, executor)) refuse('Choice named an unknown spender. Refusing.')
		spender = executor!
	}

	let fee: VettedEvm['fee'] = null
	if (r.fee) {
		const feeAmount = big(r.fee.amount)
		if (!same(executor, CHOICE_AGGREGATOR) || !Number.isInteger(r.fee.bps) || r.fee.bps <= 0 || r.fee.bps > MAX_FEE_BPS || feeAmount === null || !same(r.fee.recipient, TREASURY))
			refuse('Choice asked for a fee this app does not recognise. Refusing.')
		fee = { bps: r.fee.bps, amount: feeAmount! }
	}

	if (same(executor, CHOICE_AGGREGATOR)) vetAggregatorCalldata(tx.data as Hex, e, minOut, fee, now)
	return { amountOut, minOut, tx: { to: executor!, data: tx.data as Hex, value: value! }, spender, fee }
}

/** The aggregator's calldata must say what the answer says: this pair, this amount, this wallet, the minimum shown. */
function vetAggregatorCalldata(data: Hex, e: Expect, minOut: bigint, fee: VettedEvm['fee'], now: number) {
	let p: ReturnType<typeof decodeFunctionData<typeof aggregatorAbi>>['args'][0]
	try {
		const decoded = decodeFunctionData({ abi: aggregatorAbi, data })
		if (decoded.functionName !== 'execute') throw new Error()
		p = decoded.args[0]
	} catch {
		return refuse('Choice’s transaction is not a swap this app can read. Refusing to sign it.')
	}
	const currencyInOk = nativeIn(e) ? same(p.currencyIn, '0x0000000000000000000000000000000000000000') || same(p.currencyIn, WINJ) : same(p.currencyIn, e.tokenIn)
	if (!currencyInOk || !same(p.currencyOut, e.tokenOut)) refuse('The transaction swaps a different pair than this quote.')
	if (p.amountIn !== e.amountIn) refuse('The transaction spends a different amount than this quote.')
	if (!e.recipient || !same(p.recipient, e.recipient)) refuse('The transaction pays someone other than this wallet.')
	if (p.minimumReceive !== minOut) refuse('The transaction’s minimum is not the one shown.')
	if (fee ? p.feeBps !== fee.bps || !same(p.feeRecipient, TREASURY) : p.feeBps !== 0 || !same(p.feeRecipient, '0x0000000000000000000000000000000000000000'))
		refuse('The transaction charges a different fee than this quote shows.')
	const nowS = BigInt(Math.floor(now / 1000))
	if (p.deadline <= nowS || p.deadline > nowS + DEADLINE_HORIZON_S) refuse('The transaction’s deadline is out of range.')
	for (const step of p.steps) {
		if (step.kind > ADAPTER_STEP) refuse('Choice’s transaction has a step this app can’t read. Refusing to sign it.')
		if (step.kind !== ADAPTER_STEP) continue
		let adapter: Hex
		try {
			;[adapter] = decodeAbiParameters(parseAbiParameters('address, bytes'), step.data)
		} catch {
			return refuse('Choice’s transaction has a step this app can’t read. Refusing to sign it.')
		}
		if (!TRUSTED_ADAPTERS.some((a) => same(a, adapter))) refuse('The transaction trades through a contract this app does not know. Refusing to sign it.')
	}
}

// --- WASM ---

export type VettedWasm = {
	amountOut: bigint
	minOut: bigint
	/** The messages to sign, in order, as one Cosmos tx: the swap, then the payout's conversion when there is one. */
	messages: WasmExecute[]
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const keysAre = (o: Record<string, unknown>, keys: string[]) => Object.keys(o).sort().join() === [...keys].sort().join()

/** Checks a CosmWasm answer (a Cosmos tx any wallet can sign) and returns the messages to sign. Throws Refused. */
export function vetWasm(r: ChoiceRoute, e: Expect): VettedWasm {
	const detail = r.wasm
	if (r.vm !== 'wasm' || r.executor !== 'wasmAggregator' || r.tx !== null || !detail?.tx) refuse('Choice answered with a CosmWasm route this app cannot read.')
	const { amountOut, minOut } = vetCommon(r, e)
	const { contract, msg, funds } = detail!.tx
	const amountIn = e.amountIn.toString()
	if (detail!.minimumReceive !== r.amountOutMinimum) refuse('Choice set a minimum outside your slippage setting.')
	if (!isObject(msg) || !Array.isArray(funds)) refuse('Choice answered with a message this app does not sign.')

	// A CW20 input is sent by the CW20 contract: exactly `amountIn` to the aggregator, the route riding in its `send`.
	const cw20In = CW20.test(e.wasmIn)
	let route: unknown
	let swap: WasmExecute
	if (cw20In) {
		const send = msg.send
		if (contract !== e.wasmIn || funds.length !== 0) refuse('Choice asked for different funds than this swap spends.')
		if (!keysAre(msg, ['send']) || !isObject(send) || !keysAre(send, ['amount', 'contract', 'msg'])) refuse('Choice answered with a message this app does not sign.')
		const s = send as { contract: unknown; amount: unknown; msg: unknown }
		if (s.contract !== WASM_AGGREGATOR) refuse('Choice named a contract this app does not know. Refusing to sign it.')
		if (s.amount !== amountIn) refuse('Choice asked for different funds than this swap spends.')
		if (typeof s.msg !== 'string') refuse('Choice answered with a message this app does not sign.')
		try {
			route = JSON.parse(atob(s.msg as string))
		} catch {
			refuse('Choice answered with a message this app does not sign.')
		}
		// The bytes that were decoded and checked, sent exactly as checked.
		swap = { contract: e.wasmIn, msg: { send: { contract: WASM_AGGREGATOR, amount: amountIn, msg: s.msg } }, funds: [] }
	} else {
		if (contract !== WASM_AGGREGATOR) refuse('Choice named a contract this app does not know. Refusing to sign it.')
		const coin = funds[0]
		if (funds.length !== 1 || !isObject(coin) || !keysAre(coin, ['amount', 'denom']) || coin.denom !== e.wasmIn || coin.amount !== amountIn)
			refuse('Choice asked for different funds than this swap spends.')
		route = msg
		swap = { contract: WASM_AGGREGATOR, msg, funds: [{ denom: e.wasmIn, amount: amountIn }] }
	}

	const exec = isObject(route) && keysAre(route, ['execute_route']) ? route.execute_route : undefined
	if (!isObject(exec) || !keysAre(exec, ['minimum_receive', 'stages'])) refuse('Choice answered with a message this app does not sign.')
	if ((exec as { minimum_receive: unknown }).minimum_receive !== r.amountOutMinimum) refuse('Choice set a minimum outside your slippage setting.')
	const stages = (exec as { stages: unknown }).stages
	const paid = vetStages(stages, e.wasmOut)

	// The aggregator pays in the form the last stage's first split pays. A CW20 and its adapter denom are one asset:
	// paid in the other form than asked, the swap needs exactly one conversion of the minimum through the adapter.
	const cw20Out = adapterCw20(e.wasmOut)
	const bankOut = CW20.test(e.wasmOut) ? `factory/${CW20_ADAPTER}/${e.wasmOut}` : null
	const min = r.amountOutMinimum
	let convert: WasmExecute | null = null
	if (cw20Out && paid === cw20Out) convert = vetConvert(detail!.convert, { contract: cw20Out, msg: { send: { contract: CW20_ADAPTER, amount: min, msg: '' } }, funds: [] })
	else if (bankOut && paid === bankOut)
		convert = vetConvert(detail!.convert, { contract: CW20_ADAPTER, msg: { redeem_and_transfer: {} }, funds: [{ denom: bankOut, amount: min }] })
	else if (detail!.convert) refuse('Choice added a message this swap does not need.')

	return { amountOut, minOut, messages: convert ? [swap!, convert] : [swap!] }
}

/** Only XYK pool and order book hops, and every split of the last stage pays the output (in either form). */
function vetStages(stages: unknown, out: string): string {
	if (!Array.isArray(stages) || stages.length === 0) return refuse('Choice answered with an empty route.')
	const cw20Out = adapterCw20(out)
	const bankOut = CW20.test(out) ? `factory/${CW20_ADAPTER}/${out}` : null
	let firstPaid = ''
	stages.forEach((stage, i) => {
		const splits = isObject(stage) ? stage.splits : undefined
		if (!Array.isArray(splits) || splits.length === 0) refuse('Choice answered with an empty route.')
		;(splits as unknown[]).forEach((split, j) => {
			const path = isObject(split) ? split.path : undefined
			if (!Array.isArray(path) || path.length === 0) refuse('Choice answered with a message this app does not sign.')
			for (const op of path as unknown[]) {
				const keys = isObject(op) ? Object.keys(op) : []
				if (keys.includes('clmm_swap')) refuse('Swaps through Choice CLMM pools are disabled.')
				if (keys.length !== 1 || (keys[0] !== 'amm_swap' && keys[0] !== 'orderbook_swap')) refuse('Choice answered with a hop this app does not sign.')
			}
			if (i !== stages.length - 1) return
			const asset = paidAsset((path as unknown[])[(path as unknown[]).length - 1])
			if (asset !== out && asset !== cw20Out && asset !== bankOut) refuse('Choice answered with a route that pays a different token.')
			if (j === 0) firstPaid = asset!
		})
	})
	return firstPaid
}

/** What a hop pays: an order book hop's target denom, a pool hop's ask asset (bank denom or CW20 contract). */
function paidAsset(op: unknown): string | null {
	if (!isObject(op)) return null
	const book = op.orderbook_swap
	if (isObject(book)) return typeof book.target_denom === 'string' ? book.target_denom : null
	const pool = op.amm_swap
	const ask = isObject(pool) ? pool.ask_asset_info : undefined
	if (!isObject(ask)) return null
	if (isObject(ask.native_token) && typeof ask.native_token.denom === 'string') return ask.native_token.denom
	if (isObject(ask.token) && typeof ask.token.contract_addr === 'string') return ask.token.contract_addr
	return null
}

/** The CW20 behind an adapter denom `factory/<adapter>/<cw20>`, or null. */
function adapterCw20(denom: string): string | null {
	const prefix = `factory/${CW20_ADAPTER}/`
	const cw20 = denom.startsWith(prefix) ? denom.slice(prefix.length) : ''
	return CW20.test(cw20) ? cw20 : null
}

/** The conversion must be exactly the expected message; it is then signed as rebuilt here, not as sent. */
function vetConvert(convert: unknown, expected: WasmExecute): WasmExecute {
	if (!convert) refuse('Choice left out converting the payout to your wallet balance.')
	if (JSON.stringify(canonical(convert)) !== JSON.stringify(canonical(expected))) refuse('Choice’s conversion message is not the one this swap needs.')
	return expected
}

/** A JSON value with object keys sorted, to compare two messages whatever their key order. */
function canonical(v: unknown): unknown {
	if (Array.isArray(v)) return v.map(canonical)
	if (isObject(v)) return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]))
	return v
}
