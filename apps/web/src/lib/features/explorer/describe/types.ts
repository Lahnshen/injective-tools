// The contract every message describer follows. A describer turns one Cosmos message into a Description: a short title
// ("Send"), one human sentence ("Sent 5 INJ to inj1…"), detail rows in plain words, and groups of nested items (the
// messages an authz MsgExec runs, the orders a batch creates). The UI renders Descriptions; describers never render.
import type { ExplorerEvent, ExplorerTx } from '../api'

/** A message's decoded fields, as the explorer API gives them (snake_case keys, amounts as strings). */
export type Value = Record<string, unknown>

/** A message by its type URL without the leading slash ('cosmos.bank.v1beta1.MsgSend') and its fields. */
export type AnyMsg = { type: string; value: Value }

export type Tone = 'success' | 'destructive' | 'warning' | 'muted' | 'long' | 'short'

/** One piece of a sentence or of a detail row. Build them with the helpers in parts.ts. */
export type Part =
	/** Plain words. `muted`: they add to what's before them ("with a grant"); words that only join are muted anyway. */
	| { kind: 'text'; text: string; muted?: boolean }
	/** A value: a number and its unit, a name, an id. `title` shows on hover (the exact value); `warn`: not what it seems. */
	| { kind: 'value'; text: string; unit?: string; mono?: boolean; title?: string; tone?: 'long' | 'short'; warn?: boolean }
	/**
	 * A token amount with its symbol: `amount` in base units, or in whole tokens when `human`. `price`: it says what
	 * something is worth and doesn't move, so it has no logo.
	 */
	| { kind: 'amount'; denom: string; amount: string; human?: boolean; price?: boolean }
	/** An inj1…, 0x… or injvaloper… address: its name when known (validator, contract, module), linked to its page. */
	| { kind: 'address'; address: string }
	/** An exchange subaccount id (0x + 40 hex owner + 24 hex index): its owner, and the index when not 0. */
	| { kind: 'subaccount'; id: string }
	/** An exchange market id: its ticker. */
	| { kind: 'market'; id: string }
	/** An id nobody reads out (an order's hash, a client's own id): short, whole on hover (or `title`), copied by a click. */
	| { kind: 'id'; text: string; title?: string }
	/** A transaction hash (Cosmos or EVM), linked to its page. */
	| { kind: 'tx'; hash: string }
	/** A link: in-app when `href` starts with '/', a new tab otherwise. `title` and `warn` as a value's. */
	| { kind: 'link'; href: string; text: string; title?: string; warn?: boolean }
	/** A small label: 'Buy', 'Sell', 'Post-only', 'Yes'… */
	| { kind: 'badge'; text: string; tone?: Tone }
	/** A block of text or JSON (a contract message, a proposal summary): only in detail rows. */
	| { kind: 'code'; text: string }

/** A detail row: a plain-words label and its value. */
export type DetailRow = { label: string; value: Part[] }

/** A column of a group's table. */
export type Column = {
	/** Its header; the first column shown has the group's own label instead. */
	label: string
	/** Numbers and ids: right-aligned. */
	end?: boolean
	/** Where there's little room: left out, or a second, muted line in another column. */
	narrow?: 'drop' | { under: string }
}

/**
 * Many of a kind (a batch's orders, a payout's recipients, relayed prices), one row each: a cell per column. The rows
 * come in one or more sections, each under its name ("Placed 6", "Cancelled 6"); they share the columns, so that figures
 * line up. A column no row fills isn't shown. `abreast`: the rows are short, several stand side by side (no headers then).
 */
export type Table = { columns: Column[]; sections: { label: string; rows: Part[][][] }[]; abreast?: boolean }

/** What a message holds more of: items described like it, under a heading ('Messages', 'Proposal content'…), or a table. */
export type Group = { label: string; items: Description[]; table?: undefined } | { table: Table; items?: undefined }

export type Description = {
	/** The action in a few words, sentence case: 'Send', 'Place limit order', 'Delegate'. */
	title: string
	/** One sentence saying what the message does, with its amounts and addresses. [] when the title says it all. */
	summary: Part[]
	/** Details in plain words, after the summary. Leave out what the summary already says. */
	rows?: DetailRow[]
	/** Nested items, each described the same way. */
	groups?: Group[]
	/** Set only by the fallback: no describer knows this type; the view shows the message's raw fields instead. */
	generic?: boolean
	/** Set only by the fallback: the message's raw fields, for a nested generic item (the top level has its message). */
	value?: Value
}

export type DescribeContext = {
	/** The whole transaction (status, logs, signers). */
	tx: ExplorerTx
	/** The account (inj1…) whose list this is for: a payment to it reads "Receive …", not "Send …". */
	account?: string
	/** Index of the top-level message being described; nested messages share their parent's. */
	msgIndex: number
	/** The events that top-level message emitted ([] for a failed transaction). */
	events: ExplorerEvent[]
	/** Describe a nested message (an authz MsgExec's, a proposal's) with this same context. */
	describe(msg: AnyMsg): Promise<Description>
}

export type Describer = (value: Value, ctx: DescribeContext) => Description | Promise<Description>

export type MsgSpec = {
	/** The short action for tables ('Send', 'Place limit order'); a function when it depends on the fields. Sync. */
	label: string | ((value: Value) => string)
	/** Absent: the view shows the label and the raw fields. */
	describe?: Describer
}

/** Describers of one module family, keyed by type URL without the leading slash. */
export type SpecMap = Record<string, MsgSpec>
