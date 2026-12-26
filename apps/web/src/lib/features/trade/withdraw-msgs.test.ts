// @ts-nocheck: bun's types (bun:test) aren't installed, so svelte-check can't type this file. Run with `bun run test`.
import { expect, test } from 'bun:test'
import { withdrawMsgs } from './withdraw-msgs'

const ME = 'inj1l7r8u86xcq3alsgzv7hhv46yaauen78j07qz66'
const sub = (n) => `0xff867e1f46c023dfc10267af765744ef7999f8f2${n.toString(16).padStart(24, '0')}`

test('one withdrawal per token and account, to the account’s own wallet', () => {
	const msgs = withdrawMsgs(ME, [
		{ id: 'free-inj', label: 'INJ', denom: 'inj', heldIn: [{ subaccountId: sub(1), amount: '774001000000000000' }, { subaccountId: sub(4), amount: '1000000000000000' }] },
		{ id: 'free-usdt', label: 'USDT', denom: 'peggy0xdAC17F958D2ee523a2206206994597C13D831ec7', heldIn: [{ subaccountId: sub(1), amount: '1135768' }] },
	])
	expect(msgs.map((m) => m.toData())).toEqual([
		{ '@type': '/injective.exchange.v1beta1.MsgWithdraw', sender: ME, subaccountId: sub(1), amount: { denom: 'inj', amount: '774001000000000000' } },
		{ '@type': '/injective.exchange.v1beta1.MsgWithdraw', sender: ME, subaccountId: sub(4), amount: { denom: 'inj', amount: '1000000000000000' } },
		{ '@type': '/injective.exchange.v1beta1.MsgWithdraw', sender: ME, subaccountId: sub(1), amount: { denom: 'peggy0xdAC17F958D2ee523a2206206994597C13D831ec7', amount: '1135768' } },
	])
})

test('nothing in trading accounts, no message', () => {
	expect(withdrawMsgs(ME, [{ id: 'x', label: 'INJ', denom: 'inj' }])).toEqual([])
})
