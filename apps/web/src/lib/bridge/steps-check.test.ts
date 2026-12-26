// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { describe, expect, mock, test } from 'bun:test'

// The chain is asked for a denom's ERC-20: here, one has none.
mock.module('$lib/injective/rpc', () => ({ lcd: async () => ({ token_pair: null }) }))
const { checkSteps } = await import('./steps-check')

const NATIVE = '0x0000000000000000000000000000000000000000'
const USDC = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831'
const ROUTER = '0x663DC15D3C1aC63ff12E45Ab68FeA3F0a883C251'
const THIEF = `0x${'bad0'.repeat(10)}`
const word = (hex) => hex.replace('0x', '').padStart(64, '0')
const arbitrum = { kind: 'evm', id: 'arbitrum', name: 'Arbitrum', chainId: 42161, native: { address: NATIVE, symbol: 'ETH', decimals: 18 } }
const sendUsdc = { chain: arbitrum, token: { address: USDC, decimals: 6 }, amount: 100_000_000n, onTop: 10n ** 15n }
const sendEth = { chain: arbitrum, token: { address: NATIVE, decimals: 18 }, amount: 5n * 10n ** 16n, onTop: 10n ** 15n }

const approve = (over = {}) => ({ kind: 'approve', chainId: 42161, token: USDC, spender: ROUTER, amount: '100000000', ...over })
const call = (over = {}) => ({ kind: 'evm', chainId: 42161, to: ROUTER, data: '0x4d8160ba00000000', value: '1000000000000000', ...over })
const refused = (steps, sending) => expect(checkSteps(steps, sending)).rejects.toThrow("won't sign")

describe('EVM steps', () => {
  test('a route as the bridges return it', async () => {
    await checkSteps([approve(), call()], sendUsdc)
    await checkSteps([call({ value: '51000000000000000' })], sendEth)
    // USDT's allowance is reset first; USDT0 sends a tenth more than its fee, and gets it back.
    await checkSteps([call({ to: USDC, data: `0x095ea7b3${word(ROUTER)}${word('0')}`, value: '0' }), approve(), call({ value: '1100000000000000' })], sendUsdc)
  })
  test('approvals beyond the transfer', async () => {
    await refused([approve({ amount: '100000001' }), call()], sendUsdc)
    await refused([approve({ spender: THIEF }), call()], sendUsdc)
    await refused([approve({ token: ROUTER }), call()], sendUsdc)
    await refused([call({ to: USDC, data: `0x095ea7b3${word(THIEF)}${word('1')}`, value: '0' })], sendUsdc)
  })
  test('calls that move tokens or let others move them', async () => {
    await refused([call({ to: USDC, data: `0xa9059cbb${word(THIEF)}${word('5f5e100')}`, value: '0' })], sendUsdc)
    await refused([call({ data: `0xa9059cbb${word(THIEF)}${word('1')}` })], sendEth)
    await refused([call({ data: `0x23b872dd${word(THIEF).repeat(3)}` })], sendEth)
    await refused([call({ data: `0x8FCBAF0C${word('0').repeat(8)}` })], sendEth)
    await refused([call({ to: '0x000000000022D473030F116dDEE9F6B43aC78BA3' })], sendEth)
  })
  test('more of the gas token than the amount and the fee shown', async () => {
    await refused([call({ value: String(10n ** 18n) })], sendUsdc)
    await refused([call({ value: '51000000000000000' }), call({ value: '51000000000000000' })], sendEth)
    await refused([call({ to: THIEF, data: '0x', value: '50000000000000000' })], sendEth)
  })
  test('another chain', () => refused([call({ chainId: 1 })], sendEth))
})

// ---- Protobuf, as the bridges send Cosmos messages ----

const bytes = (text) => [...new TextEncoder().encode(text)]
const varint = (n) => (n > 127 ? [(n % 128) | 128, ...varint(Math.floor(n / 128))] : [n])
const field = (number, value) => [...varint((number << 3) | 2), ...varint(value.length), ...value]
const coin = (amount, denom) => [...field(1, bytes(denom)), ...field(2, bytes(amount))]
const base64 = (value) => btoa(String.fromCharCode(...value))
const ME = 'osmo1l9mczn5smfztlgpmv226qct2396yrt8vpef82t'
const osmosis = { kind: 'cosmos', id: 'osmosis', name: 'Osmosis', native: { address: 'uosmo', symbol: 'OSMO', decimals: 6 } }
const sendOsmo = { chain: osmosis, token: { address: 'uosmo', decimals: 6 }, amount: 100_000_000n }

const transfer = (coins, sender = ME) => ({
  typeUrl: '/ibc.applications.transfer.v1.MsgTransfer',
  value: base64([...field(1, bytes('transfer')), ...field(2, bytes('channel-122')), ...coins.flatMap((c) => field(3, c)), ...field(4, bytes(sender)), ...field(5, bytes('inj1x')), 0x38, 0x80, 0x01]),
})
const execute = (msg, coins) => ({
  typeUrl: '/cosmwasm.wasm.v1.MsgExecuteContract',
  value: base64([...field(1, bytes(ME)), ...field(2, bytes('osmo10a3k')), ...field(3, bytes(JSON.stringify(msg))), ...coins.flatMap((c) => field(5, c))]),
})
const cosmos = (...messages) => [{ kind: 'cosmos', chainId: 'osmosis-1', signer: ME, messages }]

describe('Cosmos steps', () => {
  test('routes as the bridges return them', async () => {
    await checkSteps(cosmos(transfer([coin('100000000', 'uosmo')])), sendOsmo)
    await checkSteps(cosmos(execute({ swap_and_action: {} }, [coin('100000000', 'uosmo')])), sendOsmo)
  })
  test('INJ and ERC-20s by their bank denoms', async () => {
    const injective = { kind: 'evm', id: 'injective', name: 'Injective', chainId: 1776, native: { address: NATIVE } }
    await checkSteps(cosmos(transfer([coin('5', 'inj')])), { chain: injective, token: { address: NATIVE, decimals: 18 }, amount: 5n })
    await checkSteps(cosmos(transfer([coin('5', `erc20:${USDC}`)])), { chain: injective, token: { address: USDC.toLowerCase(), decimals: 6 }, amount: 5n })
    await refused(cosmos(transfer([coin('5', 'peggy0xdAC17F958D2ee523a2206206994597C13D831ec7')])), { chain: injective, token: { address: NATIVE, decimals: 18 }, amount: 5n })
  })
  test('more than the amount, another token, or another account', async () => {
    await refused(cosmos(transfer([coin('100000001', 'uosmo')])), sendOsmo)
    await refused(cosmos(transfer([coin('100000000', 'uosmo')]), transfer([coin('1', 'uosmo')])), sendOsmo)
    await refused(cosmos(transfer([coin('1', 'uosmo'), coin('100000000', 'uosmo')])), sendOsmo)
    await refused(cosmos(transfer([coin('1', 'uatom')])), sendOsmo)
    await refused(cosmos(transfer([coin('1', 'uosmo')], 'osmo1thief')), sendOsmo)
    await refused(cosmos(transfer([])), sendOsmo)
  })
  test('other messages and contract calls', async () => {
    await refused(cosmos({ typeUrl: '/cosmos.bank.v1beta1.MsgSend', value: '' }), sendOsmo)
    await refused(cosmos(execute({ increase_allowance: { spender: 'osmo1thief', amount: '1' } }, [coin('1', 'uosmo')])), sendOsmo)
    await refused(cosmos(execute({ swap_and_action: {} }, [])), sendOsmo)
    await refused(cosmos(), sendOsmo)
    await refused(cosmos({ typeUrl: '/ibc.applications.transfer.v1.MsgTransfer', value: btoa('not protobuf') }), sendOsmo)
  })
})
