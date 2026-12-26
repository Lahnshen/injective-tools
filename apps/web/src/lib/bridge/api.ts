import { deadline } from '$lib/deadline'
import { encode } from './evm'
import { firstOf } from '$lib/first-of'
import { GET_INJ } from './offers'

export type Hex = `0x${string}`

export type Kind = 'evm' | 'solana' | 'cosmos' | 'bitcoin' | 'tron' | 'sui' | 'zcash' | 'ton' | 'xrp' | 'eclipse' | 'hypercore' | 'lighter' | 'aptos' | 'stellar' | 'starknet' | 'iota'
export type Asset = { address: string; symbol: string; name: string; decimals: number; logo?: string }

// A chain the bridges reach (/chains networks). The ones CCTP reaches have a domain.
type ChainBase = {
  id: string // in links and the API: "ethereum", "osmosis", "bitcoin"
  name: string
  logo?: string
  domain?: number
  explorer?: string // a transaction's page, {tx} standing for its hash
  native?: Asset // the gas token, as the chain's token list writes it
  via: string[] // the bridges that reach it
  send: boolean // the app can send from it; the others are destinations only
}
// cosmos: the chain's Cosmos side, when the two are one chain (Injective): its routes over IBC start and end there.
// tokenMessenger and messageTransmitter: the chain's CCTP contracts as the bridge has them (cctp.ts checks them).
export type EvmChain = ChainBase & { kind: 'evm'; chainId: number; rpc?: string; usdc?: Hex; cosmos?: CosmosChain; tokenMessenger?: Hex; messageTransmitter?: Hex }
export type SolanaChain = ChainBase & { kind: 'solana'; usdc: string; rpc?: string } // its addresses are base58
// slip44 is the key type: chains with the same one share an account (60 is Ethereum's: inj1… is the 0x… address).
export type CosmosChain = ChainBase & { kind: 'cosmos'; cosmosId: string; bech32: string; slip44: number; rpc?: string; rest?: string; gas?: { denom: string; price: string } }
export type OtherChain = ChainBase & { kind: Exclude<Kind, 'evm' | 'solana' | 'cosmos'> }
export type Chain = EvmChain | SolanaChain | CosmosChain | OtherChain
// A chain CCTP reaches, with its USDC.
export type CctpChain = (EvmChain & { domain: number; usdc: Hex }) | (SolanaChain & { domain: number })

export type Config = {
  network: 'mainnet' | 'testnet'
  autoRedeem: boolean
  swap: boolean // USDC → INJ swaps for gas
  providers: { id: string; name: string }[] // bridges quoted besides CCTP
  tokenMessenger: Hex
  messageTransmitter: Hex
  networks: (Omit<Chain, 'kind'> & { kind: Kind } & Record<string, unknown>)[]
}

export type Transfer = {
  sourceDomain: number
  sourceChain: string
  destinationDomain: number
  destinationChain: string
  txHash: string
  txUrl?: string
  nonce?: string
  amount?: string
  fee?: string
  sender?: string
  recipient?: string
  status: 'pending' | 'ready' | 'redeemed' | 'restricted'
  note?: string
  redeemTx?: string
  redeemTxUrl?: string
  message?: Hex
  attestation?: Hex
  time?: number // when it was sent (unix seconds), for transfers the server has indexed
}

// fastBps: Fast Transfer fee (bps of the amount), forwardFee: USDC Circle takes to deliver from Injective,
// standardTime: average wait for a standard transfer. Each is null when it doesn't apply.
export type Fees = { fastBps: number | null; forwardFee: string | null; standardTime: string | null }

export const INJECTIVE = 29
export const SOLANA = 5

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

// The bridge's own API (Lahn Bridge backend), open to any app.
const API_URL = (import.meta.env.VITE_BRIDGE_API_URL || 'https://bridge.lahn.dev/api').replace(/\/$/, '')

// A hung request would stall the transfer tracking loop. Redeems wait for the mint, and sometimes for Circle to re-sign.
async function call<T>(path: string, init?: RequestInit, timeoutMs = 30_000): Promise<T> {
  const res = await fetch(API_URL + path, { ...init, signal: deadline(timeoutMs, init?.signal) }).catch(() => {
    throw new ApiError(0, 'Could not reach the bridge server. Please try again.')
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Request failed (${res.status}).`)
  return data
}

// How long the server asks to wait (ms) when it answered 429, also as one of the errors of a race of requests.
export function retryAfter(err: unknown) {
  const limited = [err, ...((err as AggregateError)?.errors ?? [])].find((e): e is ApiError => e instanceof ApiError && e.status === 429)
  return limited && Math.min(Number(/(\d+)\s*s\b/.exec(limited.message)?.[1] ?? 10), 60) * 1000
}

// What a page can't do without. The server takes so many requests at a time, and Consolidate alone asks it about every
// chain: after a 429 it's asked again once the server has room, twice at most, rather than shown as an error.
async function read<T>(path: string, timeoutMs?: number): Promise<T> {
  for (let tries = 3; ; tries--) {
    try {
      return await call<T>(path, undefined, timeoutMs)
    } catch (err) {
      const wait = retryAfter(err)
      if (wait === undefined || wait > 15_000 || tries <= 1) throw err
      await new Promise((resolve) => setTimeout(resolve, wait + Math.random() * 500))
    }
  }
}

// A Solana signature is 64 bytes (~88 base58 characters), a Solana address 32 (32–44 characters).
export const isTxHash = (q: string) => /^0x[0-9a-fA-F]{64}$/.test(q) || /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(q)
export const isAddress = (q: string) => /^0x[0-9a-fA-F]{40}$/.test(q) || /^inj1[02-9ac-hj-np-z]{38}$/i.test(q) || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q)

export const getConfig = async (): Promise<Config> => {
  const config = await read<Config>('/chains')
  return { ...config, swap: config.swap && GET_INJ }
}
// recipientSetup: to Solana, include creating the recipient's USDC account.
export const getFees = (from: number, to: number, recipientSetup = false) => call<Fees>(`/fees/${from}/${to}${recipientSetup ? '?recipientSetup=true' : ''}`)
export const getBalance = (domain: number, address: string) => call<{ balance: string }>(`/balance/${domain}/${address}`)
// A page of every transfer from or to an address, newest first. next is the offset of the next page.
export const getHistory = (address: string, offset = 0) =>
  read<{ transfers: Transfer[]; next: number | null }>(`/history/${address}?offset=${offset}`, 60_000)
export const getTxTransfers = (hash: string, domain?: number) =>
  call<{ transfers: Transfer[] }>(`/tx/${hash}${domain === undefined ? '' : `?domain=${domain}`}`)
// ---- USDC → INJ on Injective, gas free ----------------------------------------------------------------

// What a swap of `amount` USDC buys now, and what the wallet signs to pay for it: an EIP-3009 ReceiveWithAuthorization
// moving the USDC to the relayer (`to`), on the USDC contract's EIP-712 domain.
export type SwapQuote = {
  amount: string // USDC
  inj: string // expected
  minInj: string // the least the swap goes through for
  price: string // USDC per INJ
  to: Hex
  domain: { name: string; version: string; chainId: number; verifyingContract: Hex }
}
export type SwapRequest = { from: Hex; value: string; validAfter: number; validBefore: number; nonce: Hex; signature: Hex; minInj: string }
// pending: the order went through, and the server sends the INJ as soon as it sees the fill.
export type SwapResult = { status: 'done' | 'pending'; txHash: Hex | null; txUrl?: string; inj: string; refund: string | null }

export const getSwapQuote = (amount: string) => call<SwapQuote>(`/swap/quote?amount=${amount}`)
export const swap = (body: SwapRequest) =>
  call<SwapResult>('/swap', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }, 120_000)

// The few Solana RPC calls a transfer from Solana needs, through the server.
export const solanaRpc = async <T>(method: string, params: unknown[]) =>
  (await call<{ result: T }>('/solana', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method, params }) })).result

export const redeem = (txHash: string, domain: number) =>
  call<{ transfers: Transfer[] }>(
    '/redeem',
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ txHash, domain }) },
    150_000,
  )

// ---- Other bridges: tokens, quotes, tracking ------------------------------------------------------------

export const NATIVE = '0x0000000000000000000000000000000000000000' // an EVM chain's gas token
export const SOL = '11111111111111111111111111111111'
export const sameAddress = (a: string, b: string) => (a.startsWith('0x') && b.startsWith('0x') ? a.toLowerCase() === b.toLowerCase() : a === b)
// The chain's gas token: NATIVE on EVM chains, SOL on Solana, the fee denom on Cosmos chains.
export const isNative = (chain: Chain, address: string) => !!chain.native && sameAddress(address, chain.native.address)

export type Token = {
  chain: string // chain id
  address: string // 0x…, a Solana mint, a Cosmos denom…; the chain's native address for its gas token
  symbol: string
  name: string
  decimals: number
  logo?: string
  priceUsd?: number
  verified: boolean
}
export const sameToken = (a: Token, b: Token) => a.chain === b.chain && sameAddress(a.address, b.address)

// What the wallet does, in order. Approvals are skipped when the allowance already covers them.
export type Step =
  | { kind: 'approve'; chainId: number; token: Hex; spender: Hex; amount: string }
  | { kind: 'evm'; chainId: number; to: Hex; data: Hex; value: string; gas?: string }
  | { kind: 'solana'; transaction: string } // base64, for the wallet to sign
  | { kind: 'cosmos'; chainId: string; signer: string; messages: { typeUrl: string; value: string }[]; memo?: string } // protobuf, base64
  // From Hyperliquid, both signed by the EVM wallet at whatever chain it's on (see runSteps): a message authorizing the
  // transfer, posted to url, then the transfer itself, a Hyperliquid action sent to its API. order: the bridge's id for it.
  | { kind: 'signature'; typedData: TypedData; post: { url: string; body: Record<string, unknown> } }
  | { kind: 'hyperliquid'; api: string; action: { type: string } & Record<string, unknown>; nonce: number; types: TypedData['types']; primaryType: string; order: string }
export type TypedData = { domain: Record<string, unknown>; types: Record<string, { name: string; type: string }[]>; primaryType: string; message: Record<string, unknown> }

// Amounts in base units of the destination token. feeUsd is already taken out of amountOut; costUsd / costNative
// (gas token base units) are paid on top.
export type Quote = {
  provider: string
  name: string
  via?: string
  amountOut: string
  minAmountOut: string
  seconds: number
  feeUsd?: number
  costUsd?: number
  costNative?: string
  usdIn?: number // the amount sent and the amount out in USD, as the bridge prices them
  usdOut?: number
  steps: Step[] // empty until asked with the sender's address
  needs?: string[] // chains the route passes through where it needs one of the user's addresses (chain ids)
  side?: string // the id of Injective's Cosmos side, when the route starts or ends there instead of the EVM side
  track: Record<string, string>
  gasTopup?: { amount: string; usd?: number } // the destination's gas token Relay adds, when asked to (topupGasUsd)
}
export type QuoteBody = {
  from: string
  to: string
  fromToken: string
  toToken: string
  amount: string
  sender?: string
  recipient?: string
  addresses?: Record<string, string> // the user's accounts on other chains, by chain id
  slippageBps?: number
  providers?: string[]
  topupGasUsd?: number // Relay only: this many dollars of the destination's gas token on top
}
export type Progress = { status: 'pending' | 'done' | 'failed' | 'refunded'; destinationTx?: string; amountOut?: string; note?: string }

const post = (body: unknown) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
export const getTokens = (chain: string, q = '') => read<{ popular: Token[]; tokens: Token[] }>(`/tokens/${chain}${q ? `?q=${encodeURIComponent(q)}` : ''}`)

// A token's balance in base units. On EVM chains the browser also asks the chain's public RPC itself, and the first answer
// wins: the server may have better RPCs, but where it uses the public ones, its indexer has used up much of their rate limit.
// Solana's public RPC turns browsers away, so Solana (and Cosmos) balances come from the server only.
export function tokenBalance(chain: Chain, owner: string, token: string, signal?: AbortSignal): Promise<bigint> {
  const server = call<{ raw: string }>(`/balance/${chain.id}/${owner}?token=${encodeURIComponent(token)}`, { signal }).then((r) => BigInt(r.raw))
  if (chain.kind !== 'evm' || !chain.rpc || !token.startsWith('0x')) return server // Injective's denoms: the server reads them
  return Promise.any([server, balanceOnChain(chain, owner, token, signal)])
}

// More public nodes that answer browsers, for networks whose usual one often turns people away (checked 2026-12-25).
const MORE_NODES: Record<string, string[]> = {
  metis: ['https://metis-rpc.publicnode.com', 'https://andromeda.metis.io/?owner=1088', 'https://metis.drpc.org', 'https://1088.rpc.thirdweb.com'],
  ronin: ['https://ronin.gateway.tenderly.co', 'https://2020.rpc.thirdweb.com'],
  xdc: ['https://erpc.xinfin.network', 'https://rpc.ankr.com/xdc', 'https://xdc.drpc.org', 'https://rpc.xinfin.network', 'https://xdc.public-rpc.com', 'https://50.rpc.thirdweb.com'],
}

// The same from the chain's own public nodes: the next one is asked too when the one before it fails or is slow.
async function balanceOnChain(chain: EvmChain, owner: string, token: string, signal?: AbortSignal): Promise<bigint> {
  const [method, asked] = token === NATIVE ? ['eth_getBalance', owner] : ['eth_call', { to: token, data: encode.balanceOf(owner as Hex) }]
  const nodes = [chain.rpc, ...(MORE_NODES[chain.id] ?? [])].filter((url) => url !== undefined)
  return firstOf(
    nodes.map((url) => async () => BigInt(await rpc<string>(url, method!, [asked, 'latest'], signal))),
    2_000,
  )
}

// A JSON-RPC call to a chain's node, which may not answer: its result (null where the node knows nothing of what was asked).
export async function rpc<T>(url: string, method: string, params: unknown[], signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { ...post({ jsonrpc: '2.0', id: 1, method, params }), signal: deadline(10_000, signal) })
  const data = await res.json()
  if (data.error || !('result' in data)) throw new Error(data.error?.message ?? `RPC error (${res.status})`)
  return data.result
}

export const getQuotes = (body: QuoteBody, signal?: AbortSignal) =>
  call<{ quotes: Quote[]; errors: { provider: string; message: string }[] }>('/quotes', { ...post(body), signal }, 20_000)
export const getRouteStatus = (body: { provider: string; txHash: string; from: string | number; to: string | number; track: Record<string, string> }) =>
  call<Progress>('/quotes/status', post(body))

// ---- Sending from Cosmos chains: the server builds the transaction, the wallet signs it, the server broadcasts it -----

export type PreparedTx = { chainId: string; accountNumber: string; bodyBytes: string; authInfoBytes: string; fee: { denom: string; amount: string; gas: string } }
// For an EVM wallet on Injective (evm: the chain id it signs at): the typed data to sign instead of authInfoBytes.
export type Eip712Tx = Omit<PreparedTx, 'authInfoBytes'> & { sequence: string; typedData: TypedData & { message: { context: string; msgs: string } } }
type CosmosMessages = { chain: string; signer: string; messages: { typeUrl: string; value: string }[]; memo?: string }
export const prepareCosmosTx = (body: CosmosMessages & { pubKey: string; algo?: string }) => call<PreparedTx>('/cosmos/prepare', post(body), 45_000)
export const prepareEip712Tx = (body: CosmosMessages & { evm: number }) => call<Eip712Tx>('/cosmos/prepare', post(body), 45_000)
export const broadcastCosmosTx = (body: { chain: string; bodyBytes: string; signature: string } & ({ authInfoBytes: string } | { typedData: Eip712Tx['typedData']; signer: string })) =>
  call<{ txHash: string }>('/cosmos/broadcast', post(body))
export const cosmosTxStatus = (chain: string, hash: string) => call<{ status: 'pending' | 'success' | 'failed'; height?: string; error?: string }>(`/cosmos/tx/${chain}/${hash}`)

// ---- Onboard (Consolidate in the app): what a wallet holds on every network, moved into one stable ------

// A chain the server consolidates to: its canonical stables (USDC first), and how its gas works. The app takes Injective's
// only (see destination in onboard.svelte.ts). stable: the stable pays the gas there (Arc, Noble…). receiveOnly: the app
// can't sign there (Tron, Sui), so it needs a pasted recipient and plans no gas.
export type Destination = { chain: string; tokens: Token[]; gas: { stable: boolean; starterUsd: number; hasGasUsd: number }; receiveOnly: boolean }
// scan: the chains holdings are read on. minRedeemUsdc: below it, CCTP burns to Injective aren't minted by the server.
// getInj: the gas-free USDC → INJ swap, when the server offers it, and its minimum (USDC).
export type OnboardConfig = {
  destinations: Destination[]
  scan: { evm: string[]; cosmos: string[]; solana: boolean; hyperliquid: boolean }
  minRedeemUsdc: string
  getInj: { enabled: boolean; min: string }
}

// raw: base units held. usd: what it's worth, when priced; source: where that price came from. native: the chain's gas
// token. stable: one of the canonical stables. illiquid: it looks unsellable (worth too much of its market cap or trading).
// unsupported: no bridge lists it, so it's shown for its value but can't be moved.
export type Holding = {
  token: Token
  raw: string
  usd?: number
  price?: number
  source?: 'stable' | 'list' | 'market' | 'symbol'
  native?: boolean
  stable?: 'usdc' | 'usdt'
  illiquid?: boolean
  unsupported?: boolean
}
export type Accounts = { evm?: string; solana?: string; cosmos?: Record<string, string> } // cosmos: by chain id
export type ChainHoldings = { chain: string; holdings: Holding[]; error?: string }

// One transaction (or signature) of a plan, in base units. base: the part of amount the selection holds up front; the rest
// comes from the legs in inputs. after: legs to finish first. cctp: the burn's options and fees as /fees gave them.
export type Leg = {
  id: string
  kind: 'swap' | 'bridge' | 'cctp' | 'get-inj'
  purpose: 'consolidate' | 'gas' | 'refuel'
  from: string
  to: string
  fromToken: Token
  toToken: Token
  amount: string
  base: string
  inputs?: string[]
  after?: string[]
  provider: string
  name: string
  via?: string
  side?: string
  wallet: 'evm' | 'solana' | 'cosmos'
  amountOut: string
  minAmountOut: string
  seconds: number
  feeUsd?: number
  costUsd?: number
  usdIn?: number
  usdOut?: number
  topupGasUsd?: number
  feeNative?: string // what it pays in its chain's gas token on top of the amount (deBridge's fixed fee)
  cctp?: { fast: boolean; forward: boolean; fastBps: number | null; forwardFee: string | null; recipientSetup: boolean }
  needs?: string[]
  group?: number // the group of accounts that sends it, by its place in the plan's body (absent: the first)
}
export type Dropped = 'too-small' | 'no-route' | 'high-loss' | 'illiquid' | 'needs-gas' | 'needs-wallet' | 'unsupported'
export type Plan = {
  legs: Leg[]
  dropped: { chain: string; token: Token; amount: string; usd?: number; reason: Dropped; detail: string; group?: number }[]
  summary: { usdIn: number; amountOut: string; minAmountOut: string; feesUsd: number; costUsd: number; seconds: number }
  gas: { kind: 'none' | 'has-gas' | 'stable' | 'get-inj' | 'topup' | 'leg' | 'unavailable'; usd?: number; detail: string }
}
// What one group of accounts moves: natives are its gas token balances, by chain id (the destination's too); unknown ones
// left out.
export type PlanPart = { sender: Accounts; items: { chain: string; token: string; amount: string; usd?: number }[]; natives: Record<string, string> }
// others: the user's other accounts in the same wallets, a group each, planned on their own; the first group gets the
// destination's gas.
export type PlanBody = PlanPart & {
  to: string
  toToken: string
  recipient?: string
  others?: PlanPart[]
  gas?: boolean
  slippageBps?: number
}

export const getOnboard = async (): Promise<OnboardConfig> => {
  const config = await call<OnboardConfig>('/onboard')
  return { ...config, getInj: { ...config.getInj, enabled: config.getInj.enabled && GET_INJ } }
}
// Several calls in parallel, a few chains each, so the list fills in as they answer. fresh: not from the server's cache of
// the last minute (after a run, or on Rescan).
export const getHoldings = (body: Accounts & { chains?: string[]; fresh?: boolean }, signal?: AbortSignal) => call<{ chains: ChainHoldings[] }>('/holdings', { ...post(body), signal }, 75_000)
// What an account holds on an EVM chain the server can't read at the moment, from the chain's own nodes: the gas token and
// the tokens the bridge lists there. Fails for a chain with a longer list: reading a part of it would hide the rest.
const FEW_TOKENS = 12
export async function holdingsOnChain(chain: EvmChain, owner: string, signal?: AbortSignal): Promise<Holding[]> {
  const { popular, tokens } = await getTokens(chain.id)
  const list = [...popular, ...tokens].filter((t, i, all) => all.findIndex((other) => sameToken(t, other)) === i)
  if (!list.length || list.length > FEW_TOKENS) throw new Error(`Could not read ${chain.name}.`)
  const amounts = await Promise.all(list.map((t) => balanceOnChain(chain, owner, t.address, signal)))
  return list.flatMap((token, i): Holding[] => {
    const raw = amounts[i]!
    if (raw === 0n) return []
    const usd = token.priceUsd === undefined ? undefined : (Number(raw) / 10 ** token.decimals) * token.priceUsd
    const native = isNative(chain, token.address)
    return [{ token, raw: String(raw), usd, price: token.priceUsd, source: usd === undefined ? undefined : 'list', native: native || undefined, stable: chain.usdc && sameAddress(chain.usdc, token.address) ? 'usdc' : undefined }]
  })
}
export const planOnboard = (body: PlanBody, signal?: AbortSignal) => call<Plan>('/onboard/plan', { ...post(body), signal }, 60_000)
