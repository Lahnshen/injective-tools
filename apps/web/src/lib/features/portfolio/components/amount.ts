// Token amounts in the portfolio's dense rows: fmtSmall (dust keeps 2 significant digits), the exact amount for a title.
import { fmtSmall, toHuman } from '$lib/format'

/** A raw amount for a row: `text` to show, `exact` (the full human amount) for its title. */
export function rowAmount(raw: string | bigint, decimals: number): { text: string; exact: string } {
	const exact = toHuman(raw, decimals)
	return { text: fmtSmall(exact), exact }
}
