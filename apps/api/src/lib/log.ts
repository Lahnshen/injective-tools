// What the server writes to its log, without addresses. A line about a failure often names the account whose balances
// couldn't be read, and so do the messages of the nodes it asks; the privacy policy says that we keep no log of visits.
// So every line goes through here, rather than each call being careful. A contract's address looks like an account's and
// goes too: in development, where this isn't used, the log shows everything.
import { format } from 'node:util'

/** The text with every address in it cut short: inj1… and 0x…, also a longer number that starts with one (a subaccount). */
export const withoutAddresses = (text: string) => text.replace(/inj1[0-9a-z]{38,}/gi, 'inj1…').replace(/0x[0-9a-f]{40,}/gi, '0x…')

/** From now on this process logs without addresses, errors and what else is passed along included. */
export function logWithoutAddresses(out: Pick<Console, 'log' | 'info' | 'warn' | 'error'> = console) {
	for (const level of ['log', 'info', 'warn', 'error'] as const) {
		const write = out[level].bind(out)
		out[level] = (...args: unknown[]) => write(withoutAddresses(format(...args)))
	}
}
