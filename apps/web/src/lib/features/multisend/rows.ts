// Multisend rows → recipients: each row's address and amount as typed become a payment, or what's wrong with them.
// Runs on every edit, so results are cached by text: after one row changes, 10,000 rows check again in milliseconds.
import { toBase } from '../../format'
import type { Token } from '../../tokens/types'
import { parseRecipient, type Recipient as Payee } from '../portfolio/address'
import { decimalsMessage, readAmount } from './amounts'
import { visible } from './parse'
import type { Checked, CheckOptions, Recipient, Row, RowInput, RowProblem } from './types'

/** Rows in the table, at most: some seven transactions of INJ, and the page stays responsive. */
export const MAX_ROWS = 10_000
const ENTER_ADDRESS = 'Enter an address'
const ENTER_AMOUNT = 'Enter an amount'

let nextId = 1
export const newRow = (input: Partial<RowInput> = {}): Row => ({ id: nextId++, address: '', amount: '', ...input })
export const isEmpty = (row: RowInput) => !row.address.trim() && !row.amount.trim()

// Past this many entries a cache starts over, so typing for hours doesn't grow it without end.
const CACHE_MAX = 50_000
/** Address text → who it is, or what's wrong with it. */
const addresses = new Map<string, Payee | string>()
/** "decimals symbol amount text" → base units, or the problem. */
const amounts = new Map<string, bigint | string>()

/** Who a row's address text is, or what's wrong with it. Cached. */
export function payeeOf(text: string): Payee | string {
	const key = visible(text).trim()
	let payee = addresses.get(key)
	if (payee === undefined) {
		if (addresses.size >= CACHE_MAX) addresses.clear()
		addresses.set(key, (payee = parseRecipient(key)))
	}
	return payee
}

/** An amount's text in `token`'s base units, or why it can't be paid. Cached. */
export function amountIn(text: string, token: Token): bigint | string {
	const key = `${token.decimals} ${token.symbol} ${text}`
	let amount = amounts.get(key)
	if (amount === undefined) {
		if (amounts.size >= CACHE_MAX) amounts.clear()
		amounts.set(key, (amount = readBase(text, token)))
	}
	return amount
}

function readBase(text: string, token: Token): bigint | string {
	if (!text.trim()) return ENTER_AMOUNT
	const read = readAmount(text)
	if ('error' in read) return read.error
	if (!/[1-9]/.test(read.amount)) return 'Above 0'
	const decimals = read.amount.split('.')[1]?.replace(/0+$/, '').length ?? 0
	if (decimals > token.decimals) return decimalsMessage(token)
	return toBase(read.amount, token.decimals)!
}

/**
 * The recipients in `rows`, what's wrong with the others (by row id) and the addresses listed twice for one token.
 * Empty rows are left out. In 'same' mode only addresses count: each gets `sameAmount` of the main token (0 while that
 * amount isn't valid: the page asks for it once, not on every row).
 */
export function checkRows(rows: Row[], opts: CheckOptions): Checked {
	const recipients: Recipient[] = []
	const problems = new Map<number, RowProblem>()
	const seen = new Set<string>()
	const duplicates = new Set<string>()
	const same = opts.mode === 'same'
	const tokens = new Map<string, Token>()
	const tokenOf = (denom: string) => {
		let token = tokens.get(denom)
		if (!token) tokens.set(denom, (token = opts.tokenOf(denom)))
		return token
	}
	const each = same ? amountIn(opts.sameAmount, tokenOf(opts.denom)) : 0n
	const sameAmount = typeof each === 'bigint' ? each : 0n

	for (let i = 0; i < rows.length; i++) {
		const row = rows[i]
		const addressText = row.address.trim()
		const amountText = row.amount.trim()
		if (!addressText && (same || !amountText)) continue

		const problem: RowProblem = {}
		const payee = addressText ? payeeOf(addressText) : ENTER_ADDRESS
		if (typeof payee === 'string') problem.address = payee
		const denom = same ? opts.denom : (row.denom ?? opts.denom)
		const amount = same ? sameAmount : amountIn(amountText, tokenOf(denom))
		if (typeof amount === 'string') problem.amount = amount
		if (typeof payee === 'string' || typeof amount === 'string') {
			problems.set(row.id, problem)
			continue
		}

		recipients.push({ line: i + 1, address: payee.inj, denom, amount })
		const key = `${payee.inj} ${denom}`
		if (seen.has(key)) duplicates.add(payee.inj)
		else seen.add(key)
	}
	return { recipients, problems, duplicates: [...duplicates] }
}

/**
 * `incoming` rows put into the table: at index `at` (in place of that row when it's empty, else after it), or else
 * after the last row that isn't empty (in place of the whole table when every row is). At most MAX_ROWS rows in all:
 * `dropped` is how many didn't fit.
 */
export function placeRows(rows: Row[], incoming: RowInput[], at?: number): { rows: Row[]; dropped: number } {
	let before: Row[]
	let after: Row[] = []
	if (at !== undefined && rows[at]) {
		before = rows.slice(0, isEmpty(rows[at]) ? at : at + 1)
		after = rows.slice(at + 1)
	} else {
		let end = rows.length
		while (end > 0 && isEmpty(rows[end - 1])) end--
		before = rows.slice(0, end)
	}
	const added = incoming.slice(0, Math.max(0, MAX_ROWS - before.length - after.length)).map((r) => newRow(r))
	const result = [...before, ...added, ...after]
	return { rows: result.length ? result : [newRow()], dropped: incoming.length - added.length }
}

/**
 * What a row shows of `problem` while one of its fields has focus: nothing yet about the field being typed in, and no
 * "Enter an …" for the other one (the row isn't finished).
 */
export function shownProblem(problem: RowProblem | undefined, focus?: 'address' | 'amount'): RowProblem | undefined {
	if (!problem || !focus) return problem
	const address = focus === 'address' || problem.address === ENTER_ADDRESS ? undefined : problem.address
	const amount = focus === 'amount' || problem.amount === ENTER_AMOUNT ? undefined : problem.amount
	return address || amount ? { address, amount } : undefined
}
