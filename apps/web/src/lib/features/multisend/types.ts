// Multisend: pay many addresses at once. The list is a table of rows (address, amount, optional token), typed, pasted
// or imported from a CSV; rows are checked into recipients. Bank tokens (inj, peggy, ibc, factory, erc20:…) go out as
// one MsgMultiSend per batch; CW20 tokens as one transfer message per recipient (msgs.ts). Amounts are base units.
import type { Token } from '$lib/tokens/types'

/** One payment, from one row. */
export type Recipient = {
	/** The row's 1-based position in the table. */
	line: number
	/** inj1… (a 0x… address converted; a 32-byte contract address allowed). */
	address: string
	denom: string
	amount: bigint
}

/** One row of the table, as typed: the address and amount text exactly as written. */
export type Row = {
	id: number
	address: string
	amount: string
	/** This row's own token (undefined: the main token, `draft.denom`). */
	denom?: string
}

export type RowInput = Omit<Row, 'id'>

/** Why a row can't be sent, per field: 'Wrong 0x checksum', 'USDT has 6 decimals'. */
export type RowProblem = { address?: string; amount?: string }

export type Checked = {
	recipients: Recipient[]
	/** By Row.id. */
	problems: Map<number, RowProblem>
	/** inj1… addresses that get the same token in more than one row. */
	duplicates: string[]
}

export type CheckOptions = {
	/** 'list': each row carries its amount; 'same': every row gets `sameAmount` of the main token. */
	mode: 'list' | 'same'
	/** Human units of `denom`, for 'same' mode. */
	sameAmount: string
	/** The main token: the token of rows without one of their own. */
	denom: string
	/** Any denom's token (decimals, symbol). */
	tokenOf: (denom: string) => Token
}

/** A line of imported text that couldn't become a row. */
export type LineError = {
	line: number
	/** The line as written. */
	text: string
	/** Why, in a few words: 'Unknown token FOO'. */
	message: string
}

export type ImportOptions = {
	/** In 'same' mode a line without a header may be "address, token". */
	mode: 'list' | 'same'
	/** The main token: the token of lines that name none. */
	denom: string
	/** A token column's text (a denom, a CW20 or ERC20 address, or a symbol) → its token, or why it can't be used. */
	resolveToken: (text: string) => Token | string
	/** Any denom's token (decimals, symbol). */
	tokenOf: (denom: string) => Token
}

export type Imported = {
	rows: RowInput[]
	/** Lines that name a token that can't be used, or an amount of 0. */
	skipped: LineError[]
	/** The line number of a header row that was skipped (0 when there was none). */
	header: number
	/** Tokens whose amounts were written in base units (amounts.ts) and are now in tokens, each with its first amount. */
	converted: { symbol: string; from: string; to: string }[]
	/** Some amounts were in a spreadsheet's 7.58E+18 form, which it may have rounded. */
	rounded: boolean
	/** Columns with something in them that weren't read, by title or place: 'Name', 'column 4 (Alice)'. */
	unused: string[]
	/** Why nothing was read: there are no addresses, or it isn't clear which column is which. */
	error?: string
}

/** The recipients of one transaction. */
export type Batch = { index: number; kind: 'bank' | 'cw20'; recipients: Recipient[] }

/**
 * How a batch went. 'unconfirmed': it was signed and sent, and may be in a block or still get into one, until
 * `timeoutHeight`; it's never sent again before that is settled. 'failed': nobody in it was paid.
 */
export type BatchState = {
	status: 'pending' | 'sending' | 'unconfirmed' | 'done' | 'failed'
	txHash?: string
	timeoutHeight?: number
	error?: string
	/** Failed for being too long, or perhaps: the wallet wouldn't sign it. It can go out as two (Sending.split). */
	long?: boolean
}
