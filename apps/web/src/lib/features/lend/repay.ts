// Repaying a whole Hydro loan.

/**
 * What to send to repay a whole loan of `debt`: interest keeps accruing until the tx lands, so the debt as last read
 * leaves dust. Sends a day of interest on top (at `borrowApy`, plus 1 base unit), as far as `wallet` allows; the loan
 * contract pays back whatever is over the debt (seen on chain for native assets: a 510 INJ repay got 387 wei back).
 */
export function repayAllAmount(debt: bigint, wallet: bigint, borrowApy: number): bigint {
	const dayPpm = BigInt(Math.ceil((Math.max(0, borrowApy) / 365) * 1e6))
	const covered = debt + (debt * dayPpm) / 1_000_000n + 1n
	const send = wallet < covered ? wallet : covered
	return send > debt ? send : debt
}
