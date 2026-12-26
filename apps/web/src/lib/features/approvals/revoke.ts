// Taking rights back. An EVM approval is one transaction each, through sendEvmTx (Permit2's go all at once: lockdown);
// CW20 allowances, grants and fee allowances are Cosmos messages (approvals-msgs.ts), any number in one broadcast().
import type { Hex } from 'viem'
import { deadline } from '$lib/deadline'
import { ENDPOINTS } from '$lib/injective/config'
import { broadcast, sendEvmTx, type TxResult } from '$lib/injective/tx'
import { decrease, lockdown, operatorRevoke, zeroApprove, type EvmCall } from './revoke-calls'
import type { GrantGroup } from './grants'
import type { Approval } from './types'

/** Whether a call from `from` would go through (eth_call): false only when the node says it reverts. */
async function goesThrough(from: Hex, call: EvmCall): Promise<boolean> {
	const res = await fetch(ENDPOINTS.evmRpc, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ from, ...call }, 'latest'] }),
		signal: deadline(10_000),
	})
	const body = (await res.json().catch(() => undefined)) as { error?: { message?: string } } | undefined
	return !/revert/i.test(body?.error?.message ?? '')
}

/**
 * The transaction that takes back one EVM approval. For an ERC-20 whose approve(spender, 0) would revert, its
 * decreaseAllowance. Permit2 rows are taken back together: `permit2` is every Permit2 row of the account.
 */
async function revokeCall(a: Approval, owner: Hex, permit2: Approval[]): Promise<EvmCall> {
	if (a.kind === 'permit2') return lockdown(permit2.length ? permit2 : [a])
	if (a.kind === 'operator') return operatorRevoke(a)
	const call = zeroApprove(a)
	// A simulation that couldn't run still sends approve: it's what nearly every token takes.
	if (await goesThrough(owner, call).catch(() => true)) return call
	const fallback = decrease(a)
	return (await goesThrough(owner, fallback).catch(() => false)) ? fallback : call
}

/** Takes back one token approval: its EVM transaction, or for a CW20 decrease_allowance through broadcast(). */
export async function revokeApproval(a: Approval, account: { injective: string; evm: Hex }, all: Approval[]): Promise<TxResult> {
	if (a.kind === 'cw20') return revokeCw20s([a], account.injective)
	return sendEvmTx(await revokeCall(a, account.evm, all.filter((p) => p.kind === 'permit2')))
}

/** Every given CW20 allowance in one transaction. */
export async function revokeCw20s(list: Approval[], owner: string): Promise<TxResult> {
	const { cw20RevokeMsg } = await import('./approvals-msgs')
	return broadcast(list.map((a) => cw20RevokeMsg(owner, a)))
}

/** Every grant of the given grantees in one transaction. */
export async function revokeGrants(groups: GrantGroup[], granter: string): Promise<TxResult> {
	const { grantRevokeMsgs } = await import('./approvals-msgs')
	return broadcast(groups.flatMap((g) => grantRevokeMsgs(granter, g)))
}

/** The fee allowances given to these grantees, in one transaction. */
export async function revokeAllowances(grantees: string[], granter: string): Promise<TxResult> {
	const { allowanceRevokeMsg } = await import('./approvals-msgs')
	return broadcast(grantees.map((g) => allowanceRevokeMsg(granter, g)))
}
