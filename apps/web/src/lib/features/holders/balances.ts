// Many addresses' balances of a few tokens, read from the chain in as few requests as it takes:
//   · INJ and tokens with an ERC-20 form (an erc20: denom, or a bank denom's token pair): Multicall3 on the EVM RPC, 300
//     balance calls a request (getEthBalance / balanceOf);
//   · other bank denoms, and everything for a 32-byte address (no EVM form): the LCD's balances of each address;
//   · CW20s: a `balance` query per address.
import { decodeFunctionResult, encodeFunctionData, parseAbi, type Hex } from 'viem'
import { toHuman } from '../../format'
import { evmCall, lcd, wasmQuery } from '../../injective/rpc'
import type { Token } from '../../tokens/types'
import { erc20Of } from '../portfolio/actions'

/** How a token's balances are read. */
export type Method = { kind: 'native' } | { kind: 'erc20'; address: Hex } | { kind: 'bank' } | { kind: 'cw20'; contract: string }

export async function methodOf(token: Token): Promise<Method> {
	if (token.denom === 'inj') return { kind: 'native' }
	if (token.denom.startsWith('erc20:')) return { kind: 'erc20', address: token.denom.slice(6) as Hex }
	if (token.kind === 'cw20') return { kind: 'cw20', contract: token.cw20 ?? token.denom.replace(/^cw20:/, '') }
	const address = token.erc20 ?? (await erc20Of(token.denom))
	return address ? { kind: 'erc20', address } : { kind: 'bank' }
}

export const MULTICALL3: Hex = '0xcA11bde05977b3631167028862bE2a173976CA11'
/** Balance calls in one Multicall request: measured, 1,000 of them still fit the node's gas limit; 300 leave room. */
export const CALLS_PER_REQUEST = 300

const ABI = parseAbi([
	'struct Call3 { address target; bool allowFailure; bytes callData; }',
	'struct Result { bool success; bytes returnData; }',
	'function aggregate3(Call3[] calls) payable returns (Result[] returnData)',
	'function getEthBalance(address addr) view returns (uint256 balance)',
	'function balanceOf(address account) view returns (uint256)',
])

export type EvmCall = { account: Hex; method: { kind: 'native' } | { kind: 'erc20'; address: Hex } }

/** One Multicall request's data: each call's balance, a call that fails allowed to fail alone. */
export function multicallData(calls: EvmCall[]): Hex {
	return encodeFunctionData({
		abi: ABI,
		functionName: 'aggregate3',
		args: [
			calls.map(({ account, method }) =>
				method.kind === 'native'
					? { target: MULTICALL3, allowFailure: true, callData: encodeFunctionData({ abi: ABI, functionName: 'getEthBalance', args: [account] }) }
					: { target: method.address, allowFailure: true, callData: encodeFunctionData({ abi: ABI, functionName: 'balanceOf', args: [account] }) },
			),
		],
	})
}

/** The balances in a Multicall answer, in the order of the calls; undefined for a call that failed. */
export function multicallBalances(result: Hex, count: number): (bigint | undefined)[] {
	const decoded = decodeFunctionResult({ abi: ABI, functionName: 'aggregate3', data: result })
	if (decoded.length !== count) throw new Error('Multicall answered for another number of calls.')
	return decoded.map((r) => (r.success && r.returnData.length === 66 ? BigInt(r.returnData) : undefined))
}

export async function evmBalances(calls: EvmCall[], signal: AbortSignal): Promise<(bigint | undefined)[]> {
	return multicallBalances(await evmCall(MULTICALL3, multicallData(calls), { signal }), calls.length)
}

/** Every bank balance of an address (base units by denom). */
export async function bankBalances(address: string, signal: AbortSignal): Promise<Map<string, bigint>> {
	const found = new Map<string, bigint>()
	let key: string | undefined
	do {
		const after = key ? `&pagination.key=${encodeURIComponent(key)}` : ''
		const page = await lcd<{ balances?: { denom: string; amount: string }[]; pagination?: { next_key?: string | null } }>(
			`/cosmos/bank/v1beta1/balances/${address}?pagination.limit=500${after}`,
			{ signal },
		)
		for (const b of page.balances ?? []) if (/^\d+$/.test(b.amount)) found.set(b.denom, BigInt(b.amount))
		key = page.pagination?.next_key ?? undefined
	} while (key)
	return found
}

export async function cw20Balance(contract: string, address: string, signal: AbortSignal): Promise<bigint> {
	const { balance } = await wasmQuery<{ balance?: string }>(contract, { balance: { address } }, { signal })
	if (!balance || !/^\d+$/.test(balance)) throw new Error('The token answered without a balance.')
	return BigInt(balance)
}

// --- The table ----------------------------------------------------------------------------------------------------------

/** A balance: base units, 'failed' when it couldn't be read, undefined while it's being read. */
export type Cell = bigint | 'failed' | undefined

export type CheckRow = {
	/** Its place in the list as pasted, from 1. */
	n: number
	/** The address as given. */
	text: string
	injective: string
	evm?: Hex
	/** By denom. */
	cells: Record<string, Cell>
}

/** Each token's total over `rows` (only what's been read). */
export function totals(rows: readonly CheckRow[], denoms: readonly string[]): Record<string, bigint> {
	const sums: Record<string, bigint> = Object.fromEntries(denoms.map((d) => [d, 0n]))
	for (const row of rows) for (const d of denoms) if (typeof row.cells[d] === 'bigint') sums[d] += row.cells[d] as bigint
	return sums
}

/** Something read is more than 0. */
export const hasBalance = (row: CheckRow, denoms: readonly string[]) => denoms.some((d) => typeof row.cells[d] === 'bigint' && (row.cells[d] as bigint) > 0n)
/** Everything is read, and it's all 0. */
export const isEmpty = (row: CheckRow, denoms: readonly string[]) => denoms.every((d) => row.cells[d] === 0n)

export type SortKey = 'n' | 'address' | 'worth' | `denom:${string}`

/**
 * `rows` sorted by `key`: the list's order, the address, a token's balance or the worth (`worthOf`). Biggest first for
 * amounts; what isn't known yet or failed goes last either way.
 */
export function sortRows(rows: readonly CheckRow[], key: SortKey, ascending: boolean, worthOf: (row: CheckRow) => number | undefined): CheckRow[] {
	const sign = ascending ? 1 : -1
	if (key === 'n') return rows.slice().sort((a, b) => sign * (a.n - b.n))
	if (key === 'address') return rows.slice().sort((a, b) => sign * a.injective.localeCompare(b.injective) || a.n - b.n)
	const value = (row: CheckRow): bigint | number | undefined => {
		if (key === 'worth') return worthOf(row)
		const cell = row.cells[key.slice(6)]
		return typeof cell === 'bigint' ? cell : undefined
	}
	return rows.slice().sort((a, b) => {
		const x = value(a)
		const y = value(b)
		if (x === undefined || y === undefined) return x === y ? a.n - b.n : x === undefined ? 1 : -1
		return (x === y ? 0 : x > y ? sign : -sign) || a.n - b.n
	})
}

/** A CSV of the table: the address as given, each token's balance in tokens (exact; empty when unknown), the worth. */
export function balancesCsv(rows: readonly CheckRow[], tokens: readonly Token[], worthOf: (row: CheckRow) => number | undefined): string {
	const header = ['address', ...tokens.map((t) => csvField(t.symbol)), 'worth_usd'].join(',')
	const lines = rows.map((row) =>
		[
			row.text,
			...tokens.map((t) => {
				const cell = row.cells[t.denom]
				return typeof cell === 'bigint' ? toHuman(cell, t.decimals) : ''
			}),
			worthOf(row)?.toFixed(2) ?? '',
		].join(','),
	)
	return [header, ...lines].join('\n') + '\n'
}

/**
 * A field written by anyone (a token's symbol), safe in a CSV: quoted when it holds a comma or a quote, and never read
 * by a spreadsheet as a formula.
 */
function csvField(text: string): string {
	const safe = /^[=+\-@]/.test(text) ? `'${text}` : text
	return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}
