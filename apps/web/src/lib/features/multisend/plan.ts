// Multisend planning: recipients split into transactions, and the CSV files the page offers (template, report).
import { toHuman } from '../../format'
import type { Token } from '../../tokens/types'
import type { Batch, BatchState, Recipient } from './types'

/** The gas a transaction is planned to use, at most: the chain refuses one that asks for over 75M, and broadcast() asks for some to spare. */
export const TX_GAS = 72_000_000

/**
 * The payments an EVM wallet is asked to sign at once, at most, in characters of its EIP-712 message. MetaMask's security
 * check reads 128 KiB and calls anything longer a high-risk request, whatever is in it (seen in 13.61); the rest is for
 * the fee, the totals and the memo.
 */
export const EVM_MESSAGE = 125_000

/**
 * The least gas a recipient takes, measured on mainnet: one that already holds the token. A new address takes up to half
 * as much again, so a plan made with these is the fewest transactions there can be, and simulating it (send.svelte.ts)
 * says whether it's enough.
 */
const gasOf = ({ denom }: Recipient) => (denom === 'inj' ? 29_000 : denom.startsWith('erc20:') ? 170_000 : isCw20({ denom }) ? 110_000 : 38_000)
export const roughGas = (recipients: Recipient[]) => payments(recipients).reduce((sum, [r]) => sum + gasOf(r!), 0)

/** What a payment adds to the EIP-712 message, in characters (measured; an account's address has 42, a contract's 62). */
const charsOf = (rows: Recipient[]) =>
	(isCw20(rows[0]!) ? 321 : 106 + rows[0]!.denom.length) + rows[0]!.address.length - 42 + String(rows.reduce((sum, r) => sum + r.amount, 0n)).length
/** What each bank token adds once more: its total. */
const totalChars = (denom: string) => 70 + denom.length

/** The rows of each payment: an address listed more than once is paid once per token, its amounts added up (msgs.ts). */
export function payments<T extends Pick<Recipient, 'address' | 'denom'>>(rows: T[]): T[][] {
	const found = new Map<string, T[]>()
	for (const row of rows) {
		const key = `${row.address} ${row.denom}`
		const others = found.get(key)
		if (others) others.push(row)
		else found.set(key, [row])
	}
	return [...found.values()]
}

/** How many addresses `rows` pay. */
export const peopleIn = (rows: Recipient[]) => new Set(rows.map((r) => r.address)).size

/**
 * The transactions to send, bank tokens first (one MsgMultiSend each), then CW20s, both in the list's order but with the
 * rows of one payment together. `scale` is how much more gas the recipients turned out to take than the least; `chars` is
 * how long a message the wallet can take.
 */
export function planBatches(recipients: Recipient[], { scale = 1, chars = Infinity } = {}): Batch[] {
	const batches: Batch[] = []
	const add = (kind: Batch['kind'], list: Recipient[]) => {
		let batch: Batch | undefined
		let gas = 0
		let length = 0
		let denoms = new Set<string>()
		for (const rows of payments(list)) {
			const { denom } = rows[0]!
			const each = gasOf(rows[0]!) * scale
			const more = () => charsOf(rows) + (kind === 'bank' && !denoms.has(denom) ? totalChars(denom) : 0)
			if (!batch || gas + each > TX_GAS || length + more() > chars) {
				batches.push((batch = { index: batches.length, kind, recipients: [] }))
				gas = length = 0
				denoms = new Set()
			}
			batch.recipients.push(...rows)
			gas += each
			length += more()
			denoms.add(denom)
		}
	}
	add('bank', recipients.filter((r) => !isCw20(r)))
	add('cw20', recipients.filter(isCw20))
	return batches
}

// CW20 tokens aren't bank denoms: they go out as one contract transfer per recipient.
const isCw20 = ({ denom }: Pick<Recipient, 'denom'>) => denom.startsWith('cw20:')

/** Total per denom. */
export function totals(recipients: Recipient[]): Map<string, bigint> {
	const out = new Map<string, bigint>()
	for (const r of recipients) out.set(r.denom, (out.get(r.denom) ?? 0n) + r.amount)
	return out
}

/**
 * A CSV report of what was sent: address, amount, token, denom, tx hash, status; one line per row of the table. `states`
 * is indexed by Batch.index.
 */
export function reportCsv(batches: Batch[], states: BatchState[], tokenOf: (denom: string) => Token): string {
	const rows = [['address', 'amount', 'token', 'denom', 'tx_hash', 'status']]
	for (const batch of batches) {
		const state = states[batch.index]
		for (const r of batch.recipients) {
			const token = tokenOf(r.denom)
			rows.push([r.address, toHuman(r.amount, token.decimals), token.symbol, r.denom, state?.txHash ?? '', state?.status ?? 'pending'])
		}
	}
	return rows.map((row) => row.map(csvCell).join(',')).join('\n') + '\n'
}

/**
 * One CSV cell. Quoted when it holds a comma, quote, line break or edge spaces. A leading = + - @ would make a
 * spreadsheet run it as a formula, and token symbols are whatever the token's creator chose, so those get a ' first.
 */
function csvCell(value: string): string {
	const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
	return /[",\r\n]/.test(text) || text !== text.trim() ? `"${text.replace(/"/g, '""')}"` : text
}

/** The CSV template users can download: a header and commented examples (nothing that would send anywhere). */
export function templateCsv(): string {
	return [
		'address,amount,token',
		'# inj1<address>,12.5,USDC',
		'# 0x<address>,0.25,inj',
		'# inj1<address>,1000,factory/inj1<creator>/<subdenom>',
	].join('\n') + '\n'
}
