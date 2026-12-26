// Multisend import: lines of "address, amount[, token]" pasted or loaded from a CSV, turned into table rows. Addresses
// and amounts stay as written (the table shows what's wrong with them), except amounts in base units or in a
// spreadsheet's 7.58E+18 form (amounts.ts), which become plain token amounts; a token column is resolved here. Lines
// whose token can't be used, and payments of 0, are skipped. Linear: 10,000 lines import in a few tens of milliseconds.
import type { Token } from '../../tokens/types'
import { baseUnits, fromBaseUnits, fromExponent } from './amounts'
import type { Imported, ImportOptions, LineError, RowInput } from './types'

type Column = 'address' | 'amount' | 'token'

/** Words in a header (lower case) → the column they name. */
const HEADER_NAMES = new Map<string, Column>([
	['address', 'address'],
	['recipient', 'address'],
	['receiver', 'address'],
	['wallet', 'address'],
	['to', 'address'],
	['amount', 'amount'],
	['value', 'amount'],
	['qty', 'amount'],
	['quantity', 'amount'],
	['reward', 'amount'],
	['rewards', 'amount'],
	['payout', 'amount'],
	['token', 'token'],
	['denom', 'token'],
	['symbol', 'token'],
	['asset', 'token'],
	['currency', 'token'],
	['coin', 'token'],
	['ticker', 'token'],
])
/** Headers of numbers that aren't amounts. */
const COUNTS = new Set(['rank', 'no', 'nr', 'id', 'index', 'season', 'round', 'week', 'level', 'xp', 'points', 'score', 'count'])
/** Words that make a column of amounts one of money, not tokens. */
const MONEY = new Set(['usd', 'dollar', 'dollars', 'eur', 'fiat', 'price'])

/** Field positions (-1: none). `inOrder`: lines are read as address, amount, token (UNNAMED). */
type Columns = Record<Column, number> & { inOrder: boolean }
const UNNAMED: Columns = { address: 0, amount: 1, token: 2, inOrder: true }

/** Characters that take no space, copied along from chats and documents: an address with one looks right and isn't. */
const INVISIBLE = /[\u200B-\u200F\u2060\uFEFF]/g
export const visible = (text: string) => text.replace(INVISIBLE, '')

type Line = { number: number; raw: string; fields: string[]; delimiter: string }

/**
 * The rows in `text` (one per line; blank lines and # or // comments skipped, a header row read for its column names),
 * and the lines that can't be used. A row keeps the token its line names, the main one included: picking another main
 * token later doesn't change what the list said.
 */
export function importRows(text: string, opts: ImportOptions): Imported {
	const lines: Line[] = []
	// \r alone ends lines in the "CSV (Macintosh)" files Excel saves.
	visible(text).split(/\r\n|\n|\r/).forEach((raw, i) => {
		const trimmed = raw.trim()
		if (trimmed && !trimmed.startsWith('#') && !trimmed.startsWith('//')) lines.push({ number: i + 1, raw, ...splitFields(trimmed) })
	})
	const titles = lines[0] && isHeader(lines[0].fields) ? lines[0].fields : undefined
	const header = titles ? lines.shift()!.number : 0
	const imported: Imported = { rows: [], skipped: [], header, converted: [], rounded: false, unused: [] }
	// Lists repeat a few token names: each is looked up once.
	const resolved = new Map<string, Token | string>()
	const resolve = (name: string) => {
		let found = resolved.get(name)
		if (found === undefined) resolved.set(name, (found = opts.resolveToken(name)))
		return found
	}
	const columns = findColumns(lines, titles, resolve, opts)
	if (typeof columns === 'string') return { ...imported, error: columns }
	imported.unused = columns.unused

	const skip = (line: Line, message: string) => imported.skipped.push({ line: line.number, text: line.raw, message } satisfies LineError)
	// "1.234" is a thousand and more where the same list writes 12,5 for twelve and a half.
	const points = lines.some((line) => line.delimiter !== ',' && line.fields.some((f) => /^\d{1,3}(\.\d{3})*,(\d{1,2}|\d{4,})$/.test(f)))
	for (const line of lines) {
		// "1,000" without quotes: read as it stands it would pay 1.
		if (titles && line.fields.slice(titles.length).some(looksLikeAmount)) {
			skip(line, 'has more columns than the first line')
			continue
		}
		let { address, amount, token } = lineFields(line.fields, columns, opts.mode)
		const both = token ? null : amount.match(WITH_TOKEN)
		if (both) [, amount, token] = both
		let denom: string | undefined
		if (token) {
			const found = resolve(token)
			if (typeof found === 'string') {
				skip(line, line.delimiter === ',' && /^\d{3}$/.test(token) ? 'has a comma in its amount' : found)
				continue
			}
			denom = found.denom
		}
		if (points && /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(amount)) amount = amount.replaceAll('.', '')
		// Split on ';', as spreadsheets do where the decimal sign is a comma, "12,5" is 12.5: written with a point, so the
		// table reads it the same. Tabs say less: "1,000" could be a thousand there, and stays for the table to ask.
		const comma = /^\d+,\d+(e[+-]?\d+)?$/i.test(amount) && (line.delimiter === ';' || (line.delimiter === '\t' && !/^[1-9]\d{0,2},\d{3}$/.test(amount)))
		let value = comma ? amount.replace(',', '.') : amount
		const plain = fromExponent(value)
		if (plain !== undefined) {
			value = plain
			imported.rounded = true
		}
		if (opts.mode === 'list' && address && /^0+([.,]0*)?$/.test(value)) {
			skip(line, 'amount is 0')
			continue
		}
		imported.rows.push(denom ? { address, amount: value, denom } : { address, amount: value })
	}
	imported.converted = convertUnits(imported.rows, opts)
	return imported
}

/** Rewrites the amounts of each token whose amounts can only be base units as token amounts, in place. */
function convertUnits(rows: RowInput[], { denom: main, tokenOf }: ImportOptions): Imported['converted'] {
	const byDenom = new Map<string, RowInput[]>()
	for (const row of rows) push(byDenom, row.denom ?? main, row)
	return [...byDenom].flatMap(([denom, list]) => {
		const { decimals, symbol } = tokenOf(denom)
		if (baseUnits(list.map((r) => r.amount), decimals) !== 'certain') return []
		const from = list.find((r) => fromBaseUnits(r.amount, decimals) !== r.amount)!.amount
		for (const row of list) row.amount = fromBaseUnits(row.amount, decimals)
		return [{ symbol, from, to: fromBaseUnits(from, decimals) }]
	})
}

/** A line's address, amount and token text. */
function lineFields(fields: string[], columns: Columns, mode: ImportOptions['mode']): Record<Column, string> {
	const field = (i: number) => (i >= 0 ? (fields[i] ?? '') : '')
	if (!columns.inOrder || mode === 'list') return { address: field(columns.address), amount: field(columns.amount), token: field(columns.token) }
	// 'same' mode without a header: "address[, token]". An amount there is kept too (the table hides it in this mode).
	// Empty spreadsheet cells don't count, nor do amounts when there are several.
	const rest = fields.slice(1).filter(Boolean)
	const amounts = rest.filter(looksLikeAmount)
	return { address: field(0), amount: amounts.length === 1 ? amounts[0] : '', token: rest.find((f) => !looksLikeAmount(f)) ?? '' }
}

/**
 * The first line is a header when it has letters and no field that looks like an address or an amount (so a mistyped
 * first recipient shows up as a row to fix rather than vanishing as a header).
 */
const isHeader = (fields: string[]) => fields.some((f) => /[a-z]/i.test(f)) && !fields.some((f) => looksLikeAddress(f) || looksLikeAmount(f))

const SEVERAL = (what: string, name: Column) => `Several columns could be ${what}. Name one “${name}” in the first line.`

/**
 * Which field is which: what's in them decides, and the header where that leaves a choice ("From", "To"). A wrong guess
 * would pay the wrong people or amounts, so when there's still a choice nothing is read: the answer is then what to do
 * about it. `unused`: the other fields with anything in them, by title or place, for the user to see.
 */
function findColumns(lines: Line[], titles: string[] | undefined, resolve: (name: string) => Token | string, { mode, denom, tokenOf }: ImportOptions): (Columns & { unused: string[] }) | string {
	/** Each field's texts, empty ones left out. */
	const fields: string[][] = []
	for (const { fields: texts } of lines) texts.forEach((text, i) => ((fields[i] ??= []), text && fields[i].push(text)))
	const all = [...fields.keys()]
	/** At least half of a field's texts fit: the others are mistakes to show, not another kind of field. */
	const most = (i: number, fits: (text: string) => boolean) => fields[i].length > 0 && fields[i].filter(fits).length * 2 >= fields[i].length
	const words: string[][] = all.map((i) => titles?.[i]?.toLowerCase().match(/[a-z0-9]+/g) ?? [])
	/** What a title calls its field: "To", but not "Amount to send". */
	const names = words.map((list) => HEADER_NAMES.get(list.length === 1 ? list[0] : (list.find((w) => w !== 'to' && HEADER_NAMES.has(w)) ?? '')))
	const unused = (used: number[]) => all.filter((i) => !used.includes(i) && fields[i].length).map((i) => titles?.[i] || `column ${i + 1} (${fields[i][0]})`)

	const amounts = all.filter((i) => most(i, looksLikeAmount))
	if (!titles && (!fields[0]?.length || most(0, looksLikeAddress)) && (mode === 'same' || !fields[1]?.length || amounts.includes(1)))
		return { ...UNNAMED, unused: mode === 'same' ? [] : unused([0, 1, 2]) }

	// A token's own address isn't who gets paid.
	const holders = all.filter((i) => most(i, looksLikeAddress) && names[i] !== 'token' && !words[i].includes('contract'))
	// Another file: a row to fix for each of its lines would only bury the reason.
	if (lines.length && !holders.length && !names.includes('address')) return 'No column of addresses in this list.'
	const people = holders.length > 1 ? holders.filter((i) => names[i] === 'address') : holders
	if (holders.length > 1 && people.length !== 1) return SEVERAL('the address', 'address')
	const address = people[0] ?? names.indexOf('address')

	const exact = all.filter((i) => i !== address && words[i].join() === 'amount')
	let amount = exact.length === 1 ? exact[0] : -1
	if (amount < 0) {
		const numbers = amounts.filter((i) => i !== address && !(titles && (!words[i].length || (words[i].length === 1 && COUNTS.has(words[i][0])))))
		// A dollar token's amounts may well be called dollars.
		const tokens = /usd/i.test(tokenOf(denom).symbol) ? numbers : numbers.filter((i) => !words[i].some((w) => MONEY.has(w)) && !/\$(?![a-z])/i.test(titles?.[i] ?? ''))
		if (mode === 'list' && tokens.length > 1) return SEVERAL('the amount', 'amount')
		if (mode === 'list' && numbers.length && !tokens.length) return 'The amounts are in dollars. Give them in tokens.'
		amount = tokens.length > 1 ? -1 : (tokens[0] ?? names.findIndex((name, i) => name === 'amount' && i !== address))
	}

	const rest = all.filter((i) => i !== address && i !== amount && fields[i].length)
	let token = rest.find((i) => names[i] === 'token') ?? -1
	if (token < 0) {
		// "USDC matches 3 tokens" is a token's name too.
		const known = rest.filter((i) => !amounts.includes(i) && most(i, (text) => !String(resolve(text)).startsWith('Unknown token')))
		if (known.length > 1) return SEVERAL('the token', 'token')
		token = known[0] ?? -1
	}
	return { address, amount, token, inOrder: false, unused: unused([address, amount, token]) }
}

/** inj1…/0x…, or any chain's bech32 address, or hex: an address, maybe mistyped or from another chain. */
const looksLikeAddress = (field: string) => /^(inj1|0x)|^[a-z]{1,20}1[02-9ac-hj-np-z]{20,}$|^[0-9a-f]{38,}$/i.test(field)

/** "7.58 INJ": an amount and its token in one field. */
const WITH_TOKEN = /^([\d_.,]*\d)\s+\$?([a-z][\w.-]*)$/i

const looksLikeAmount = (field: string) => /^[-+]?[\d\s_.,]*\d[\d\s_.,]*(e[+-]?\d+)?$/i.test(field) || WITH_TOKEN.test(field)

/** Pasted text that is a list (several lines, or one "address, amount" line) rather than one address. */
export function looksLikeList(text: string): boolean {
	const lines = text.split(/[\r\n]+/).filter((l) => l.trim())
	if (lines.length !== 1) return lines.length > 1
	const { fields } = splitFields(lines[0].trim())
	return fields.length > 1 && looksLikeAmount(fields[1])
}

/** "inj1… 1,000 INJ": split on spaces, the comma being the amount's. */
const SPACED = /^[^\s,;]+ +[\d_.]*\d,[\d_.,]*\d( +\$?[a-z][\w.-]*)?$/i

/**
 * A line's fields, trimmed, and the delimiter they were split on: the first comma, semicolon or tab outside quotes, or
 * '' when there is none (fields are then split on whitespace). Fields may be quoted CSV-style ("…" with "" for a quote).
 */
function splitFields(line: string): { fields: string[]; delimiter: string } {
	const delimiter = SPACED.test(line) ? '' : firstDelimiter(line)
	if (line.includes('"')) return { fields: splitQuoted(line, delimiter), delimiter }
	const parts = delimiter ? line.split(delimiter) : line.split(/\s+/)
	return { fields: parts.map((p) => p.trim()), delimiter }
}

function firstDelimiter(line: string): string {
	let quoted = false
	for (let i = 0; i < line.length; i++) {
		const c = line[i]
		if (c === '"') quoted = !quoted
		else if (!quoted && (c === ',' || c === ';' || c === '\t')) return c
	}
	return ''
}

/** Splits a trimmed line that has quotes. Text after a closing quote is kept, as spreadsheets do. */
function splitQuoted(line: string, delimiter: string): string[] {
	const isSeparator = delimiter ? (c: string) => c === delimiter : (c: string) => /\s/.test(c)
	const fields: string[] = []
	let i = 0
	for (;;) {
		while (i < line.length && line[i] !== delimiter && /\s/.test(line[i])) i++
		let field = ''
		if (line[i] === '"') {
			for (i++; i < line.length; i++) {
				if (line[i] !== '"') field += line[i]
				else if (line[i + 1] === '"') field += line[i++]
				else {
					i++
					break
				}
			}
		}
		while (i < line.length && !isSeparator(line[i])) field += line[i++]
		fields.push(field.trim())
		if (i >= line.length) return fields
		i++ // the separator
		if (!delimiter) {
			while (i < line.length && /\s/.test(line[i])) i++
			if (i >= line.length) return fields
		}
	}
}

type TokenIndex = {
	/** By exact denom. */
	denoms: Map<string, Token>
	/** By lower-case denom, except tokenfactory denoms (their subdenoms are case-sensitive): 'INJ', 'peggy0xdac1…', 'ibc/abc…'. */
	lowerDenoms: Map<string, Token>
	/** By lower-case ERC20 address. */
	erc20: Map<string, Token[]>
	/** By lower-case symbol, without ERC20 ghost duplicates. */
	symbols: Map<string, Token[]>
}

// tokens.list is replaced as a whole on every update, so the array itself is the cache key.
const indexes = new WeakMap<Token[], TokenIndex>()

function tokenIndex(tokens: Token[]): TokenIndex {
	let index = indexes.get(tokens)
	if (index) return index
	index = { denoms: new Map(), lowerDenoms: new Map(), erc20: new Map(), symbols: new Map() }
	for (const t of tokens) {
		if (!index.denoms.has(t.denom)) index.denoms.set(t.denom, t)
		const lower = t.denom.toLowerCase()
		if (!t.denom.startsWith('factory/') && !index.lowerDenoms.has(lower)) index.lowerDenoms.set(lower, t)
		const address = (t.erc20 ?? (t.denom.startsWith('erc20:') ? t.denom.slice(6) : '')).toLowerCase()
		if (address) push(index.erc20, address, t)
	}
	for (const t of tokens) if (!isGhost(t, index)) push(index.symbols, t.symbol.toLowerCase(), t)
	indexes.set(tokens, index)
	return index
}

const push = <T>(map: Map<string, T[]>, key: string, value: T) => {
	const list = map.get(key)
	if (list) list.push(value)
	else map.set(key, [value])
}

/**
 * An 'erc20:0x…' token whose address also belongs to a bank token (peggy, ibc, factory): the chain lists both pairs,
 * and the 'erc20:' one holds nothing (docs/research/injective-tokens.md, "Ghost duplicates").
 */
const isGhost = (t: Token, index: TokenIndex) =>
	t.denom.startsWith('erc20:') && !!index.erc20.get(t.denom.slice(6).toLowerCase())?.some((o) => !o.denom.startsWith('erc20:'))

/**
 * A token column's text → its token among `tokens`, or why it can't be used. `held`: denoms the wallet holds.
 * Accepts a denom ('inj', 'peggy0x…', 'ibc/…', 'factory/…', 'erc20:0x…', 'cw20:inj1…'), a CW20 contract (inj1…), an
 * ERC20 address (0x…) or a symbol (case-insensitive; several tokens with it: the verified one, else the held one).
 */
export function resolveToken(text: string, tokens: Token[], held: Set<string>): Token | string {
	const name = text.trim()
	const lower = name.toLowerCase()
	const index = tokenIndex(tokens)
	const denom = index.denoms.get(name) ?? index.lowerDenoms.get(lower)
	if (denom) return denom

	if (/^inj1[02-9ac-hj-np-z]{38,58}$/.test(lower)) return index.denoms.get(`cw20:${lower}`) ?? `Unknown token ${name}`
	if (/^0x[0-9a-f]{40}$/.test(lower)) {
		const pairs = index.erc20.get(lower)
		if (!pairs) return `Unknown token ${name}`
		const real = pairs.filter((t) => !t.denom.startsWith('erc20:'))
		const candidates = real.length ? real : pairs
		return candidates.find((t) => t.verified) ?? candidates[0]
	}

	const matches = index.symbols.get(lower)
	if (!matches) return `Unknown token ${name}`
	if (matches.length === 1) return matches[0]
	const verified = matches.filter((t) => t.verified)
	if (verified.length === 1) return verified[0]
	const owned = matches.filter((t) => held.has(t.denom))
	if (owned.length === 1) return owned[0]
	return `${name} matches ${matches.length} tokens: use its denom`
}
