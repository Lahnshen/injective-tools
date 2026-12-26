import { describe, expect, test } from 'bun:test'
import { encodeFunctionData, erc20Abi, parseAbi, serializeTransaction, type Hex } from 'viem'
import { kindOf, labelOf, liveTx, unwrap, type IndexerTx, type Msg } from './kinds'

const msg = (type: string, value: Record<string, unknown> = {}): Msg => ({ type, value })
const ex = (name: string, value: Record<string, unknown> = {}) => msg(`injective.exchange.v2.${name}`, value)

/** A signed EVM transaction as the indexer gives it (the signature is made up: only its shape matters). */
function evm(to: Hex | undefined, data: Hex = '0x', value = 0n): Msg {
	const raw = serializeTransaction(
		{ chainId: 1776, type: 'eip1559', to, data, value, nonce: 1, gas: 100_000n, maxFeePerGas: 1n, maxPriorityFeePerGas: 1n },
		{ r: `0x${'11'.repeat(32)}`, s: `0x${'22'.repeat(32)}`, yParity: 0 },
	)
	return msg('injective.evm.v1.MsgEthereumTx', { raw, from: Buffer.from('ff867e1f46c023dfc10267af765744ef7999f8f2', 'hex').toString('base64') })
}
const TOKEN: Hex = '0x1111111111111111111111111111111111111111'
const WINJ: Hex = '0x0000000088827d2d103ee2d9A6b781773AE03FfB'

describe('kindOf', () => {
	test('exchange messages by what they are about', () => {
		expect(kindOf(ex('MsgCreateDerivativeLimitOrder'))).toBe('perps')
		expect(kindOf(ex('MsgIncreasePositionMargin'))).toBe('perps')
		expect(kindOf(ex('MsgCreateBinaryOptionsMarketOrder'))).toBe('perps')
		expect(kindOf(ex('MsgCreateSpotMarketOrder'))).toBe('spot')
		expect(kindOf(ex('MsgBatchCancelSpotOrders'))).toBe('spot')
		expect(kindOf(ex('MsgDeposit'))).toBe('transfer')
		expect(kindOf(ex('MsgWithdraw'))).toBe('transfer')
		expect(kindOf(ex('MsgSubaccountTransfer'))).toBe('transfer')
		expect(kindOf(ex('MsgExternalTransfer'))).toBe('transfer')
		expect(kindOf(ex('MsgRewardsOptOut'))).toBe('other')
	})

	test('a batch update is perps when it touches a derivative or binary market, else spot', () => {
		expect(kindOf(ex('MsgBatchUpdateOrders', { spot_orders_to_create: [{}], derivative_orders_to_create: [] }))).toBe('spot')
		expect(kindOf(ex('MsgBatchUpdateOrders', { spot_orders_to_create: [{}], derivative_orders_to_cancel: [{}] }))).toBe('perps')
		expect(kindOf(ex('MsgBatchUpdateOrders', { binary_options_market_ids_to_cancel_all: ['0x1'] }))).toBe('perps')
	})

	test('modules', () => {
		expect(kindOf(msg('cosmwasm.wasm.v1.MsgExecuteContract'))).toBe('contract')
		expect(kindOf(msg('injective.wasmx.v1.MsgExecuteContractCompat'))).toBe('contract')
		expect(kindOf(msg('cosmos.bank.v1beta1.MsgSend'))).toBe('transfer')
		expect(kindOf(msg('ibc.applications.transfer.v1.MsgTransfer'))).toBe('transfer')
		expect(kindOf(msg('injective.peggy.v1.MsgSendToEth'))).toBe('transfer')
		expect(kindOf(msg('injective.peggy.v1.MsgDepositClaim'))).toBe('bridge')
		expect(kindOf(msg('ibc.core.client.v1.MsgUpdateClient'))).toBe('bridge')
		expect(kindOf(msg('injective.oracle.v1beta1.MsgRelayChainlinkPrices'))).toBe('oracle')
		expect(kindOf(msg('cosmos.staking.v1beta1.MsgDelegate'))).toBe('stake')
		expect(kindOf(msg('cosmos.distribution.v1beta1.MsgWithdrawDelegatorReward'))).toBe('stake')
		expect(kindOf(msg('cosmos.slashing.v1beta1.MsgUnjail'))).toBe('stake')
		expect(kindOf(msg('cosmos.gov.v1.MsgVote'))).toBe('other')
	})

	test('EVM: a plain INJ send is a transfer, any call evm', () => {
		expect(kindOf(evm(TOKEN, '0x', 10n ** 18n))).toBe('transfer')
		expect(kindOf(evm(TOKEN, encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [TOKEN, 5n] })))).toBe('evm')
		expect(kindOf(evm(undefined, '0x6080'))).toBe('evm')
		expect(kindOf(msg('injective.evm.v1.MsgEthereumTx', { raw: 'not a tx' }))).toBe('evm')
	})
})

describe('labelOf', () => {
	test('orders, as the explorer says them', () => {
		expect(labelOf(ex('MsgCreateSpotLimitOrder', { order: { order_type: 'BUY' } }))).toBe('Limit buy')
		expect(labelOf(ex('MsgCreateSpotMarketOrder', { order: { order_type: 2 } }))).toBe('Market sell')
		expect(labelOf(ex('MsgCreateDerivativeLimitOrder', { order: { order_type: 'BUY', margin: '100.5' } }))).toBe('Limit long')
		expect(labelOf(ex('MsgCreateDerivativeMarketOrder', { order: { order_type: 'SELL', margin: '0.000' } }))).toBe('Market close long')
		expect(labelOf(ex('MsgCreateDerivativeLimitOrder', { order: { order_type: 'STOP_SELL', margin: '0' } }))).toBe('Stop loss')
		expect(labelOf(ex('MsgCreateDerivativeLimitOrder', { order: { order_type: 'TAKE_BUY', margin: '5' } }))).toBe('Take profit long')
		expect(labelOf(ex('MsgBatchUpdateOrders', { spot_orders_to_create: [{}] }))).toBe('Place orders')
		expect(labelOf(ex('MsgBatchUpdateOrders', { derivative_market_ids_to_cancel_all: ['0x1'] }))).toBe('Cancel orders')
		expect(labelOf(ex('MsgBatchUpdateOrders', { spot_orders_to_create: [{}], spot_orders_to_cancel: [{}] }))).toBe('Update orders')
		expect(labelOf(msg('injective.exchange.v1beta1.MsgCancelDerivativeOrder'))).toBe('Cancel order')
	})

	test('fixed labels and the fallback', () => {
		expect(labelOf(msg('cosmos.bank.v1beta1.MsgSend'))).toBe('Send')
		expect(labelOf(msg('cosmos.bank.v1beta1.MsgMultiSend', { outputs: [{}, {}] }))).toBe('Send to many')
		expect(labelOf(msg('injective.oracle.v1beta1.MsgRelayPythProPrices'))).toBe('Relay Pyth Pro prices')
		expect(labelOf(msg('cosmos.staking.v1beta1.MsgBeginRedelegate'))).toBe('Redelegate')
		expect(labelOf(msg('cosmos.gov.v1.MsgVote', { option: 'VOTE_OPTION_NO_WITH_VETO' }))).toBe('Vote no with veto')
		expect(labelOf(msg('cosmos.gov.v1beta1.MsgVote', { option: 2 }))).toBe('Abstain')
		expect(labelOf(msg('ibc.core.channel.v1.MsgRecvPacket', { packet: { destination_port: 'transfer' } }))).toBe('Receive IBC transfer')
		expect(labelOf(msg('ibc.core.channel.v1.MsgAcknowledgement', { packet: { source_port: 'icacontroller-1' } }))).toBe('Acknowledge packet')
		expect(labelOf(msg('injective.permissions.v1beta1.MsgUpdateParams'))).toBe('Update permissions params')
		expect(labelOf(msg('injective.txfees.v1beta1.MsgSomethingNewHere'))).toBe('Something new here')
	})

	test('a contract call by its method when short and plain', () => {
		const call = (m: unknown) => labelOf(msg('cosmwasm.wasm.v1.MsgExecuteContract', { msg: m }))
		expect(call({ create_strategy: {} })).toBe('Create strategy')
		expect(call({ execute_orders_multiple: {} })).toBe('Execute orders multiple')
		expect(call({ a_very_long_method_name_here: {} })).toBe('Call contract')
		expect(call({ 'Weird-Key': {} })).toBe('Call contract')
		expect(call('not json')).toBe('Call contract')
		// wasmx carries the message as JSON text.
		expect(labelOf(msg('injective.wasmx.v1.MsgExecuteContractCompat', { msg: '{"close_strategy":{}}' }))).toBe('Close strategy')
	})

	test('an EVM call by the selectors everyone knows', () => {
		expect(labelOf(evm(TOKEN, '0x', 1n))).toBe('Send')
		expect(labelOf(evm(undefined, '0x6080'))).toBe('Create contract')
		expect(labelOf(evm(TOKEN, encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [TOKEN, 5n] })))).toBe('Transfer token')
		expect(labelOf(evm(TOKEN, encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [TOKEN, 5n] })))).toBe('Approve token')
		const v2 = parseAbi(['function swapExactTokensForTokens(uint256,uint256,address[],address,uint256)'])
		expect(labelOf(evm(TOKEN, encodeFunctionData({ abi: v2, functionName: 'swapExactTokensForTokens', args: [1n, 1n, [TOKEN], TOKEN, 1n] })))).toBe('Swap')
		const weth = parseAbi(['function deposit()', 'function withdraw(uint256)'])
		expect(labelOf(evm(WINJ, encodeFunctionData({ abi: weth, functionName: 'deposit' }), 5n))).toBe('Wrap INJ')
		expect(labelOf(evm(WINJ, encodeFunctionData({ abi: weth, functionName: 'withdraw', args: [5n] })))).toBe('Unwrap INJ')
		expect(labelOf(evm(TOKEN, encodeFunctionData({ abi: weth, functionName: 'deposit' })))).toBe('Deposit')
		expect(labelOf(evm(TOKEN, '0x3132fd72'))).toBe('Call contract')
	})
})

describe('unwrap', () => {
	test('an authz exec counts as the first message it runs, nested ones too', () => {
		const inner = { '@type': '/cosmos.authz.v1beta1.MsgExec', msgs: [{ '@type': '/injective.exchange.v1beta1.MsgCreateSpotMarketOrder', order: { order_type: 'SELL' } }] }
		const m = unwrap(msg('cosmos.authz.v1beta1.MsgExec', { msgs: [inner, { '@type': '/cosmos.bank.v1beta1.MsgSend' }] }))
		expect(m.type).toBe('injective.exchange.v1beta1.MsgCreateSpotMarketOrder')
		expect(labelOf(m)).toBe('Market sell')
	})

	test('an exec with nothing readable stays an exec', () => {
		expect(labelOf(unwrap(msg('cosmos.authz.v1beta1.MsgExec', { msgs: [] })))).toBe('Run messages')
	})
})

describe('liveTx', () => {
	const base: IndexerTx = { hash: '0xabc', tx_number: 10, block_number: 5, block_unix_timestamp: 1000, code: 0, messages: [], signatures: [{ address: 'inj1signer' }] }

	test('a send of one coin, with its other messages counted', () => {
		const t = liveTx({
			...base,
			messages: [
				{ type: '/cosmos.bank.v1beta1.MsgSend', value: { amount: [{ denom: 'inj', amount: '5' }] } },
				{ type: '/cosmos.bank.v1beta1.MsgSend', value: {} },
			],
		})
		expect(t).toEqual({ hash: '0xabc', n: 10, height: 5, time: 1000, kind: 'transfer', label: 'Send', sender: 'inj1signer', more: 1, coin: { denom: 'inj', amount: '5' } })
	})

	test('a multi-send to one address shows its coin; two coins show none', () => {
		const one = liveTx({ ...base, messages: [{ type: '/cosmos.bank.v1beta1.MsgMultiSend', value: { outputs: [{ coins: [{ denom: 'inj', amount: '7' }] }] } }] })
		expect(one.coin).toEqual({ denom: 'inj', amount: '7' })
		const two = liveTx({ ...base, messages: [{ type: '/cosmos.bank.v1beta1.MsgSend', value: { amount: [{ denom: 'a', amount: '1' }, { denom: 'b', amount: '1' }] } }] })
		expect(two.coin).toBeUndefined()
	})

	test('an EVM transaction: its sender from `from`, a plain send its INJ', () => {
		const t = liveTx({ ...base, signatures: null, code: 11, messages: [evm(TOKEN, '0x', 3n * 10n ** 18n)].map((m) => ({ type: `/${m.type}`, value: m.value })) })
		expect(t.sender).toBe('inj1l7r8u86xcq3alsgzv7hhv46yaauen78j07qz66')
		expect(t.coin).toEqual({ denom: 'inj', amount: '3000000000000000000' })
		expect(t.kind).toBe('transfer')
		expect(t.failed).toBe(true)
	})
})
