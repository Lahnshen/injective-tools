// Rewards counting up between reads. The chain pays every block; the page reads the real amount every minute (and after
// a transaction) and in between adds what the stake earns at its APR. Each read replaces the count, so it can only go back
// by as much as the estimate ran ahead. Floats: shown, never sent.
import { YEAR_DAYS } from './projection'

const YEAR_MS = YEAR_DAYS * 86_400_000

/** INJ a millisecond that stakes earn, each at its own APR (fraction, after commission). */
export const rewardRate = (stakes: { amount: number; apr: number }[]) => stakes.reduce((sum, s) => sum + (s.amount * Math.max(0, s.apr || 0)) / YEAR_MS, 0)

/** The rewards at `now`: the last read (`value` at `at`, ms) plus what `rate` added since. Never before the read. */
export const rewardsAt = (read: { value: number; at: number }, rate: number, now: number) => read.value + rate * Math.max(0, now - read.at)

/** The rewards as text: six decimals, eight while they're small, so they're seen counting up and never read "0.000000". */
export function fmtRewards(inj: number): string {
	if (!(inj > 0)) return '0'
	if (inj < 1e-8) return '<0.00000001'
	const digits = inj < 0.001 ? 8 : 6
	return inj.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits, roundingMode: 'trunc' })
}
