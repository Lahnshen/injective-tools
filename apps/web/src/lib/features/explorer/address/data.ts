// What an address page reads beyond its lists: what the address is (from the node: a CosmWasm contract, EVM code, a
// validator, a token the app lists), what it holds, what it has staked, a validator's figures, a token's supply and
// price history.
import { apiGet } from '$lib/api'
import { evmCall, lcd } from '$lib/injective/rpc'
import { tokens } from '$lib/tokens/tokens.svelte'
import type { Token } from '$lib/tokens/types'
import { encodeFunctionData, erc20Abi, type Hex } from 'viem'
import { accountTxs, injBalance, validator, wasmContract, type ExplorerTx, type Validator, type WasmContract } from '../api'
import { hasEvmCode } from '../evm'
import { registryToken } from '../evm-token'
import type { ExplorerAddress } from '../links'

export type Kind = 'account' | 'contract' | 'token' | 'validator'

export type Identity = {
	kind: Kind
	/** INJ, base units. */
	balance: string
	evmContract: boolean
	wasm?: WasmContract
	validator?: Validator
}

/** What an address is, from the node: 'contract' for a token's contract too (the page knows a listed one: tokenAt). */
export async function identify(a: ExplorerAddress, signal: AbortSignal): Promise<Identity> {
	if (a.validator) {
		const [balance, v] = await Promise.all([injBalance(a.injective, signal), validator(a.validator, signal)])
		return { kind: 'validator', balance, evmContract: false, validator: v }
	}
	const [balance, evmContract, wasm] = await Promise.all([injBalance(a.injective, signal), hasEvmCode(a.evm, signal), wasmContract(a.injective, signal)])
	return { kind: evmContract || wasm ? 'contract' : 'account', balance, evmContract, wasm }
}

/** The listed token whose contract this is: an ERC-20 (its own or a bank token's pair) or a CW20. */
export function tokenAt(a: ExplorerAddress): Token | undefined {
	return registryToken(a.evm) ?? tokens.list.find((t) => t.cw20 === a.injective)
}

/** Every balance of an account, as /api/tokens/balances answers: bank, CW20 and EVM tokens. */
type Balances = { bank: { denom: string; amount: string }[]; cw20: { denom: string; amount: string }[]; evm: { denom: string; amount: string }[] }

export async function balancesOf(address: string, signal: AbortSignal) {
	const b = await apiGet<Balances>(`/tokens/balances/${address}`, { signal })
	return [...b.bank, ...b.cw20, ...b.evm].filter((c) => /^\d+$/.test(c.amount) && c.amount !== '0')
}

/** INJ delegated by an account, base units. */
export async function stakedOf(address: string, signal: AbortSignal): Promise<bigint> {
	type Body = { delegation_responses?: { balance?: { amount?: string } }[] }
	const body = await lcd<Body>(`/cosmos/staking/v1beta1/delegations/${address}?pagination.limit=200`, { signal })
	return (body.delegation_responses ?? []).reduce((sum, d) => sum + BigInt(d.balance?.amount ?? '0'), 0n)
}

/** An account's last transactions (one page of up to 100), for its total, its last one's age and what it is busy with. */
export const recentTxs = (address: string, signal: AbortSignal): Promise<{ items: ExplorerTx[]; total: number }> => accountTxs(address, 0, 100, signal)

/** A validator as /api/stake lists it: its share of the voting power and its APR. */
export type StakeValidator = { operatorAddress: string; votingPower: string; votingPowerShare: number; apr?: number; commission: number }

export async function stakeFigures(operator: string, signal: AbortSignal): Promise<{ listed?: StakeValidator; delegators?: number }> {
	const [list, delegations] = await Promise.all([
		apiGet<StakeValidator[]>('/stake/validators', { signal }),
		lcd<{ pagination?: { total?: string } }>(`/cosmos/staking/v1beta1/validators/${operator}/delegations?pagination.limit=1&pagination.count_total=true`, { signal }).catch(() => undefined),
	])
	const total = Number(delegations?.pagination?.total ?? NaN)
	return { listed: list.find((v) => v.operatorAddress === operator), delegators: Number.isFinite(total) && total > 0 ? total : undefined }
}

/** A token's supply in base units: the bank's, else (a plain ERC-20) its contract's totalSupply. */
export async function supplyOf(token: Token, contract: Hex | undefined, signal: AbortSignal): Promise<bigint | undefined> {
	const bank = await lcd<{ amount?: { amount?: string } }>(`/cosmos/bank/v1beta1/supply/by_denom?denom=${encodeURIComponent(token.denom)}`, { signal }).catch(() => undefined)
	const amount = BigInt(bank?.amount?.amount ?? '0')
	if (amount > 0n || !contract) return amount > 0n ? amount : undefined
	const raw = await evmCall(contract, encodeFunctionData({ abi: erc20Abi, functionName: 'totalSupply' }), { signal }).catch(() => undefined)
	return raw && raw !== '0x' ? BigInt(raw) : undefined
}

export type History = { range: string; times: number[]; prices: Record<string, (number | null)[]> }

export const priceHistory = (denom: string, range: string, signal: AbortSignal) => apiGet<History>(`/tokens/history?denoms=${encodeURIComponent(denom)}&range=${range}`, { signal })
