// The Cosmos signing path of broadcast() (tx.ts): account and block from the LCD, simulation, signing with the connected
// wallet, broadcast. It needs sdk-ts (one ~230 KB chunk), so broadcast() loads this module on its first call instead of
// every page loading it at startup. broadcast() keeps the checks before signing, the sequence retry and the error
// wording; this module does what tx.ts's header describes, unchanged.
import { TransactionException } from '@injectivelabs/exceptions'
import {
	BaseAccount,
	ChainRestAuthApi,
	ChainRestTendermintApi,
	SIGN_DIRECT,
	SIGN_EIP712_V2,
	TxClient,
	TxGrpcApi,
	TxRestApi,
	base64ToUint8Array,
	createTransaction,
	createTxRawEIP712,
	createWeb3Extension,
	getEip712TypedDataV2,
	getInjectiveAddress,
	hexToBase64,
	hexToUint8Array,
	recoverTypedSignaturePubKey,
	uint8ArrayToBase64,
	type CreateTransactionArgs,
	type CreateTransactionResult,
	type Msgs,
	type TxRaw,
} from '@injectivelabs/sdk-ts'
import { DEFAULT_GAS_PRICE, getStdFee } from '@injectivelabs/utils'
import type { EvmChain } from '$lib/bridge/api'
import * as evm from '$lib/bridge/wallet.svelte'
import { COSMOS_WALLETS, cosmosProvider, enableChain, type CosmosKind } from '$lib/wallet/cosmos'
import type { WalletKind } from '$lib/wallet/wallet.svelte'
import { restAuth, restTendermint, txRest } from './clients'
import { MAINNET, type Net } from './config'
import { ChainError, INJECTIVE_EVM, TooMuchGas, TxUnconfirmed, rawMessage, type SignedTx, type TxOptions, type TxResult } from './tx'

const TIMEOUT_BLOCKS = 120
// Gas asked for beyond what the simulation used: 30%, but 5M at most (a long multisend uses 50M or more, and what the
// simulation says hardly moves).
const SPARE_GAS = 0.3
const MAX_SPARE_GAS = 5_000_000
/** The chain refuses a tx asking for more (its txfees module's max_gas_wanted_per_tx). */
const MAX_GAS = 75_000_000
const INCLUSION_TIMEOUT_MS = 60_000
// Gas for a tx that can't be simulated: see estimateGas.
const fixedGas = (msgCount: number) => 400_000 + 150_000 * (msgCount - 1)
// Simulated without a pubkey, the chain verifies a stand-in key that costs ~22k gas less than the account's own
// (measured on mainnet: a MsgSend used 117k without, 139k with): added back.
const NO_PUBKEY_GAS = 25_000

// Simulation goes through chain gRPC-web, not the REST LCD: on an error reply the sentry LCD resets the HTTP/2 stream, so
// a browser gets only "The request to /cosmos/tx/v1beta1/simulate has failed." instead of the chain's reason. gRPC-web
// returns the reason (insufficient funds, a contract's refusal…). Broadcasting stays on REST (tx).
type Clients = { auth: ChainRestAuthApi; tendermint: ChainRestTendermintApi; tx: TxRestApi; grpc: TxGrpcApi }
const clients = new Map<Net['id'], Clients>([['mainnet', { auth: restAuth, tendermint: restTendermint, tx: txRest, grpc: new TxGrpcApi(MAINNET.grpc) }]])

function clientsOf(net: Net): Clients {
	let made = clients.get(net.id)
	if (!made) {
		made = { auth: new ChainRestAuthApi(net.lcd), tendermint: new ChainRestTendermintApi(net.lcd), tx: new TxRestApi(net.lcd), grpc: new TxGrpcApi(net.grpc) }
		clients.set(net.id, made)
	}
	return made
}

/**
 * The next sequence of each account that sent from here ("network address"). An LCD node a block behind still gives the
 * last one, and a tx signed with it would be refused.
 */
const nextSequence = new Map<string, number>()

type TxBase = Omit<CreateTransactionArgs, 'pubKey' | 'fee' | 'signMode'> & { message: Msgs[]; memo: string; timeoutHeight: number }
type Fee = ReturnType<typeof getStdFee>
type DirectSigner = { pubKey: string; sign(tx: CreateTransactionResult): Promise<TxRaw> }

/**
 * Signs `msgs` with the connected wallet and broadcasts them (see tx.ts's header for how), at least at `minSequence`.
 * Resolves once the tx is in a block. Throws the raw error (sdk-ts, wallet or ChainError): broadcast() makes it readable.
 */
export async function signAndSend(kind: WalletKind, address: string, msgs: Msgs[], opts: TxOptions, minSequence = 0): Promise<TxResult> {
	const net = opts.net ?? MAINNET
	const { base, direct, pubKey, gas, fee } = await prepare(kind, address, msgs, opts, minSequence)
	if (gas.limit > MAX_GAS) throw new TooMuchGas()
	const txRaw = direct
		? await direct.sign(createTransaction({ ...base, fee, pubKey: direct.pubKey, signMode: SIGN_DIRECT }))
		: await signEip712(net, base, fee, address, pubKey)

	const signed: SignedTx = { txHash: TxClient.hash(txRaw), timeoutHeight: base.timeoutHeight }
	opts.onsigned?.(signed)
	try {
		const tx = await clientsOf(net).tx.broadcast(txRaw, { timeout: INCLUSION_TIMEOUT_MS })
		nextSequence.set(`${net.id} ${address}`, base.sequence + 1)
		return { txHash: tx.txHash, height: tx.height }
	} catch (err) {
		if (turnedDown(err)) throw err
		throw new TxUnconfirmed(rawMessage(err), signed)
	}
}

// Whether the chain itself said no: refused as it was sent (so never in a block), or in a block and failed. After any
// other error (a timeout, a dropped connection, a gateway's 502) the tx may be on its way all the same, and so it may
// when a node says it already has this very tx.
const turnedDown = (err: unknown) => err instanceof TransactionException && !/already (exists )?in (the )?(mempool|cache)/i.test(rawMessage(err))

/**
 * The gas `msgs` use, the limit broadcast() would set and its fee (INJ base units): simulated as the connected wallet will
 * sign it, without signing. Throws the chain's refusal, raw.
 */
export async function simulateFee(kind: WalletKind, address: string, msgs: Msgs[], opts: TxOptions): Promise<{ used: number; gas: number; fee: bigint }> {
	const { gas, fee } = await prepare(kind, address, msgs, opts)
	return { used: gas.used, gas: gas.limit, fee: BigInt(fee.amount[0]?.amount ?? '0') }
}

/** Everything a tx needs before it's signed: the account, the block it expires at, who signs, and the simulated fee. */
async function prepare(kind: WalletKind, address: string, msgs: Msgs[], { memo = '', net = MAINNET, timeoutBlocks = TIMEOUT_BLOCKS }: TxOptions, minSequence = 0) {
	const [account, block] = await Promise.all([fetchAccount(net, address), clientsOf(net).tendermint.fetchLatestBlock()])
	const base: TxBase = {
		message: msgs,
		memo,
		chainId: net.chainId,
		accountNumber: account.accountNumber,
		sequence: Math.max(account.sequence, minSequence, nextSequence.get(`${net.id} ${address}`) ?? 0),
		timeoutHeight: Number(block.header.height) + timeoutBlocks,
	}
	const direct = kind === 'evm' ? undefined : await directSigner(kind, address, net)
	const pubKey = direct?.pubKey ?? account.pubKey
	const gas = await estimateGas(net, base, pubKey, direct ? SIGN_DIRECT : SIGN_EIP712_V2)
	return { base, direct, pubKey, gas, fee: getStdFee({ gas: String(gas.limit), gasPrice: DEFAULT_GAS_PRICE }) }
}

type Account = { accountNumber: number; sequence: number; pubKey?: string }

async function fetchAccount(net: Net, address: string): Promise<Account> {
	try {
		const account = BaseAccount.fromRestCosmosApi(await clientsOf(net).auth.fetchCosmosAccount(address))
		return { accountNumber: account.accountNumber, sequence: account.sequence, pubKey: account.pubKey.key || undefined }
	} catch (err) {
		if (/not found/i.test(rawMessage(err))) throw new ChainError(rawMessage(err), `This account isn’t on Injective${net.id === 'testnet' ? ' testnet' : ''} yet. Send it some INJ for gas, then try again.`)
		throw err
	}
}

// Simulates the tx as it will be signed, without a signature, so the chain's refusal (insufficient funds, a contract or
// order error…) reaches the user before the wallet opens.
async function estimateGas(net: Net, base: TxBase, pubKey: string | undefined, signMode: CreateTransactionArgs['signMode']): Promise<{ used: number; limit: number }> {
	const fee = getStdFee({ gas: String(fixedGas(base.message.length)), gasPrice: DEFAULT_GAS_PRICE })
	// sdk-ts types pubKey as required; left out, the signer's public_key stays unset (a new account has none yet).
	const { txRaw } = createTransaction({ ...base, fee, pubKey: pubKey as string, signMode })
	try {
		const { gasInfo } = await clientsOf(net).grpc.simulate(txRaw)
		const used = gasInfo.gasUsed + (pubKey ? 0 : NO_PUBKEY_GAS)
		const limit = Math.ceil(used + Math.min(used * SPARE_GAS, MAX_SPARE_GAS))
		return { used, limit: Math.max(used, Math.min(limit, MAX_GAS)) }
	} catch (err) {
		const raw = rawMessage(err)
		// An account the chain has no pubkey for yet (an EVM wallet's first tx) may fail simulation for that reason alone:
		// its pubkey only comes with the signature. It's sent with a fixed gas limit instead.
		if (!pubKey && /pub ?key|signature|sign ?mode|signer/i.test(raw)) {
			const gas = fixedGas(base.message.length)
			return { used: gas, limit: gas }
		}
		throw new ChainError(raw)
	}
}

async function directSigner(kind: Exclude<WalletKind, 'evm'>, address: string, net: Net): Promise<DirectSigner> {
	if (kind === 'dev') return devSigner(address)
	return cosmosSigner(kind, address, net)
}

async function cosmosSigner(kind: CosmosKind, address: string, { id, chainId }: Net): Promise<DirectSigner> {
	const p = cosmosProvider(kind)
	const { name } = COSMOS_WALLETS[kind]
	if (!p) throw new Error(`${name} isn’t available. Reload the page and try again.`)
	// Connecting asked for mainnet only.
	if (id === 'testnet') await enableChain(p, chainId)
	const key = await p.getKey(chainId)
	if (key.bech32Address !== address) throw new Error(`${name} switched accounts. Check the account, then try again.`)
	// Ledger on Injective signs EIP-712 or Amino only, not the SignDoc.
	if (key.isNanoLedger) throw new Error(`Ledger accounts in ${name} can’t sign here. Connect your Ledger through MetaMask or Rabby instead.`)
	return {
		pubKey: uint8ArrayToBase64(key.pubKey),
		async sign({ txRaw, signDoc }) {
			const n = signDoc.accountNumber
			// A Long, as these wallets expect: they read it with toString(), some with low and high.
			const accountNumber = { low: Number(n & 0xffffffffn) | 0, high: Number(n >> 32n) | 0, unsigned: true, toString: () => n.toString() }
			const { signed, signature } = await p.signDirect(
				chainId,
				address,
				{ bodyBytes: signDoc.bodyBytes, authInfoBytes: signDoc.authInfoBytes, chainId, accountNumber },
				{ preferNoSetFee: true },
			)
			// The wallet may still change the fee: the bytes it signed are the ones to broadcast.
			txRaw.bodyBytes = signed.bodyBytes
			txRaw.authInfoBytes = signed.authInfoBytes
			txRaw.signatures = [base64ToUint8Array(signature.signature)]
			return txRaw
		},
	}
}

// Inside `if (import.meta.env.DEV)` so production builds drop the dev module entirely.
async function devSigner(address: string): Promise<DirectSigner> {
	if (import.meta.env.DEV) {
		const { devKey } = await import('$lib/wallet/dev')
		const key = devKey()
		if (key.toBech32() !== address) throw new Error('The dev key changed. Reload the page.')
		return {
			pubKey: key.toPublicKey().toBase64(),
			async sign({ txRaw, signBytes }) {
				txRaw.signatures = [key.sign(signBytes)]
				return txRaw
			},
		}
	}
	throw new Error('The dev key exists only in development.')
}

type EvmChainId = Parameters<typeof createWeb3Extension>[0]['evmChainId']

const INJECTIVE_EVM_TESTNET: EvmChain = {
	kind: 'evm',
	id: 'injective-evm-testnet',
	name: 'Injective EVM Testnet',
	chainId: 1439,
	// For the wallet only, which checks it before it adds the network. Injective's own (testnet.sentry.chain.json-rpc…)
	// answered 503 when this was written.
	rpc: 'https://injectiveevm-testnet-rpc.polkachu.com',
	native: { address: '0x0000000000000000000000000000000000000000', symbol: 'INJ', name: 'Injective', decimals: 18 },
	explorer: 'https://testnet.blockscout.injective.network/tx/{tx}',
	via: [],
	send: false,
}

// Wallets refuse typed data whose domain is for another chain than the one they're on. Injective takes its EVM's chain id
// (1776, on testnet 1439), and mainnet Ethereum's (1) as well. The wallet signs where it is if it's on one of them, else
// it's switched to Injective EVM.
const SIGN_ON: Record<Net['id'], { chain: EvmChain; or?: number }> = {
	mainnet: { chain: INJECTIVE_EVM, or: 1 },
	testnet: { chain: INJECTIVE_EVM_TESTNET },
}

async function signingChain(net: Net): Promise<EvmChainId> {
	const { chain, or } = SIGN_ON[net.id]
	const now = await evm.currentChain()
	if (now === or) return now as EvmChainId
	await evm.switchChain(chain)
	return chain.chainId as EvmChainId
}

async function signEip712(net: Net, base: TxBase, fee: Fee, address: string, pubKey: string | undefined): Promise<TxRaw> {
	const evmChainId = await signingChain(net)
	// The messages name this account as their sender: the wallet must still be on it.
	if (!evm.wallet.address || getInjectiveAddress(evm.wallet.address) !== address)
		throw new Error('Your wallet switched accounts. Check the account, then try again.')
	const typedData = getEip712TypedDataV2({
		msgs: base.message,
		fee,
		evmChainId,
		tx: {
			memo: base.memo,
			accountNumber: String(base.accountNumber),
			sequence: String(base.sequence),
			timeoutHeight: String(base.timeoutHeight),
			chainId: net.chainId,
		},
	})
	const signature = await evm.signTypedData(typedData)
	// A new account has no pubkey on chain yet: it's recovered from the signature (the chain checks it's the sender's).
	// sdk-ts writes the domain's chainId as hex text, which viem's type doesn't allow but its hashing reads.
	const recoverable = typedData as unknown as Parameters<typeof recoverTypedSignaturePubKey>[0]
	const key = pubKey ?? hexToBase64(await recoverTypedSignaturePubKey(recoverable, signature))
	const { txRaw } = createTransaction({ ...base, fee, pubKey: key, signMode: SIGN_EIP712_V2 })
	const signed = createTxRawEIP712(txRaw, createWeb3Extension({ evmChainId }))
	signed.signatures = [hexToUint8Array(signature)]
	return signed
}
