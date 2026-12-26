import { EVM_CHAIN_ID, INJ_DENOM } from '$lib/injective/config'
import { lcd } from '$lib/injective/rpc'
import { isNative, NATIVE, sameAddress, type Chain, type Step, type SwapQuote, type Token, type TypedData } from './api'
import { parseAmount } from './evm'
import { safeHttps } from './safe-url'

// The bridge API (and the bridges behind it) builds the steps the wallet signs. A compromised or mistaken API could ask
// for more than the transfer: an approval, tokens or gas beyond it, a signature that hands funds over. Wallets show it,
// but few people read it. So every step is checked here against what the user asked to send, before any wallet prompt,
// and anything outside the shapes today's routes use is refused. A route whose shape changes then stops working (safely)
// until it's checked and added here. What this can't tell is whether a bridge's own contract is the right one, or where
// it delivers: at worst that puts the amount being sent at risk, as with any bridge.

class StepRefused extends Error {}
function refuse(what: string): never {
  throw new StepRefused(`The bridge returned a step this app won't sign: ${what}.`)
}

// What the user asked to send: a route may spend this token, up to this amount (base units), from this chain, and onTop of
// the chain's gas token besides (its costNative: what the bridge charges, shown before sending).
export type Sending = { chain: Chain; token: Pick<Token, 'address' | 'decimals'>; amount: bigint; onTop?: bigint }

type Fields = [name: string, type: string][]
// The exact types of a typed-data message: the same structs, the same fields in the same order.
const sameTypes = (types: TypedData['types'], expected: Record<string, Fields>) =>
  Object.keys(types).length === Object.keys(expected).length &&
  Object.entries(expected).every(([struct, fields]) => {
    const got = types[struct]
    return Array.isArray(got) && got.length === fields.length && fields.every(([name, type], i) => got[i]?.name === name && got[i]?.type === type)
  })

// ---- EVM transactions and approvals -----------------------------------------------------------------

const PERMIT2 = '0x000000000022d473030f116ddee9f6b43ac78ba3' // a signature away from moving any token approved to it
const RESET = /^0x095ea7b3[0-9a-f]{64}0{64}$/i // approve(address, 0)
// The calls that move a token out of the wallet, or let someone else do it, on whatever token they're made. A route's
// transaction calls its bridge's contract, which takes the approved amount: it's never one of these.
const TOKEN_CALLS = new Set([
  '0x095ea7b3', // approve(address,uint256)
  '0x426a8493', // approve(address,uint256,uint256)
  '0x39509351', // increaseAllowance(address,uint256)
  '0xd73dd623', // increaseApproval(address,uint256)
  '0xcae9ca51', // approveAndCall(address,uint256,bytes)
  '0xc04a8a10', // approveDelegation(address,uint256): borrowing against the wallet's deposits
  '0xa22cb465', // setApprovalForAll(address,bool)
  '0x558a7297', // setOperator(address,bool)
  '0x959b8c3f', // authorizeOperator(address)
  '0xd505accf', // permit(address,address,uint256,uint256,uint8,bytes32,bytes32)
  '0x9fd5a6cf', // permit(address,address,uint256,uint256,bytes)
  '0x8fcbaf0c', // permit(address,address,uint256,uint256,bool,uint8,bytes32,bytes32)
  '0xa9059cbb', // transfer(address,uint256)
  '0x095bcdb6', // transfer(address,uint256,uint256)
  '0x23b872dd', // transferFrom(address,address,uint256)
  '0x42842e0e', // safeTransferFrom(address,address,uint256)
  '0xb88d4fde', // safeTransferFrom(address,address,uint256,bytes)
  '0xf242432a', // safeTransferFrom(address,address,uint256,uint256,bytes)
  '0x2eb2c2d6', // safeBatchTransferFrom(address,address,uint256[],uint256[],bytes)
  '0x4000aea0', // transferAndCall(address,uint256,bytes)
  '0x1296ee62', // transferAndCall(address,uint256)
  '0x9bd9bbc6', // send(address,uint256,bytes)
])

// Allowances come as approve steps (checked below), which the app sends for the transfer's amount. As a plain transaction
// only a reset to 0 passes (Relay sends USDT's that way, before a new allowance).
function checkCall(step: Extract<Step, { kind: 'evm' }>, sending: Sending) {
  if (RESET.test(step.data)) return
  if (sameAddress(step.to, PERMIT2)) refuse('a call to Permit2')
  if (sameAddress(step.to, sending.token.address)) refuse(`a call to the token itself (${step.to})`)
  if (!/^0x[0-9a-f]{8}/i.test(step.data)) refuse(`a payment to ${step.to}, not a bridge's contract`)
  if (TOKEN_CALLS.has(step.data.slice(0, 10).toLowerCase())) refuse(`a transaction that moves tokens, or lets others move them (${step.to})`)
}

// The gas token that leaves with a route's transactions: the amount, when that's what is sent, and what the bridge charges
// on top. A quarter more passes: some add a margin that comes back (USDT0 adds a tenth).
function checkValue(steps: Step[], { chain, token, amount, onTop = 0n }: Sending) {
  let value = 0n
  for (const step of steps) {
    if (step.kind !== 'evm') continue
    if (!/^(\d+|0x[0-9a-f]+)$/i.test(step.value)) refuse(`a payment of ${step.value}`)
    value += BigInt(step.value)
  }
  const most = (isNative(chain, token.address) ? amount : 0n) + onTop + onTop / 4n
  if (value > most) refuse(`a payment of ${value} in the gas token, more than the ${most} this transfer takes`)
}

// The token sent, at most the amount sent (no route adds a fee in that token on top today: they all approve exactly the
// amount), for the contract the route's next transaction calls.
function checkApprove(step: Extract<Step, { kind: 'approve' }>, next: Step | undefined, sending: Sending) {
  if (!sameAddress(step.token, sending.token.address)) refuse(`an approval of another token (${step.token})`)
  if (!/^\d+$/.test(step.amount) || BigInt(step.amount) > sending.amount) refuse(`an approval of ${step.amount}, more than the ${sending.amount} being sent`)
  if (next?.kind !== 'evm' || !sameAddress(step.spender, next.to)) refuse(`an approval for ${step.spender}, which isn't the contract the transfer calls`)
}

// ---- Signatures ---------------------------------------------------------------------------------------

// The typed data routes ask the wallet to sign, and where each signature may be posted. Only Relay asks for one, from
// Hyperliquid: a nonce mapping that ties the transfer's Hyperliquid nonce to its order, and moves nothing. Relay gives
// chainId 1; the wallet signs it at its own chain (see runSteps). From Relay's quotes on 2026-12-18.
const SIGNATURES: { name: string; chainId: number; verifyingContract: string; primaryType: string; types: Record<string, Fields>; host: string }[] = [
  {
    name: 'RelayNonceMapping',
    chainId: 1,
    verifyingContract: '0x0000000000000000000000000000000000000000',
    primaryType: 'NonceMapping',
    types: { NonceMapping: [['chainId', 'string'], ['wallet', 'address'], ['depositor', 'address'], ['id', 'bytes32'], ['nonce', 'uint256']] },
    host: 'api.relay.link',
  },
]
const DOMAIN_KEYS = new Set(['name', 'version', 'chainId', 'verifyingContract'])

function checkSignature(step: Extract<Step, { kind: 'signature' }>) {
  const { domain, primaryType, types } = step.typedData
  const shape = SIGNATURES.find((s) => s.name === domain.name && s.primaryType === primaryType)
  if (!shape) refuse(`a ${primaryType} signature for ${String(domain.name)}`)
  if (Number(domain.chainId) !== shape.chainId || !sameAddress(String(domain.verifyingContract), shape.verifyingContract) || Object.keys(domain).some((key) => !DOMAIN_KEYS.has(key))) {
    refuse(`a ${primaryType} signature on another domain (chain ${String(domain.chainId)}, contract ${String(domain.verifyingContract)})`)
  }
  if (!sameTypes(types, shape.types)) refuse(`a ${primaryType} signature of another shape`)
  const url = safeHttps(step.post.url)
  if (!url || new URL(url).host !== shape.host) refuse(`a signature sent to ${step.post.url}`)
}

// From Hyperliquid, Relay's deposit: a sendAsset of the USDC to Relay's Hyperliquid account, sent to Hyperliquid's API.
// The account is the same in every Relay quote from Hyperliquid (2026-12-18); USDC is the one token sent from there.
const HYPERLIQUID_API = 'https://api.hyperliquid.xyz'
const RELAY_ON_HYPERLIQUID = '0x66cf0aace1b4e562593bec10ec7868fba9932224'
const SEND_ASSET = {
  primaryType: 'HyperliquidTransaction:SendAsset',
  types: {
    'HyperliquidTransaction:SendAsset': [
      ['hyperliquidChain', 'string'],
      ['destination', 'string'],
      ['sourceDex', 'string'],
      ['destinationDex', 'string'],
      ['token', 'string'],
      ['amount', 'string'],
      ['fromSubAccount', 'string'],
      ['nonce', 'uint64'],
    ] as Fields,
  },
  // Every signed field but the destination (an address, any case), the amount and the nonce, as Relay sets it.
  action: { type: 'sendAsset', hyperliquidChain: 'Mainnet', sourceDex: '', destinationDex: '', token: 'USDC:0x6d1e7cde53ba9467b783cb7c530ce054', fromSubAccount: '' },
}

function checkHyperliquid(step: Extract<Step, { kind: 'hyperliquid' }>, sending: Sending) {
  if (step.api !== HYPERLIQUID_API) refuse(`a Hyperliquid transfer sent to ${step.api}`)
  if (step.primaryType !== SEND_ASSET.primaryType || !sameTypes(step.types, SEND_ASSET.types)) refuse(`a ${step.primaryType} signature on Hyperliquid`)
  const { action } = step
  for (const [key, value] of Object.entries(SEND_ASSET.action)) if (action[key] !== value) refuse(`a Hyperliquid transfer with ${key} ${JSON.stringify(action[key])}`)
  if (!sameAddress(String(action.destination), RELAY_ON_HYPERLIQUID)) refuse(`a Hyperliquid transfer to ${String(action.destination)}, not Relay's account`)
  const amount = typeof action.amount === 'string' ? parseAmount(action.amount, sending.token.decimals) : undefined
  if (amount === undefined || amount > sending.amount) refuse(`a Hyperliquid transfer of ${String(action.amount)}, more than is being sent`)
  if (action.nonce !== step.nonce) refuse('a Hyperliquid transfer with another nonce')
}

// ---- Cosmos messages ------------------------------------------------------------------------------------

// The texts and messages inside a protobuf message, by field number (numbers are skipped: none is needed here).
function fieldsOf(bytes: Uint8Array) {
  const fields = new Map<number, Uint8Array[]>()
  let at = 0
  const varint = () => {
    for (let value = 0n, shift = 0n; at < bytes.length && shift < 70n; shift += 7n) {
      const byte = bytes[at++]!
      value |= BigInt(byte & 127) << shift
      if (byte < 128) return value
    }
    return refuse('a message that can’t be read')
  }
  while (at < bytes.length) {
    const key = varint()
    const [number, wire] = [Number(key >> 3n), Number(key & 7n)]
    const length = wire === 0 ? 0 : wire === 2 ? Number(varint()) : bytes.length + 1
    if (at + length > bytes.length) refuse('a message that can’t be read')
    if (wire === 0) varint()
    else fields.set(number, [...(fields.get(number) ?? []), bytes.subarray(at, at + length)])
    at += length
  }
  return fields
}
// A field that's there once at most: given twice, the chain would read another one than this.
function textOf(fields: Map<number, Uint8Array[]>, number: number) {
  const all = fields.get(number) ?? []
  if (all.length > 1) refuse('a message that can’t be read')
  return new TextDecoder().decode(all[0])
}

const TRANSFER = '/ibc.applications.transfer.v1.MsgTransfer'
const EXECUTE = '/cosmwasm.wasm.v1.MsgExecuteContract'
// What Skip's routes call: the entry points of its swap contract (github.com/skip-mev/skip-go-cosmwasm-contracts).
const ENTRY_POINTS = new Set(['swap_and_action', 'swap_and_action_with_recover', 'action', 'action_with_recover'])

function methodOf(msg: string) {
  try {
    const keys = Object.keys(JSON.parse(msg) as object)
    return keys.length === 1 ? keys[0]! : 'several methods'
  } catch {
    return refuse('a contract call that can’t be read')
  }
}

// Whether a bank denom is the token being sent. An ERC-20 on Injective shares its balance with one: erc20:0x…, or the
// denom it was made for (USDT's is peggy0x…), which the chain knows.
async function isSent(denom: string, address: string) {
  if (denom === address) return true
  if (!address.startsWith('0x')) return false
  if (address === NATIVE) return denom === INJ_DENOM
  if (denom.toLowerCase() === `erc20:${address.toLowerCase()}`) return true
  const { token_pair } = await lcd<{ token_pair: { erc20_address: string } | null }>(`/injective/erc20/v1beta1/token_pair_by_denom?bank_denom=${encodeURIComponent(denom)}`)
  return !!token_pair && sameAddress(token_pair.erc20_address, address)
}

// IBC transfers and swaps on Skip's contract, from the signer, that take the token being sent and no more than the amount.
async function checkCosmos({ signer, messages }: Extract<Step, { kind: 'cosmos' }>, sending: Sending) {
  let total = 0n
  for (const { typeUrl, value } of messages) {
    if (typeUrl !== TRANSFER && typeUrl !== EXECUTE) refuse(`a ${typeUrl} message`)
    const fields = fieldsOf(Uint8Array.from(atob(value), (c) => c.charCodeAt(0)))
    if (textOf(fields, typeUrl === TRANSFER ? 4 : 1) !== signer) refuse('a message from another account')
    if (typeUrl === EXECUTE) {
      const method = methodOf(textOf(fields, 3))
      if (!ENTRY_POINTS.has(method)) refuse(`a call of ${method} on ${textOf(fields, 2)}`)
    }
    const coins = fields.get(typeUrl === TRANSFER ? 3 : 5) ?? []
    if (!coins.length) refuse('a message that sends nothing')
    for (const coin of coins.map(fieldsOf)) {
      const [denom, amount] = [textOf(coin, 1), textOf(coin, 2)]
      if (!/^\d+$/.test(amount) || !(await isSent(denom, sending.token.address))) refuse(`a message that sends ${amount} ${denom}`)
      total += BigInt(amount)
    }
  }
  if (!messages.length || total > sending.amount) refuse(`a transaction that sends ${total}, not the ${sending.amount} being sent`)
}

// ---- A route's steps ------------------------------------------------------------------------------------

// Throws StepRefused unless every step is one the app signs for this transfer. Solana transactions are simulated by the
// wallet. A Cosmos transaction signed by an EVM wallet is also checked against its messages (see injective-eip712.ts).
export async function checkSteps(steps: Step[], sending: Sending) {
  for (const [i, step] of steps.entries()) {
    if (step.kind === 'approve' || step.kind === 'evm') {
      if (sending.chain.kind !== 'evm' || step.chainId !== sending.chain.chainId) refuse(`a transaction on chain ${step.chainId}, not ${sending.chain.name}`)
      if (step.kind === 'evm') checkCall(step, sending)
      else checkApprove(step, steps.slice(i + 1).find((s) => s.kind === 'evm'), sending)
    } else if (step.kind === 'signature') checkSignature(step)
    else if (step.kind === 'hyperliquid') checkHyperliquid(step, sending)
    else if (step.kind === 'cosmos') await checkCosmos(step, sending)
    else if (step.kind !== 'solana') refuse(`a step of an unknown kind (${(step as { kind: string }).kind})`)
  }
  checkValue(steps, sending)
}

// ---- Get INJ ------------------------------------------------------------------------------------------

// Get INJ (get-inj.ts) signs an EIP-3009 ReceiveWithAuthorization: it lets one account pull USDC on Injective's EVM.
// Circle's USDC there (viem's USDC list has the same address for chain 1776):
const INJECTIVE_USDC = '0xa00C59fF5a080D2b954d0c75e46E22a0c371235a'
// The bridge server's relayer, which buys the INJ. Its key is the server's secret, so the address is in no source: it's
// what https://bridge.lahn.dev/api/health ("relayer") and /api/swap/quote ("to") answered on 2026-12-18. Should the
// server change relayers, Get INJ stops here until this is updated.
const GET_INJ_RELAYER = '0x854Ee375dd7bb0204588d00f079050C9BC6b145a'
const HOUR = 3600

// The authorization moves exactly the amount entered, to the relayer only, and expires within the hour.
export function checkGetInj(quote: Pick<SwapQuote, 'domain'>, message: { to: string; value: string; validBefore: number }, amount: bigint) {
  const { domain } = quote
  if (!sameAddress(String(domain.verifyingContract), INJECTIVE_USDC) || Number(domain.chainId) !== EVM_CHAIN_ID) {
    refuse(`an authorization for ${String(domain.verifyingContract)} on chain ${String(domain.chainId)}, not USDC on Injective`)
  }
  if (!sameAddress(message.to, GET_INJ_RELAYER)) refuse(`USDC authorized to ${message.to}, not the bridge's relayer`)
  if (message.value !== String(amount)) refuse(`an authorization of ${message.value}, not the ${amount} entered`)
  const now = Math.floor(Date.now() / 1000)
  if (!(message.validBefore > now)) refuse('an authorization that has already expired')
  if (message.validBefore > now + HOUR) refuse('an authorization that stays valid for more than an hour')
}
